import { audienceLabel, branchKeys, dialoguePrompts, latestFloor, readDialogue, parseSceneCast, sceneCastPrompts, splitSpokenAction } from './core.js';
import { createHost } from './host.js';
import { createAppearance } from './appearance.js';
import { createAssistant } from './assistant.js';
import { usageLabel } from './api.js';

const host = createHost(window);
const drafts = new Map();
const state = { target: null, pending: false, reveal: null, busy: false, snapshot: null, inspection: null, showContext: false, status: '', error: false,
    optimistic: [], diagnosis: null, lastUsage: null };
const root = document.createElement('section');
root.className = 'story-sidecar';
root.setAttribute('aria-label', '楼内对话');
const panelBody = document.createElement('div');
panelBody.className = 'story-sidecar__body';
root.append(panelBody);
let assistant;
const { openSettings, assistantPage, defaultStyle, generation, showAssistantFloating } = createAppearance(root, {
    ...host, testScene,
    reloadScene: () => { if (state.target) void inspect(); },
    refreshAssistant: () => assistant?.refresh(),
    resetAssistantPosition: () => assistant?.resetPosition(),
});
let queued = false;
let bound = false;
let observedChat = null;
let observer = null;
let storyMonitor;
let storyIdleSince;
let storySawActive = false;

function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
}

function button(text, action, isDisabled = false) {
    const node = element('button', 'story-sidecar__button', text);
    node.type = 'button';
    node.disabled = isDisabled;
    node.addEventListener('click', action);
    return node;
}

function currentDraft() {
    const { id, key } = state.target;
    const scope = JSON.stringify([id, key]);
    if (!drafts.has(scope)) drafts.set(scope, { lines: [newLine()], active: 0, manual: [], showManual: false });
    return drafts.get(scope);
}

function newLine() {
    return { mode: 'none', names: [], style: defaultStyle(), text: '' };
}

function currentRecord() {
    return state.target ? host.thread(state.target.floor, state.target.branch) ?? { turns: [] } : { turns: [] };
}

function setGender(node, gender) {
    if (gender === 'male' || gender === 'female') node.dataset.gender = gender;
}

function notice(text, error = false) {
    state.status = text;
    state.error = error;
    render();
}

function open(floor) {
    if (state.pending) return;
    state.target = host.anchor(floor);
    state.snapshot = null;
    state.showContext = false;
    state.error = false;
    state.status = '';
    state.diagnosis = null;
    refresh();
    if (state.target) void inspect();
}

async function inspect(kind = 'auto') {
    const target = state.target;
    if (!target || !host.same(target) || state.pending || state.busy || state.inspection?.target === target) return;
    const inspection = { target, kind };
    state.inspection = inspection;
    const draft = currentDraft();
    const isCurrent = () => state.inspection === inspection && state.target === target && !state.pending;
    if (kind === 'local') notice('正在读取本楼场景和人物…');
    else if (kind === 'ai') notice('正在从本楼正文识别人物…');
    else render();
    try {
        const reused = kind === 'ai' && Array.isArray(currentRecord().aiPeople);
        if (kind === 'ai' && !reused) {
            const scene = host.recognitionScene(target);
            const answer = await host.generate(sceneCastPrompts(scene), 1050, generation.getApi());
            if (!isCurrent() || !host.same(target)) return;
            const aiPeople = parseSceneCast(answer.text, scene);
            await host.update(target, record => ({ ...record, aiPeople }));
            if (!isCurrent() || !host.same(target)) return;
        }
        const speakers = currentRecord().turns.filter(turn => turn.role !== 'user').map(turn => turn.speaker);
        const cached = currentRecord().aiPeople ?? [];
        const names = [...new Set([...draft.manual, ...draft.lines.flatMap(line => line.names), ...speakers, ...cached])];
        const snapshot = await host.read(target, names, draft.lines.map(line => line.text).join('\n'));
        if (!isCurrent() || !host.same(target)) return;
        state.snapshot = snapshot;
        if (kind === 'local') {
            const count = snapshot.people.filter(person => person.source !== 'AI 补识别').length;
            state.status = count
                ? `本地加载完毕，识别到 ${count} 位人物。`
                : '本楼资料已读取。本地未识别到在场人物，可使用标题栏的「AI 补识别」。';
        } else if (kind === 'ai') {
            const added = snapshot.people.filter(person => person.source === 'AI 补识别' && !draft.manual.includes(person.name)).length;
            state.status = added
                ? `${reused ? '已读取本楼 AI 结果' : 'AI 识别完成'}，补充了 ${added} 位人物。`
                : `${reused ? '已读取本楼 AI 结果' : 'AI 识别完成'}，暂无可补充的人物。`;
        }
    } catch (error) {
        if (isCurrent() && host.same(target)) {
            const reason = error?.message || String(error);
            state.status = kind === 'ai'
                ? `AI 补识别失败：${reason}`
                : `本地读取失败：${reason} 可尝试标题栏的「AI 补识别」。`;
            state.error = true;
        }
    } finally {
        if (state.inspection === inspection) {
            state.inspection = null;
            if (state.target === target && !state.pending) render();
        }
    }
}

async function showRound(reveal, turns) {
    const isCurrent = () => state.target === reveal.target && host.same(reveal.target);
    const wait = ms => new Promise(resolve => window.setTimeout(resolve, ms));
    reveal.playing = true;
    for (const [index, turn] of turns.entries()) {
        if (!isCurrent()) return;
        reveal.count++;
        reveal.actionOnly = Boolean(turn.action && turn.text);
        render();
        if (reveal.actionOnly) {
            await wait(turn.role === 'user' ? 300 : Math.min(1000, 460 + turn.action.length * 4));
            if (!isCurrent()) return;
            reveal.actionOnly = false;
            render();
        }
        if (index + 1 < turns.length) {
            const spoken = turn.text || turn.action || '';
            await wait(turn.role === 'user' ? 360 : Math.min(1500, 720 + spoken.length * 6));
        }
    }
}

function writable(target) {
    return host.same(target) && target.floor === latestFloor(host.chat()) && !state.busy && storySignal() !== true;
}

async function prepareRound(target, draft, requested) {
    const names = [...new Set(requested.flatMap(line => line.mode === 'all' ? peopleIn(state.snapshot, draft) : line.names))];
    const snapshot = await host.read(target, names, requested.map(line => line.text.trim()).join('\n'));
    if (!writable(target)) throw new Error('正文正在变化。草稿已保留。');
    const present = peopleIn(snapshot, draft);
    const lines = requested.map((line, index) => {
        if (line.mode === 'selected' && line.names.some(name => !present.includes(name))) {
            throw new Error(`第 ${index + 1} 句的对话对象已变化，请重新选择。`);
        }
        return { text: line.text.trim(), style: line.style,
            audience: { mode: line.mode, names: line.mode === 'all' ? present : line.names } };
    });
    const preface = await generation.getPrompt();
    if (!writable(target)) throw new Error('正文正在变化。草稿已保留。');
    const prompts = dialoguePrompts(snapshot, present, currentRecord().turns, lines, preface);
    return { snapshot, present, lines, prompts };
}

function currentTokens(config) {
    return config.maxTokens || (config.source ? 3000 : undefined);
}

async function testScene(config) {
    const target = state.target;
    if (state.pending || state.inspection?.kind === 'ai' || !writable(target)) throw new Error('请在最新正文楼层停止生成后测试。');
    const draft = currentDraft();
    const requested = draft.lines.filter(line => line.text.trim());
    if (!requested.length) throw new Error('请先填写一条楼内对话草稿，用这条草稿发送测试请求。');
    const { prompts, present, lines } = await prepareRound(target, draft, requested);
    const answer = await host.generate(prompts, currentTokens(config), config);
    return readDialogue(answer, present, lines);
}

async function saveRound(target, draft, snapshot, turns) {
    if (!writable(target)) throw new Error('楼层已变化。草稿保留在原楼。');
    const reveal = { target, count: currentRecord().turns.length, actionOnly: false, playing: false };
    state.reveal = reveal;
    await host.update(target, record => ({
        ...record, turns: [...record.turns, ...turns.map(turn => ({
            ...turn, round: record.turns.length,
            gender: turn.role === 'user' ? snapshot.playerGender : snapshot.avatarGenders[turn.speaker],
        }))],
    }));
    draft.lines = [{ ...draft.lines[draft.active], text: '', style: defaultStyle() }];
    draft.active = 0;
    draft.showManual = false;
    state.optimistic = [];
    state.diagnosis = null;
    state.error = false;
    await showRound(reveal, turns);
    if (state.target === target) state.status = '已保存，续写时自动带入。';
}

function finishSend() {
    state.reveal = null;
    state.optimistic = [];
    state.pending = false;
    refresh();
}

function showFailure(error, target) {
    if (state.target !== target) return;
    state.diagnosis = { kind: error.code, output: error.output, reason: error.reason };
    state.status = `${error?.message || '发送失败。'}草稿已保留。`;
    state.error = true;
}

async function acceptPartial(diagnostic) {
    const target = state.target;
    if (state.pending || !writable(target) || diagnostic !== state.diagnosis) return;
    const draft = currentDraft();
    if (JSON.stringify(draft.lines) !== diagnostic.draft) return notice('草稿已变化，请重新发送这一轮。', true);
    state.pending = true;
    render();
    try { await saveRound(target, draft, diagnostic.snapshot, diagnostic.turns); }
    catch (error) { showFailure(error, target); }
    finally { finishSend(); }
}

async function send(largerBudget = false) {
    const target = state.target;
    if (state.pending || state.inspection?.kind === 'ai' || !writable(target)) return;
    const draft = currentDraft();
    const requested = draft.lines.filter(line => line.text.trim());
    if (!requested.length) return notice('请填写要说的话或动作。', true);
    const previous = state.diagnosis;
    state.inspection = null;
    state.diagnosis = null;
    state.pending = true;
    state.optimistic = requested.map(line => ({
        role: 'user', audience: { mode: line.mode, names: line.names }, text: line.text.trim(),
    }));
    notice('');
    try {
        const config = generation.getApi();
        const { snapshot, present, lines, prompts } = await prepareRound(target, draft, requested);
        state.snapshot = snapshot;
        const baseline = currentTokens(config) || Number(document.getElementById('openai_max_tokens')?.value) || 3000;
        const tokens = largerBudget ? Math.min(65536, Math.max(baseline, previous?.tokens ?? 0) * 2) : currentTokens(config);
        const answer = await host.generate(prompts, tokens, config);
        state.lastUsage = { id: target.id, key: target.key, usage: answer.usage };
        if (!writable(target)) throw new Error('正文正在变化。');
        const result = readDialogue(answer, present, lines);
        if (result.kind === 'complete') {
            await saveRound(target, draft, snapshot, result.turns);
        } else if (state.target === target) {
            const redact = text => config.key ? String(text ?? '').split(config.key).join('［密钥］') : text;
            state.diagnosis = { ...result, output: redact(result.output), reason: redact(result.reason),
                snapshot, draft: JSON.stringify(draft.lines), tokens };
            state.status = result.message + '草稿已保留。';
            state.error = true;
        }
    } catch (error) {
        showFailure(error, target);
    } finally {
        finishSend();
    }
}

function peopleIn(snapshot, draft) {
    return [...new Set([...(snapshot?.people ?? []).map(person => person.name), ...draft.manual])];
}

function details(title) {
    const node = element('details', 'story-sidecar__details');
    node.append(element('summary', '', title));
    return node;
}

function editLine(draft, index) {
    const selected = draft.lines[index];
    draft.lines = draft.lines.filter(line => line === selected || line.text.trim());
    draft.active = draft.lines.indexOf(selected);
    draft.showManual = false;
    render();
    panelBody.querySelector('.story-sidecar__input')?.focus();
}

function draftQueue(draft, disabled) {
    const list = element('div', 'story-sidecar__queue');
    list.setAttribute('aria-label', '待发送预览');
    for (const [index, line] of draft.lines.entries()) {
        if (!line.text.trim() || index === draft.active) continue;
        const row = element('div', 'story-sidecar__queued');
        const label = `第 ${index + 1} 句 · ${audienceLabel(line)}`;
        const edit = button('', () => editLine(draft, index), disabled);
        edit.classList.add('story-sidecar__queued-edit');
        edit.setAttribute('aria-label', `编辑${label}`);
        edit.append(element('span', 'story-sidecar__queued-label', label), element('span', 'story-sidecar__queued-text', line.text.trim()));
        const remove = button('×', () => {
            draft.lines.splice(index, 1);
            if (index < draft.active) draft.active--;
            render();
        }, disabled);
        remove.classList.add('story-sidecar__queued-remove');
        remove.setAttribute('aria-label', `移除${label}`);
        row.append(edit, remove);
        list.append(row);
    }
    return list;
}

function composer(draft, disabled) {
    const box = element('div', 'story-sidecar__composer');
    const line = draft.lines[draft.active];
    const queue = draftQueue(draft, disabled);
    if (queue.childElementCount) box.append(queue);
    if (draft.lines.length > 1) box.append(element('span', 'story-sidecar__editing', `正在编辑第 ${draft.active + 1} 句`));
    const targets = element('div', 'story-sidecar__targets');
    targets.setAttribute('role', 'group');
    targets.setAttribute('aria-label', '对话对象');
    const targetButton = (text, fullName, selected, onClick) => {
        const chip = button(text, onClick, disabled);
        chip.classList.add('story-sidecar__chip');
        chip.title = fullName;
        chip.setAttribute('aria-label', fullName);
        chip.setAttribute('aria-pressed', String(selected));
        return chip;
    };
    for (const [mode, label] of [['all', '所有人'], ['none', '无目标']]) {
        targets.append(targetButton(label, label, line.mode === mode, () => {
            line.mode = mode;
            line.names = [];
            render();
        }));
    }
    const people = peopleIn(state.snapshot, draft);
    const abbreviations = people.map(name => Array.from(name).slice(-2).join(''));
    for (const [index, name] of people.entries()) {
        const short = abbreviations[index];
        const label = abbreviations.indexOf(short) === abbreviations.lastIndexOf(short) ? short : name;
        const chip = targetButton(label, name, line.mode === 'selected' && line.names.includes(name), () => {
            const selected = line.mode === 'selected' ? line.names : [];
            line.names = selected.includes(name) ? selected.filter(item => item !== name) : [...selected, name];
            line.mode = line.names.length ? 'selected' : 'none';
            render();
        });
        setGender(chip, state.snapshot?.avatarGenders?.[name]);
        targets.append(chip);
    }
    targets.append(targetButton('指定…', '手动指定人物', draft.showManual, () => {
        draft.showManual = !draft.showManual;
        render();
        if (draft.showManual) panelBody.querySelector('.story-sidecar__manual-input')?.focus();
    }));
    const nextButton = button('＋ 下一句', () => {
        if (!line.text.trim()) return;
        if (draft.lines.at(-1).text.trim()) draft.lines.push(newLine());
        editLine(draft, draft.lines.length - 1);
    });
    nextButton.classList.add('story-sidecar__next');
    box.append(targets, nextButton);
    if (!people.length && !state.inspection) {
        box.append(element('p', 'story-sidecar__empty-people', '暂无在场人物，可使用上方「本地加载」或「AI 补识别」。'));
    }
    if (draft.showManual) {
        const manual = element('div', 'story-sidecar__manual');
        const name = element('input', 'story-sidecar__manual-input');
        name.maxLength = 40;
        name.placeholder = '人物全名';
        name.setAttribute('aria-label', '手动指定的人物全名');
        name.disabled = disabled;
        const add = () => {
            const actor = name.value.trim();
            if (!actor) return;
            if (!people.includes(actor)) draft.manual = [...draft.manual, actor];
            line.names = [...new Set([...(line.mode === 'selected' ? line.names : []), actor])];
            line.mode = 'selected';
            draft.showManual = false;
            render();
            void inspect();
        };
        name.addEventListener('keydown', event => {
            if (event.key !== 'Enter' || event.isComposing) return;
            event.preventDefault();
            add();
        });
        manual.append(name, button('添加', add, disabled));
        box.append(manual);
    }

    const input = element('textarea', 'story-sidecar__input');
    input.setAttribute('aria-label', '你要说的话和动作');
    input.placeholder = '说一句话，也可以写下你的动作…';
    input.maxLength = 600;
    input.rows = 2;
    input.value = line.text;
    input.disabled = disabled;
    input.addEventListener('keydown', event => {
        if (event.isComposing || event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
        event.preventDefault();
        void send();
    });
    const sendButton = button('发送', () => void send());
    sendButton.classList.add('story-sidecar__send');
    const syncButtons = () => {
        const count = draft.lines.filter(item => item.text.trim()).length;
        nextButton.disabled = disabled || !line.text.trim();
        sendButton.disabled = disabled || count === 0;
        sendButton.textContent = count > 1 ? `发送 ${count} 句` : '发送';
    };
    input.addEventListener('input', () => {
        if (!line.text.trim() && input.value.trim()) line.style = defaultStyle();
        line.text = input.value;
        syncButtons();
    });
    syncButtons();
    box.append(input, sendButton);
    return box;
}

function labelEntry(entry, floor, scene, isLatest) {
    const context = [scene.time || scene.date, scene.place].filter(Boolean).join(' · ') || `第 ${floor} 楼`;
    const label = `${context}，${isLatest ? '打开场景对话' : '查看场景对话'}`;
    if (entry.getAttribute('aria-label') === label) return;
    const icon = element('span', 'story-sidecar__entry-icon');
    icon.setAttribute('aria-hidden', 'true');
    const copy = element('span', 'story-sidecar__entry-copy');
    copy.append(element('span', 'story-sidecar__entry-cue', '场景对话'), element('span', 'story-sidecar__entry-context', context));
    const arrow = element('span', 'story-sidecar__entry-arrow', '›');
    arrow.setAttribute('aria-hidden', 'true');
    entry.setAttribute('aria-label', label);
    entry.replaceChildren(icon, copy, arrow);
}

function sceneEntry(floor, isLatest) {
    const entry = button('', () => open(floor));
    entry.classList.add('story-sidecar__entry');
    entry.dataset.floor = String(floor);
    labelEntry(entry, floor, host.sceneAt(floor), isLatest);
    return entry;
}

function renderContext() {
    const inspector = element('section', 'story-sidecar__inspector');
    inspector.id = 'story-sidecar-context';
    inspector.setAttribute('aria-label', '已读取的资料');
    const tools = element('div', 'story-sidecar__inspector-tools');
    inspector.append(tools);
    const handoff = host.handoffStatus();
    if (handoff) {
        const label = { verified: '已在待发送正文请求中核对', prepared: '已准备，尚未核对最终请求',
            missing: '正文请求中未找到完整交接', empty: '本轮无交接内容' }[handoff.status];
        const report = details('上次正文交接 · ' + label);
        if (handoff.content) report.append(element('pre', 'story-sidecar__source', handoff.content));
        inspector.append(report);
    }
    const snapshot = state.snapshot;
    if (!snapshot) return inspector;
    tools.prepend(element('span', 'story-sidecar__meta', `${snapshot.storyCount} 段正文 · ${snapshot.loreCount} 条世界书`));
    if (state.lastUsage && state.lastUsage.id === state.target?.id && state.lastUsage.key === state.target?.key) {
        inspector.append(element('p', 'story-sidecar__meta', usageLabel(state.lastUsage.usage)));
    }
    const previous = new Set(Array.from(panelBody.querySelectorAll('.story-sidecar__inspector details[open]'), item => item.dataset.section));
    if (snapshot.people.length) {
        const evidence = details('在场人物识别依据');
        for (const person of snapshot.people) evidence.append(element('p', 'story-sidecar__meta', person.name + ' · ' + person.source));
        inspector.append(evidence);
    }
    for (const text of snapshot.notices) inspector.append(element('p', 'story-sidecar__meta', text));
    for (const [i, section] of snapshot.sections.entries()) {
        const item = details(section.title);
        item.dataset.section = String(i);
        item.open = previous.has(item.dataset.section);
        item.append(element('pre', 'story-sidecar__source', section.value));
        inspector.append(item);
    }
    return inspector;
}

function renderDiagnosis(diagnosis) {
    const pane = details('查看本次返回');
    pane.classList.add('story-sidecar__diagnosis');
    const locked = state.busy || state.pending;
    if (diagnosis.reason) pane.append(element('p', '', `接口结束原因 · ${String(diagnosis.reason).slice(0, 140)}`));
    if (diagnosis.turns?.length) {
        pane.append(element('p', '', '采用后会保存下面的玩家消息与完整角色回复。'));
        for (const turn of diagnosis.turns) {
            const label = turn.role === 'user' ? '我' : turn.speaker;
            pane.append(element('p', '', [label, turn.action, turn.text].filter(Boolean).join(' · ')));
        }
        pane.append(button('采用完整部分', () => void acceptPartial(diagnosis), locked));
    }
    if (diagnosis.kind === 'truncated' && diagnosis.tokens !== 65536) pane.append(button('提高输出上限重试', () => void send(true), locked));
    if (diagnosis.output) {
        const raw = details('查看模型原文');
        raw.append(element('pre', 'story-sidecar__source', diagnosis.output.slice(0, 10000)));
        pane.append(raw);
    }
    return pane;
}

function render() {
    assistant?.refresh();
    const target = state.target;
    if (!target || !host.same(target)) return;
    const draft = currentDraft();
    const saved = currentRecord();
    const last = latestFloor(host.chat());
    const readOnly = target.floor !== last;
    const reveal = state.reveal?.target === target ? state.reveal : null;
    const turns = reveal ? saved.turns.slice(0, reveal.count) : [...saved.turns, ...state.optimistic];
    const waiting = !readOnly && state.pending && !reveal?.playing;
    const inspection = state.inspection?.target === target ? state.inspection : null;
    const aiLoading = inspection?.kind === 'ai';
    const oldTranscript = panelBody.querySelector('.story-sidecar__transcript');
    const transcriptScroll = oldTranscript?.scrollTop ?? 0;
    const wasAtBottom = oldTranscript && oldTranscript.scrollHeight - oldTranscript.clientHeight - transcriptScroll <= 4;
    const inspectorScroll = panelBody.querySelector('.story-sidecar__inspector')?.scrollTop ?? 0;
    const targetsScroll = panelBody.querySelector('.story-sidecar__targets')?.scrollLeft ?? 0;
    const focused = document.activeElement;
    const editing = focused?.classList.contains('story-sidecar__input');
    const caret = editing ? [focused.selectionStart, focused.selectionEnd] : null;
    const header = element('header', 'story-sidecar__header');
    const heading = element('div', 'story-sidecar__heading');
    heading.append(element('strong', 'story-sidecar__heading-title', `场景对话 · 第 ${target.floor} 楼`));
    const scene = state.snapshot?.scene ?? host.sceneAt(target.floor);
    const description = scene && [scene.date, scene.time, scene.place].filter(Boolean).join(' · ');
    if (description) heading.append(element('div', 'story-sidecar__scene', description));
    header.append(heading);
    const toolbar = element('div', 'story-sidecar__toolbar');
    const contextButton = button('资料', () => {
        state.showContext = !state.showContext;
        render();
        panelBody.querySelector('.story-sidecar__context-toggle')?.focus({ preventScroll: true });
    });
    contextButton.classList.add('story-sidecar__context-toggle');
    contextButton.setAttribute('aria-expanded', String(state.showContext));
    contextButton.setAttribute('aria-controls', 'story-sidecar-context');
    const settings = button('设置', () => openSettings());
    settings.setAttribute('aria-haspopup', 'dialog');
    const assistantButton = button('助手', event => assistant?.open(event.currentTarget));
    assistantButton.setAttribute('aria-controls', 'story-sidecar-assistant');
    const close = button('收起', () => { state.target = null; refresh(); }, state.pending || aiLoading);
    const loadDisabled = state.pending || state.busy || Boolean(inspection);
    toolbar.append(contextButton,
        button(inspection && !aiLoading ? '正在读取…' : '本地加载', () => void inspect('local'), loadDisabled),
        button(aiLoading ? 'AI 识别中…' : 'AI 补识别', () => void inspect('ai'), loadDisabled));
    toolbar.append(assistantButton, settings, close);
    header.append(toolbar);
    if (!close.disabled) {
        heading.tabIndex = 0;
        heading.setAttribute('role', 'button');
        heading.title = '收起场景对话';
        header.classList.add('story-sidecar__collapsible');
        header.addEventListener('click', event => {
            if (!event.target.closest('button, a, input, select, textarea') && !window.getSelection()?.toString()) close.click();
        });
        heading.addEventListener('keydown', event => {
            if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); close.click(); }
        });
    }
    const transcript = element('div', 'story-sidecar__transcript');
    transcript.setAttribute('aria-label', '对话记录');
    transcript.dataset.anchor = JSON.stringify([target.id, target.key]);
    transcript.dataset.progress = `${turns.length}:${Boolean(reveal?.actionOnly)}:${waiting}`;
    const excerpt = host.excerptAt(target.floor);
    if (excerpt.length) {
        const ending = element('aside', 'story-sidecar__excerpt');
        ending.setAttribute('aria-label', '正文末尾');
        ending.append(element('strong', 'story-sidecar__excerpt-title', '正文末尾'));
        for (const text of excerpt) ending.append(element('p', '', text));
        transcript.append(ending);
    }
    for (const [index, turn] of turns.entries()) {
        const own = turn.role === 'user';
        const line = element('div', `story-sidecar__line story-sidecar__line--${own ? 'user' : 'assistant'}`);
        const label = own ? audienceLabel(turn.audience) || turn.speaker : turn.speaker;
        const avatar = element('span', 'story-sidecar__avatar', own ? '我' : Array.from(label || '角')[0]);
        const gender = (own ? state.snapshot?.playerGender : state.snapshot?.avatarGenders?.[label]) || turn.gender;
        setGender(avatar, gender);
        avatar.setAttribute('aria-hidden', 'true');
        line.append(avatar);
        line.append(element('span', 'story-sidecar__speaker', own ? `我${label ? ` · ${label}` : ''}` : label));
        const { action, text } = splitSpokenAction(turn.action, turn.text);
        if (action) line.append(element('p', 'story-sidecar__action', action));
        if (text && !(reveal?.actionOnly && index === turns.length - 1)) {
            line.append(element('div', 'story-sidecar__bubble story-sidecar__text', text));
        }
        transcript.append(line);
    }
    if (waiting) {
        const dots = element('div', 'story-sidecar__waiting');
        dots.setAttribute('role', 'status');
        dots.setAttribute('aria-label', '正在等角色回复');
        dots.append(element('span'), element('span'), element('span'));
        for (const dot of dots.children) dot.setAttribute('aria-hidden', 'true');
        transcript.append(dots);
    } else if (!excerpt.length && !turns.length) {
        transcript.append(element('p', 'story-sidecar__empty', '这里还没有现场对话。'));
    }
    const inspector = state.showContext ? renderContext() : null;
    const contents = inspector ? [header, inspector, transcript] : [header, transcript];

    if (!readOnly) contents.push(composer(draft, state.pending || state.busy || aiLoading));
    if (!state.pending && (state.status || state.busy)) {
        const status = element('p', `story-sidecar__status${state.error && !state.busy ? ' story-sidecar__status--error' : ''}`,
            state.busy ? '正文生成中。' : state.status);
        status.setAttribute('role', 'status');
        contents.push(status);
    }
    if (!readOnly && !state.pending && state.diagnosis
        && (state.diagnosis.output || state.diagnosis.reason || state.diagnosis.kind === 'truncated')) {
        contents.push(renderDiagnosis(state.diagnosis));
    }
    panelBody.replaceChildren(...contents);
    if (oldTranscript?.dataset.anchor === transcript.dataset.anchor) {
        const newContent = oldTranscript.dataset.progress !== transcript.dataset.progress;
        transcript.scrollTop = wasAtBottom || newContent ? transcript.scrollHeight : transcriptScroll;
    }
    if (inspector) inspector.scrollTop = inspectorScroll;
    const targets = panelBody.querySelector('.story-sidecar__targets');
    if (targets) targets.scrollLeft = targetsScroll;
    const input = panelBody.querySelector('.story-sidecar__input');
    if (caret && input && !input.disabled) {
        input.focus({ preventScroll: true });
        input.setSelectionRange(...caret);
    }
}

function observe(chatNode) {
    if (observedChat === chatNode) return;
    observer?.disconnect();
    observedChat = chatNode;
    observer = new MutationObserver(schedule);
    if (chatNode) observer.observe(chatNode, { childList: true });
}

function refresh() {
    const chatNode = document.querySelector('#chat');
    const sendForm = document.querySelector('#send_form');
    if (!chatNode || !sendForm) return;
    host.captureLegacy();
    assistant?.refresh();
    observe(chatNode);
    const chat = host.chat();
    const last = latestFloor(chat);
    const branches = branchKeys(chat);
    const hasTurns = floor => Boolean(branches[floor] && host.thread(floor, branches[floor])?.turns?.length);
    const managed = window.__TAURITAVERN__?.api?.chatSurface?.isManagedOwnershipRequired?.() === true;
    if (!host.same(state.target)) state.target = null;
    for (const entry of chatNode.querySelectorAll('.story-sidecar__entry')) {
        const floor = Number(entry.dataset.floor);
        if (managed || floor === state.target?.floor || (floor !== last && !hasTurns(floor))) entry.remove();
    }
    if (!managed) {
        for (const row of chatNode.querySelectorAll('.mes[mesid]')) {
            const floor = Number(row.getAttribute('mesid'));
            if (state.target?.floor === floor || (floor !== last && !hasTurns(floor))) continue;
            const block = row.querySelector('.mes_block');
            if (!block) continue;
            const entry = block.querySelector('.story-sidecar__entry');
            if (entry) labelEntry(entry, floor, host.sceneAt(floor), floor === last);
            else block.append(sceneEntry(floor, floor === last));
        }
    }
    const anchorBlock = !managed && state.target
        ? chatNode.querySelector(`.mes[mesid="${state.target.floor}"] .mes_block`) : null;
    root.classList.toggle('story-sidecar--docked', !anchorBlock);
    root.classList.toggle('story-sidecar--collapsed', !state.target);
    if (state.target) {
        if (anchorBlock && root.parentNode !== anchorBlock) anchorBlock.append(root);
        if (!anchorBlock && root.nextElementSibling !== sendForm) sendForm.before(root);
        render();
    } else if (last >= 0 && (managed || !chatNode.querySelector('.story-sidecar__entry'))) {
        if (root.nextElementSibling !== sendForm) sendForm.before(root);
        const header = element('div', 'story-sidecar__launchbar');
        header.append(sceneEntry(last, true));
        if (managed) {
            const previous = Object.keys(host.threads()).map(key => Number(key.split(':')[0]))
                .filter(floor => floor !== last && hasTurns(floor));
            if (previous.length) {
                const select = element('select', 'story-sidecar__select');
                select.setAttribute('aria-label', '查看有对话的旧楼层');
                select.append(new Option('回看旧楼层', ''));
                for (const floor of [...new Set(previous)].sort((a, b) => b - a)) select.append(new Option(`第 ${floor} 楼`, String(floor)));
                select.addEventListener('change', () => { if (select.value !== '') open(Number(select.value)); });
                header.append(select);
            }
        }
        panelBody.replaceChildren(header);
    } else root.remove();
}

function schedule() {
    if (queued) return;
    queued = true;
    window.requestAnimationFrame(() => {
        queued = false;
        refresh();
    });
}

function storySignal() {
    const ctx = host.context();
    const flags = [ctx?.is_send_press, ctx?.isGenerating, ctx?.is_generate_in_progress, ctx?.generationInProgress,
        ctx?.streamingInProgress, window.is_send_press];
    if (flags.includes(true)) return true;
    const send = document.getElementById('send_but');
    if (send?.matches('.fa-stop, .fa-circle-stop, [data-mode="stop"]')
        || send?.querySelector('.fa-stop, .fa-circle-stop')) return true;
    const stop = document.querySelector('#mes_stop, #mes_stop_btn, #stop_button');
    if (stop) {
        const style = window.getComputedStyle(stop);
        return stop.getClientRects().length > 0 && style.visibility !== 'hidden' && style.opacity !== '0';
    }
    return flags.includes(false) ? false : null;
}

function finishStory() {
    window.clearTimeout(storyMonitor);
    storyMonitor = null;
    storyIdleSince = null;
    storySawActive = false;
    state.busy = false;
    schedule();
}

function monitorStory() {
    window.clearTimeout(storyMonitor);
    if (!host.isSideRequest()) {
        const signal = storySignal();
        if (signal === true) {
            storySawActive = true;
            storyIdleSince = null;
            if (!state.busy) {
                state.busy = true;
                schedule();
            }
        } else if (signal === false && state.busy) {
            storyIdleSince ??= Date.now();
            if (Date.now() - storyIdleSince >= (storySawActive ? 1000 : 4000)) {
                finishStory();
                return;
            }
        } else {
            storyIdleSince = null;
        }
    }
    if (state.busy) storyMonitor = window.setTimeout(monitorStory, 250);
}

function init(attempt = 0) {
    if (bound) return;
    const ctx = host.context();
    if (!ctx?.eventSource || !ctx.eventTypes || !document.querySelector('#chat') || !document.querySelector('#send_form')) {
        if (attempt < 120) window.setTimeout(() => init(attempt + 1), 250);
        return;
    }
    bound = true;
    assistant = createAssistant(host, {
        generation, assistantPage, openSettings, getAppearance: () => root.style, showAssistantFloating,
        writable: target => !state.pending && state.inspection?.kind !== 'ai' && !host.isSideRequest() && writable(target),
    });
    host.setAssistantProfile(assistant.profile);
    host.captureLegacy();
    const events = ctx.eventTypes;
    const on = (key, listener) => { if (events[key]) ctx.eventSource.on(events[key], listener); };
    const sendForm = document.querySelector('#send_form');
    if (sendForm) {
        const nativeControls = new MutationObserver(monitorStory);
        nativeControls.observe(sendForm, { attributes: true, subtree: true, childList: true,
            attributeFilter: ['class', 'style', 'hidden', 'data-mode'] });
        const stop = document.querySelector('#mes_stop, #mes_stop_btn, #stop_button');
        if (stop && !sendForm.contains(stop)) nativeControls.observe(stop, { attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
    }
    on('CHAT_CHANGED', () => {
        state.target = null;
        state.snapshot = null;
        state.diagnosis = null;
        void host.endGeneration(false);
        finishStory();
    });
    on('GENERATION_AFTER_COMMANDS', (type, options, dryRun) => {
        if (dryRun || host.isSideRequest() || (type && !['normal', 'continue', 'regenerate', 'swipe', 'group_chat'].includes(type))) return;
        state.busy = true;
        storyIdleSince = null;
        try { host.onGeneration(type, options, dryRun); } catch (error) { console.warn('楼内对话交接失败', error); }
        monitorStory();
        schedule();
    });
    for (const key of ['CHAT_COMPLETION_PROMPT_READY', 'GENERATE_AFTER_DATA', 'GENERATE_AFTER_COMBINE_PROMPTS']) {
        on(key, (payload, dryRun) => {
            host.verifyHandoff(payload, dryRun);
            schedule();
        });
    }
    for (const key of ['GENERATION_ENDED', 'GENERATION_STOPPED']) on(key, generation => {
        if (typeof generation === 'string' && generation.startsWith('story-sidecar-')) return;
        if (host.isSideRequest()) return;
        finishStory();
        void host.endGeneration(key === 'GENERATION_ENDED').then(schedule, error => console.warn('夭夭在场状态保存失败', error));
    });
    on('MESSAGE_EDITED', async floor => {
        try { await host.rebindEdited(floor); }
        catch (error) { console.warn('编辑楼层的交接记录保存失败', error); }
        schedule();
    });
    for (const key of ['CHARACTER_MESSAGE_RENDERED', 'USER_MESSAGE_RENDERED', 'MESSAGE_SWIPED', 'MESSAGE_DELETED', 'MORE_MESSAGES_LOADED']) on(key, schedule);
    monitorStory();
    schedule();
}

init();

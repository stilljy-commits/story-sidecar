import { audienceLabel, dialoguePrompts, latestFloor, parseRound } from './core.js';
import { createHost } from './host.js';

const host = createHost(window);
const drafts = new Map();
const state = { target: null, pending: false, busy: false, snapshot: null, status: '', error: false };
const root = document.createElement('section');
root.className = 'story-sidecar';
root.setAttribute('aria-label', '楼内对话');
const panelBody = document.createElement('div');
root.append(panelBody);
let queued = false;
let bound = false;
let observedChat = null;
let observer = null;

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
    if (!drafts.has(scope)) drafts.set(scope, { mode: 'none', names: [], manual: [], style: 'light', text: '', showManual: false });
    return drafts.get(scope);
}

function currentRecord() {
    return host.threads()[state.target?.key] ?? { turns: [] };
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
    state.error = false;
    state.status = '';
    refresh();
    if (state.target) void inspect();
}

async function inspect() {
    const target = state.target;
    if (!target || !host.same(target)) return;
    const draft = currentDraft();
    try {
        const snapshot = await host.read(target, draft.names, draft.text);
        if (state.target !== target || !host.same(target) || state.pending) return;
        state.snapshot = snapshot;
        render();
    } catch (error) {
        if (state.target === target) notice(error.message, true);
    }
}

async function send() {
    const target = state.target;
    if (state.pending || state.busy || !host.same(target) || target.floor !== latestFloor(host.chat())) return;
    const draft = currentDraft();
    const text = draft.text.trim();
    if (!text) return notice('请填写要说的话或动作。', true);
    state.pending = true;
    notice('正在等角色回答…');
    try {
        const snapshot = await host.read(target, draft.mode === 'all' ? peopleIn(state.snapshot, draft) : draft.names, text);
        if (!host.same(target) || state.busy || latestFloor(host.chat()) !== target.floor) throw new Error('正文已变化。草稿已保留。');
        state.snapshot = snapshot;
        const present = peopleIn(snapshot, draft);
        const names = draft.mode === 'all' ? present : draft.names.filter(name => present.includes(name));
        if (draft.mode === 'selected' && !names.length) throw new Error('原来选中的人物已不在名单，请重新选择。');
        const scene = { present, audience: { mode: draft.mode, names } };
        const messages = dialoguePrompts(snapshot, scene, currentRecord().turns, text, draft.style);
        const answer = await host.generate(messages);
        const turns = parseRound(answer, scene, text);
        if (!host.same(target) || latestFloor(host.chat()) !== target.floor) throw new Error('楼层已变化。草稿保留在原楼。');
        await host.update(target, record => ({
            ...record, turns: [...record.turns, ...turns],
        }));
        draft.text = '';
        if (state.target === target) state.status = '已保存，续写时自动带入。';
    } catch (error) {
        if (state.target === target) {
            state.status = error.message || '发送失败。';
            state.error = true;
        }
    } finally {
        state.pending = false;
        refresh();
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

function composer(draft, disabled) {
    const box = element('div', 'story-sidecar__composer');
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
        targets.append(targetButton(label, label, draft.mode === mode, () => {
            draft.mode = mode;
            draft.names = [];
            render();
        }));
    }
    const people = peopleIn(state.snapshot, draft);
    const abbreviations = people.map(name => Array.from(name).slice(-2).join(''));
    for (const [index, name] of people.entries()) {
        const short = abbreviations[index];
        const label = abbreviations.indexOf(short) === abbreviations.lastIndexOf(short) ? short : name;
        targets.append(targetButton(label, name, draft.mode === 'selected' && draft.names.includes(name), () => {
            const selected = draft.mode === 'selected' ? draft.names : [];
            draft.names = selected.includes(name) ? selected.filter(item => item !== name) : [...selected, name];
            draft.mode = draft.names.length ? 'selected' : 'none';
            render();
        }));
    }
    targets.append(targetButton('指定…', '手动指定人物', draft.showManual, () => {
        draft.showManual = !draft.showManual;
        render();
        if (draft.showManual) panelBody.querySelector('.story-sidecar__manual-input')?.focus();
    }));
    box.append(targets);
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
            draft.names = [...new Set([...(draft.mode === 'selected' ? draft.names : []), actor])];
            draft.mode = 'selected';
            draft.showManual = false;
            render();
        };
        name.addEventListener('keydown', event => {
            if (event.key !== 'Enter' || event.isComposing) return;
            event.preventDefault();
            add();
        });
        manual.append(name, button('添加', add, disabled));
        box.append(manual);
    }

    const row = element('div', 'story-sidecar__input-row');
    const input = element('textarea', 'story-sidecar__input');
    input.setAttribute('aria-label', '你要说的话和动作');
    input.placeholder = '说一句话，也可以写下你的动作…';
    input.maxLength = 600;
    input.rows = 2;
    input.value = draft.text;
    input.disabled = disabled;
    input.addEventListener('input', () => { draft.text = input.value; });
    input.addEventListener('keydown', event => {
        if (event.isComposing || event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
        event.preventDefault();
        void send();
    });
    const mode = element('select', 'story-sidecar__select');
    mode.setAttribute('aria-label', '玩家表达方式');
    mode.append(new Option('轻修原意', 'light'), new Option('情境润色', 'polish'));
    mode.value = draft.style;
    mode.disabled = disabled;
    mode.addEventListener('change', () => { draft.style = mode.value; });
    const actions = element('div', 'story-sidecar__actions');
    const sendButton = button('发送', () => void send(), disabled);
    sendButton.classList.add('story-sidecar__send');
    actions.append(mode, sendButton);
    row.append(input, actions);
    box.append(row);
    return box;
}

function render() {
    const target = state.target;
    if (!target || !host.same(target)) return;
    const draft = currentDraft();
    const saved = currentRecord();
    const last = latestFloor(host.chat());
    const readOnly = target.floor !== last;
    const wasInspecting = panelBody.querySelector('[data-sidecar-context]')?.open;
    const oldTranscript = panelBody.querySelector('.story-sidecar__transcript');
    const transcriptScroll = oldTranscript?.scrollTop ?? 0;
    const targetsScroll = panelBody.querySelector('.story-sidecar__targets')?.scrollLeft ?? 0;
    const focused = document.activeElement;
    const editing = focused?.classList.contains('story-sidecar__input');
    const caret = editing ? [focused.selectionStart, focused.selectionEnd] : null;
    const header = element('header', 'story-sidecar__header');
    const heading = element('div', 'story-sidecar__heading');
    heading.append(element('strong', '', `楼内对话 · 第 ${target.floor} 楼`));
    const scene = state.snapshot?.scene;
    const description = scene && [scene.date, scene.time, scene.place].filter(Boolean).join(' · ');
    if (description) heading.append(element('div', 'story-sidecar__scene', description));
    header.append(heading);
    header.append(button('收起', () => { state.target = null; refresh(); }, state.pending));
    const transcript = element('div', 'story-sidecar__transcript');
    transcript.setAttribute('aria-label', '对话记录');
    transcript.dataset.version = `${target.id}:${target.key}:${saved.turns.length}`;
    for (const turn of saved.turns) {
        const own = turn.role === 'user';
        const line = element('div', `story-sidecar__line story-sidecar__line--${own ? 'user' : 'assistant'}`);
        const label = own ? audienceLabel(turn.audience) || turn.speaker : turn.speaker;
        line.append(element('span', 'story-sidecar__speaker', own ? `我${label ? ` · ${label}` : ''}` : label));
        const bubble = element('div', 'story-sidecar__bubble');
        if (turn.action) bubble.append(element('div', 'story-sidecar__action', turn.action));
        if (turn.text) bubble.append(element('div', 'story-sidecar__text', turn.text));
        line.append(bubble);
        transcript.append(line);
    }
    if (!saved.turns.length) transcript.append(element('p', 'story-sidecar__empty', '这里还没有现场对话。'));
    const contents = [header, transcript];

    const inspector = details('查看读取的资料');
    inspector.dataset.sidecarContext = '';
    inspector.open = Boolean(wasInspecting);
    inspector.append(button('重新读取', () => void inspect(), state.pending));
    if (state.snapshot) {
        const snapshot = state.snapshot;
        const preview = element('div', 'story-sidecar__context');
        preview.append(element('p', 'story-sidecar__meta', `${snapshot.storyCount} 段正文 · ${snapshot.loreCount} 条世界书`));
        for (const text of snapshot.notices) preview.append(element('p', 'story-sidecar__meta', text));
        for (const section of snapshot.sections) {
            const item = details(section.title);
            item.append(element('pre', 'story-sidecar__source', section.value));
            preview.append(item);
        }
        inspector.append(preview);
    }
    contents.push(inspector);

    if (!readOnly) contents.push(composer(draft, state.pending || state.busy));
    if (state.status || state.busy) {
        const status = element('p', `story-sidecar__status${state.error ? ' story-sidecar__status--error' : ''}`,
            state.status || '正文生成中。');
        status.setAttribute('role', 'status');
        contents.push(status);
    }
    panelBody.replaceChildren(...contents);
    transcript.scrollTop = oldTranscript?.dataset.version === transcript.dataset.version ? transcriptScroll : transcript.scrollHeight;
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
    observe(chatNode);
    const chat = host.chat();
    const last = latestFloor(chat);
    const managed = window.__TAURITAVERN__?.api?.chatSurface?.isManagedOwnershipRequired?.() === true;
    if (!host.same(state.target)) state.target = null;
    for (const entry of chatNode.querySelectorAll('.story-sidecar__entry')) {
        const floor = Number(entry.dataset.floor);
        if (managed || (floor !== last && !host.threads()[host.anchor(floor)?.key]?.turns?.length)) entry.remove();
    }
    if (!managed) {
        for (const row of chatNode.querySelectorAll('.mes[mesid]')) {
            const floor = Number(row.getAttribute('mesid'));
            if (floor !== last && !host.threads()[host.anchor(floor)?.key]?.turns?.length) continue;
            const block = row.querySelector('.mes_block');
            if (!block || block.querySelector('.story-sidecar__entry')) continue;
            const entry = button(floor === last ? '楼内对话' : '查看楼内对话', () => open(floor));
            entry.classList.add('story-sidecar__entry');
            entry.dataset.floor = String(floor);
            block.append(entry);
        }
    }
    const anchorBlock = !managed && state.target
        ? chatNode.querySelector(`.mes[mesid="${state.target.floor}"] .mes_block`) : null;
    root.classList.toggle('story-sidecar--docked', !anchorBlock);
    if (state.target) {
        if (anchorBlock && root.parentNode !== anchorBlock) anchorBlock.append(root);
        if (!anchorBlock && root.nextElementSibling !== sendForm) sendForm.before(root);
        render();
    } else if (last >= 0 && (managed || !chatNode.querySelector('.story-sidecar__entry'))) {
        if (root.nextElementSibling !== sendForm) sendForm.before(root);
        const header = element('header', 'story-sidecar__header');
        header.append(button(`楼内对话 · 第 ${last} 楼`, () => open(last)));
        if (managed) {
            const previous = Object.keys(host.threads()).map(key => Number(key.split(':')[0]))
                .filter(floor => floor !== last && host.threads()[host.anchor(floor)?.key]?.turns?.length);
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

function init(attempt = 0) {
    if (bound) return;
    const ctx = host.context();
    if (!ctx?.eventSource || !ctx.eventTypes || !document.querySelector('#chat')) {
        if (attempt < 120) window.setTimeout(() => init(attempt + 1), 250);
        return;
    }
    bound = true;
    const events = ctx.eventTypes;
    const on = (key, listener) => { if (events[key]) ctx.eventSource.on(events[key], listener); };
    on('CHAT_CHANGED', () => {
        state.target = null;
        state.busy = false;
        state.snapshot = null;
        host.clearHandoff();
        schedule();
    });
    on('GENERATION_AFTER_COMMANDS', (type, options, dryRun) => {
        if (dryRun || host.isSideRequest() || (type && !['normal', 'continue', 'regenerate', 'swipe', 'group_chat'].includes(type))) return;
        state.busy = true;
        try { host.onGeneration(type, options, dryRun); } catch (error) { console.warn('楼内对话交接失败', error); }
        schedule();
    });
    for (const key of ['GENERATION_ENDED', 'GENERATION_STOPPED']) on(key, generation => {
        if (typeof generation === 'string' && generation.startsWith('story-sidecar-')) return;
        state.busy = false;
        host.clearHandoff();
        schedule();
    });
    for (const key of ['CHARACTER_MESSAGE_RENDERED', 'USER_MESSAGE_RENDERED', 'MESSAGE_SWIPED', 'MESSAGE_EDITED', 'MESSAGE_DELETED', 'MORE_MESSAGES_LOADED']) on(key, schedule);
    schedule();
}

init();

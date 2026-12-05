import { cleanNarrative, dialoguePrompts, latestFloor } from './core.js';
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
    if (!drafts.has(scope)) drafts.set(scope, { speaker: '', text: '', note: undefined });
    return drafts.get(scope);
}

function currentRecord() {
    return host.threads()[state.target?.key] ?? { turns: [], handoff: '' };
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
        const snapshot = await host.read(target, draft.speaker, draft.text);
        if (state.target !== target || !host.same(target)) return;
        state.snapshot = snapshot;
        if (!draft.speaker) draft.speaker = snapshot.people.find(person => person.confirmed)?.name || snapshot.people[0]?.name || '';
        render();
    } catch (error) {
        if (state.target === target) notice(error.message, true);
    }
}

async function send() {
    const target = state.target;
    if (state.pending || state.busy || !host.same(target) || target.floor !== latestFloor(host.chat())) return;
    const draft = currentDraft();
    const speaker = draft.speaker.trim();
    const text = draft.text.trim();
    if (!speaker || !text) return notice('请填写说话对象和你要说的话。', true);
    state.pending = true;
    notice('正在等角色回答…');
    try {
        const snapshot = await host.read(target, speaker, text);
        state.snapshot = snapshot;
        if (state.busy || latestFloor(host.chat()) !== target.floor) throw new Error('正文已开始推进。草稿已保留。');
        const messages = dialoguePrompts(snapshot, speaker, currentRecord().turns, text);
        const answer = await host.generate(messages);
        const reply = cleanNarrative(typeof answer === 'string' ? answer : answer?.text).slice(0, 1000);
        if (!reply) throw new Error('模型没有返回可用台词。');
        if (!host.same(target) || latestFloor(host.chat()) !== target.floor) throw new Error('楼层已变化。草稿保留在原楼。');
        await host.update(target, record => ({
            ...record, turns: [...record.turns, { role: 'user', speaker, text }, { role: 'assistant', speaker, text: reply }],
        }));
        draft.text = '';
        draft.note = undefined;
        state.status = '对话已保存。';
    } catch (error) {
        state.status = error.message || '发送失败。';
        state.error = true;
    } finally {
        state.pending = false;
        refresh();
    }
}

async function confirmHandoff(note) {
    const target = state.target;
    if (state.pending || state.busy || !host.same(target) || target.floor !== latestFloor(host.chat())) return;
    if (typeof host.helper()?.injectPrompts !== 'function') return notice('酒馆助手的提示词注入接口未就绪。', true);
    const content = note.trim();
    if (!content) return notice('请先填写要交给正文的内容。', true);
    state.pending = true;
    render();
    try {
        await host.update(target, record => ({ ...record, handoff: content }));
        notice('已带入。回到酒馆主输入框正常发送即可续写。');
    } catch (error) {
        notice(error.message, true);
    } finally {
        state.pending = false;
        render();
    }
}

function details(title) {
    const node = element('details', 'story-sidecar__details');
    node.append(element('summary', '', title));
    return node;
}

function render() {
    const target = state.target;
    if (!target || !host.same(target)) return;
    const draft = currentDraft();
    const saved = currentRecord();
    const last = latestFloor(host.chat());
    const readOnly = target.floor !== last;
    const wasInspecting = panelBody.querySelector('[data-sidecar-context]')?.open;
    const wasConfirming = panelBody.querySelector('[data-sidecar-handoff]')?.open;
    const header = element('header', 'story-sidecar__header');
    header.append(element('strong', '', `楼内对话 · 第 ${target.floor} 楼`));
    header.append(button('收起', () => { state.target = null; refresh(); }, state.pending));
    const contents = [header];

    if (saved.turns.length) {
        const transcript = element('div', 'story-sidecar__transcript');
        transcript.setAttribute('aria-label', '对话记录');
        for (const turn of saved.turns) {
            const line = element('div', `story-sidecar__line story-sidecar__line--${turn.role}`);
            line.append(element('span', 'story-sidecar__speaker', turn.role === 'user' ? `你 → ${turn.speaker}` : turn.speaker));
            line.append(element('span', 'story-sidecar__text', turn.text));
            transcript.append(line);
        }
        contents.push(transcript);
    }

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

    if (!readOnly) {
        const row = element('div', 'story-sidecar__input-row');
        const speaker = element('input', 'story-sidecar__speaker-input');
        speaker.type = 'text';
        speaker.maxLength = 60;
        speaker.setAttribute('aria-label', '对话对象');
        speaker.setAttribute('list', 'story-sidecar-people');
        speaker.placeholder = '对谁说';
        speaker.value = draft.speaker;
        speaker.disabled = state.pending || state.busy;
        speaker.addEventListener('input', () => { draft.speaker = speaker.value; });
        const list = element('datalist');
        list.id = 'story-sidecar-people';
        for (const person of state.snapshot?.people ?? []) {
            const option = element('option');
            option.value = person.name;
            option.label = person.source;
            list.append(option);
        }
        const input = element('textarea', 'story-sidecar__input');
        input.setAttribute('aria-label', '你要说的话');
        input.placeholder = '在这幕里说一句话…';
        input.maxLength = 600;
        input.rows = 2;
        input.value = draft.text;
        input.disabled = state.pending || state.busy;
        input.addEventListener('input', () => { draft.text = input.value; });
        input.addEventListener('keydown', event => {
            if (event.isComposing || event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
            event.preventDefault();
            void send();
        });
        row.append(speaker, list, input, button('说话', () => void send(), state.pending || state.busy));
        contents.push(row);
        if (saved.turns.length) {
            const confirm = details(saved.handoff ? '已带入正文 · 编辑' : '带入下一楼');
            confirm.dataset.sidecarHandoff = '';
            confirm.open = Boolean(wasConfirming);
            const note = element('textarea', 'story-sidecar__input');
            note.rows = 3;
            note.maxLength = 1250;
            note.setAttribute('aria-label', '要带入正文的内容');
            const proposal = saved.turns.slice(-6).map(turn => turn.role === 'user'
                ? `我对${turn.speaker}说：${turn.text}` : `${turn.speaker}：${turn.text}`).join('\n');
            note.value = draft.note ?? (saved.handoff || proposal.slice(0, 1250));
            note.disabled = state.pending || state.busy;
            note.addEventListener('input', () => { draft.note = note.value; });
            confirm.append(note, button('确认带入', () => void confirmHandoff(note.value), state.pending || state.busy));
            contents.push(confirm);
        }
    }
    if (state.status || state.busy) {
        const status = element('p', `story-sidecar__status${state.error ? ' story-sidecar__status--error' : ''}`,
            state.status || '正文生成中。');
        status.setAttribute('role', 'status');
        contents.push(status);
    }
    panelBody.replaceChildren(...contents);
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
        if (dryRun || (type && !['normal', 'continue', 'regenerate', 'swipe', 'group_chat'].includes(type))) return;
        state.busy = true;
        try { host.onGeneration(type, options, dryRun); } catch (error) { console.warn('楼内对话交接失败', error); }
    });
    for (const key of ['GENERATION_ENDED', 'GENERATION_STOPPED']) on(key, () => {
        state.busy = false;
        host.clearHandoff();
        schedule();
    });
    for (const key of ['CHARACTER_MESSAGE_RENDERED', 'USER_MESSAGE_RENDERED', 'MESSAGE_SWIPED', 'MESSAGE_EDITED', 'MESSAGE_DELETED', 'MORE_MESSAGES_LOADED']) on(key, schedule);
    schedule();
}

init();

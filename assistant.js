import { assistantPrompts, branchAssistant, defaultAssistant, readAssistantAnswer } from './assistant-data.js';
import { latestFloor } from './core.js';

const profileKey = 'story_sidecar_assistant_profiles_v1';
const iconKey = 'story_sidecar_assistant_icon_v1';

function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
}

function button(label, onClick, className = '') {
    const element = node('button', `story-sidecar__button ${className}`, label);
    element.type = 'button';
    element.addEventListener('click', onClick);
    return element;
}

function load(key, fallback) {
    try { return JSON.parse(window.localStorage.getItem(key)) ?? fallback; }
    catch { return fallback; }
}

function label(text, input) {
    const field = node('label', 'story-sidecar__assistant-field');
    field.append(node('span', '', text), input);
    return field;
}

function itemCard(item) {
    const card = node('div', 'story-sidecar__assistant-item');
    card.append(node('strong', '', item.name), node('div', '', `效果 · ${item.effect}`), node('div', '', `用法 · ${item.method}`));
    if (item.conditions) card.append(node('div', '', `条件 · ${item.conditions}`));
    if (item.singleUse) card.append(node('div', 'story-sidecar__meta', '一次性'));
    return card;
}

function chatLine(own, name, text) {
    const line = node('div', `story-sidecar__line story-sidecar__line--${own ? 'user' : 'assistant'}`);
    const avatar = node('span', 'story-sidecar__avatar', Array.from(name)[0] || '·');
    avatar.setAttribute('aria-hidden', 'true');
    line.append(avatar, node('span', 'story-sidecar__speaker', name),
        node('div', 'story-sidecar__bubble story-sidecar__text', text));
    return line;
}

export function createAssistant(host, { generation, writable, getAppearance }) {
    const stored = load(profileKey, {});
    const profiles = new Map(Object.entries(stored && typeof stored === 'object' ? stored : {}));
    const drafts = new Map();
    let size = Math.min(86, Math.max(34, Number(load(iconKey, defaultAssistant.size)) || defaultAssistant.size));
    let pending = null;
    let activeChat = '';
    let activeWork = '';
    let activeView = 'chat';
    let feedback = '';
    let optionsWork;
    let scrollToEnd = false;

    const root = node('section', 'story-sidecar story-sidecar__assistant');
    const panel = node('div', 'story-sidecar__assistant-window');
    panel.hidden = true;
    panel.id = 'story-sidecar-assistant';
    panel.setAttribute('aria-label', '助手聊天');
    const trigger = button('', () => panel.hidden ? show() : hide(), 'story-sidecar__assistant-launch');
    trigger.append(node('span', 'story-sidecar__assistant-symbol'));
    trigger.setAttribute('aria-controls', panel.id);
    trigger.setAttribute('aria-expanded', 'false');
    const header = node('header', 'story-sidecar__header story-sidecar__assistant-header');
    const name = node('strong', 'story-sidecar__heading-title');
    const heading = node('div', 'story-sidecar__heading story-sidecar__assistant-heading');
    const mark = node('span', 'story-sidecar__assistant-mark', '✦');
    mark.setAttribute('aria-hidden', 'true');
    heading.append(mark, name);
    const actions = node('div', 'story-sidecar__toolbar');
    const inventoryButton = button('道具', () => view(activeView === 'items' ? 'chat' : 'items'));
    const settingsButton = button('设定', () => view(activeView === 'settings' ? 'chat' : 'settings'));
    const close = button('收起', hide);
    actions.append(inventoryButton, settingsButton, close);
    header.append(heading, actions);
    const transcript = node('div', 'story-sidecar__transcript story-sidecar__assistant-transcript');
    transcript.setAttribute('aria-label', '私聊记录');
    const inventory = node('div', 'story-sidecar__assistant-pane');
    inventory.setAttribute('aria-label', '已领取道具');
    const settings = node('form', 'story-sidecar__assistant-pane story-sidecar__assistant-settings');
    const profileName = node('input');
    profileName.maxLength = 24;
    profileName.required = true;
    const sources = node('select', 'story-sidecar__select');
    const persona = node('textarea');
    persona.rows = 6;
    persona.maxLength = 6500;
    persona.placeholder = '填写助手的性格、语气与能力，也可补充绑定的世界书人设。';
    const iconSize = node('input');
    iconSize.type = 'range';
    iconSize.min = 34;
    iconSize.max = 86;
    const iconLabel = node('output');
    const sizing = label('悬浮图标大小', iconSize);
    sizing.append(iconLabel);
    const save = node('button', 'story-sidecar__button story-sidecar__send', '保存设定');
    save.type = 'submit';
    settings.append(label('助手名称', profileName), label('人设世界书', sources), label('独立人设', persona), sizing, save);
    const composer = node('div', 'story-sidecar__assistant-composer');
    const input = node('textarea', 'story-sidecar__input');
    input.rows = 2;
    input.maxLength = 5000;
    const send = button('发送', () => void sendMessage(), 'story-sidecar__send');
    composer.append(input, send);
    const status = node('p', 'story-sidecar__status story-sidecar__assistant-status');
    status.setAttribute('role', 'status');
    const references = node('details', 'story-sidecar__details story-sidecar__assistant-resources');
    references.append(node('summary', '', '查看本轮资料'));
    references.hidden = true;
    panel.append(header, transcript, inventory, settings, references, composer, status);
    root.append(panel, trigger);
    document.body.append(root);

    const target = () => host.anchor(latestFloor(host.chat()));
    const getProfile = () => ({ ...defaultAssistant, ...profiles.get(host.workKey()) });
    const currentBranch = () => branchAssistant(host.assistantData(), host.chat());

    function applySize(value) {
        root.style.setProperty('--assistant-icon-size', `${value}px`);
        iconLabel.value = `${value}px`;
    }

    function show() {
        panel.hidden = false;
        trigger.setAttribute('aria-expanded', 'true');
        scrollToEnd = true;
        refresh();
        if (activeView === 'chat' && !input.disabled) input.focus({ preventScroll: true });
    }

    function hide() {
        panel.hidden = true;
        trigger.setAttribute('aria-expanded', 'false');
        trigger.focus({ preventScroll: true });
    }

    async function loadSettings() {
        const key = host.workKey();
        const profile = getProfile();
        optionsWork = key;
        profileName.value = profile.name;
        persona.value = profile.persona;
        iconSize.value = size;
        iconLabel.value = `${size}px`;
        sources.replaceChildren(new Option('仅使用独立人设', ''));
        if (profile.source) sources.append(new Option('读取已绑定条目…', profile.source, false, true));
        try {
            const list = await host.assistantSources();
            if (optionsWork !== key || host.workKey() !== key || activeView !== 'settings') return;
            const selection = sources.value;
            sources.replaceChildren(new Option('仅使用独立人设', ''),
                ...list.map(entry => new Option(entry.label, entry.id)));
            if (selection && !list.some(entry => entry.id === selection)) sources.append(new Option('原条目暂未读取到', selection));
            sources.value = selection;
        } catch {
            if (activeView === 'settings' && optionsWork === key) setFeedback('暂未读取到世界书，可直接填写人设。');
        }
    }

    function view(next) {
        if (activeView === 'settings' && next !== 'settings') applySize(size);
        activeView = next;
        if (next === 'settings') void loadSettings();
        if (next === 'chat') scrollToEnd = true;
        refresh();
    }

    function setFeedback(text) {
        feedback = text;
        status.textContent = text;
        status.hidden = !text;
    }

    function renderChat(branch, anchor) {
        const scroll = transcript.scrollTop;
        const atBottom = transcript.scrollHeight - transcript.clientHeight - scroll <= 6;
        const rows = [];
        for (const turn of branch.turns) {
            rows.push(chatLine(true, '我', turn.question));
            const response = chatLine(false, turn.name, turn.reply);
            if (turn.item) {
                const card = itemCard(turn.item);
                const received = branch.received.has(turn.id);
                const collect = button(received ? '已收下' : '收下道具', () => void recordEvent('receive', turn.id));
                collect.disabled = received || !anchor || Boolean(pending) || !writable(anchor);
                card.append(collect);
                response.append(card);
            }
            const included = branch.included.has(turn.id);
            const include = button(included ? '已带入正文' : '带入正文', () => void recordEvent('include', turn.id),
                'story-sidecar__assistant-action');
            include.disabled = included || !anchor || Boolean(pending) || !writable(anchor);
            response.append(include);
            rows.push(response);
        }
        if (pending?.id === anchor?.id && pending.question) {
            rows.push(chatLine(true, '我', pending.question));
            const waiting = node('div', 'story-sidecar__waiting');
            waiting.setAttribute('role', 'status');
            waiting.setAttribute('aria-label', '等待助手回复');
            for (let i = 0; i < 3; i++) waiting.append(node('span'));
            rows.push(waiting);
        }
        if (!rows.length) rows.push(node('p', 'story-sidecar__empty', '可以询问剧情、人物、旧事，或请助手提供道具。'));
        transcript.replaceChildren(...rows);
        transcript.scrollTop = atBottom || scrollToEnd ? transcript.scrollHeight : scroll;
        scrollToEnd = false;
    }

    function renderInventory(branch, anchor) {
        inventory.replaceChildren(...branch.inventory.map(entry => {
            const card = itemCard(entry.item);
            const state = node('div', 'story-sidecar__meta', entry.exhausted ? '已耗尽' : '持有中');
            card.append(state);
            if (entry.item.singleUse && !entry.exhausted) {
                const mark = button('记为已耗尽', () => void recordEvent('consume', entry.id));
                mark.disabled = !anchor || Boolean(pending) || !writable(anchor);
                card.append(mark);
            }
            return card;
        }));
        if (!inventory.firstChild) inventory.append(node('p', 'story-sidecar__empty', '收下道具后会显示在这里。'));
    }

    function refresh() {
        const anchor = target();
        const key = anchor?.id ?? '';
        const work = host.workKey();
        const profile = getProfile();
        trigger.hidden = !work;
        trigger.setAttribute('aria-label', `与${profile.name}私聊`);
        trigger.title = `与${profile.name}私聊`;
        name.textContent = profile.name;
        if (!work && !panel.hidden) hide();
        if (key !== activeChat || work !== activeWork) {
            activeChat = key;
            activeWork = work;
            input.value = drafts.get(key) || '';
            setFeedback('');
            references.hidden = true;
            references.open = false;
            if (activeView === 'settings' && !panel.hidden) void loadSettings();
            scrollToEnd = true;
        }
        if (panel.hidden) return;
        const appearance = getAppearance();
        for (const property of Array.from(appearance)) root.style.setProperty(property, appearance.getPropertyValue(property));
        panel.dataset.view = activeView;
        transcript.hidden = activeView !== 'chat';
        composer.hidden = activeView !== 'chat';
        inventory.hidden = activeView !== 'items';
        settings.hidden = activeView !== 'settings';
        inventoryButton.setAttribute('aria-pressed', String(activeView === 'items'));
        settingsButton.setAttribute('aria-pressed', String(activeView === 'settings'));
        input.disabled = !anchor || Boolean(pending);
        input.placeholder = anchor ? `跟${profile.name}说点什么…` : '正文生成后可以在这里私聊';
        send.disabled = !anchor || !writable(anchor) || Boolean(pending) || !input.value.trim();
        status.hidden = !feedback && (!anchor || writable(anchor) || activeView !== 'chat');
        status.textContent = feedback || '正文正在生成。';
        const branch = currentBranch();
        if (activeView === 'chat') renderChat(branch, anchor);
        if (activeView === 'items') renderInventory(branch, anchor);
    }

    async function sendMessage() {
        const anchor = target();
        const question = input.value.trim();
        if (!anchor || !question || !writable(anchor) || pending) return;
        const profile = getProfile();
        const branch = currentBranch();
        pending = { id: anchor.id, question };
        setFeedback('');
        scrollToEnd = true;
        refresh();
        try {
            const settings = generation.getApi();
            const previousQuestion = branch.turns.at(-1)?.question || '';
            const lookup = [question, previousQuestion.slice(0, 200)].filter(Boolean).join('\n');
            const snapshot = await host.read(anchor, [], lookup, { assistant: true, source: profile.source, name: profile.name });
            const preface = await generation.getPrompt();
            if (!writable(anchor)) throw new Error('正文或存档已变化。');
            const messages = assistantPrompts({ profile, source: snapshot.assistantPersona, snapshot, branch, question, preface });
            const response = await host.generate(messages, settings.maxTokens || (settings.source ? 3000 : undefined), settings);
            const result = readAssistantAnswer(response);
            if (!writable(anchor)) throw new Error('正文或存档已变化。');
            const id = Array.from(window.crypto.getRandomValues(new Uint32Array(3)), n => n.toString(36)).join('-');
            const turn = { id, key: anchor.key, floor: anchor.floor, name: profile.name, question,
                reply: result.reply, item: result.item };
            await host.updateAssistant(anchor, record => ({ ...record, turns: [...(record.turns ?? []), turn] }));
            drafts.delete(anchor.id);
            if (target()?.id === anchor.id) {
                input.value = '';
                const entries = [
                    ...(snapshot.assistantPersona ? [node('p', 'story-sidecar__meta', '已读取绑定的助手人设。')] : []),
                    ...snapshot.notices.map(message => node('p', 'story-sidecar__meta', message)),
                    ...snapshot.sections.map(section => {
                        const entry = node('details', 'story-sidecar__details');
                        entry.append(node('summary', '', section.title), node('pre', 'story-sidecar__source', section.value));
                        return entry;
                    }),
                ];
                references.replaceChildren(node('summary', '', '查看本轮资料'), ...entries);
                references.hidden = !entries.length;
                if (result.partial) setFeedback('已保存完整的助手台词。截断的道具交付未加入记录。');
            }
        } catch (error) {
            if (target()?.id === anchor.id) setFeedback(`${error?.message || '发送失败。'}草稿已保留。`);
        } finally {
            pending = null;
            scrollToEnd = true;
            refresh();
        }
    }

    async function recordEvent(type, turnId) {
        const anchor = target();
        if (!anchor || pending || !writable(anchor)) return;
        pending = { id: anchor.id };
        refresh();
        try {
            await host.updateAssistant(anchor, record => {
                const branch = branchAssistant(record, host.chat());
                const turn = branch.turns.find(value => value.id === turnId);
                if (!turn) throw new Error('请在当时的剧情分支确认。');
                if (type === 'include' && branch.included.has(turnId)
                    || type === 'receive' && (!turn.item || branch.received.has(turnId))
                    || type === 'consume' && !branch.inventory.some(entry => entry.id === turnId && entry.item.singleUse && !entry.exhausted)) return record;
                const event = { type, turnId, key: anchor.key, floor: anchor.floor };
                return { ...record, events: [...(record.events ?? []), event] };
            });
            if (target()?.id === anchor.id) setFeedback(type === 'receive' ? '已收下，续写可以使用。'
                : type === 'include' ? '已加入正文交接，其他人物仍按各自见闻行动。' : '已标记耗尽。');
        } catch (error) {
            if (target()?.id === anchor.id) setFeedback(error.message);
        } finally {
            pending = null;
            refresh();
        }
    }

    input.addEventListener('input', () => {
        drafts.set(activeChat, input.value);
        const anchor = target();
        send.disabled = !anchor || !writable(anchor) || Boolean(pending) || !input.value.trim();
    });
    input.addEventListener('keydown', event => {
        if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && !send.disabled) {
            event.preventDefault();
            void sendMessage();
        }
    });
    iconSize.addEventListener('input', () => applySize(Number(iconSize.value)));
    settings.addEventListener('submit', event => {
        event.preventDefault();
        const key = host.workKey();
        if (!key || key !== optionsWork || !profileName.value.trim()) return;
        profiles.set(key, { name: profileName.value.trim(), source: sources.value, persona: persona.value.trim() });
        size = Number(iconSize.value);
        try {
            window.localStorage.setItem(profileKey, JSON.stringify(Object.fromEntries(profiles)));
            window.localStorage.setItem(iconKey, JSON.stringify(size));
            setFeedback('当前作品的助手设定已保存。');
        } catch { setFeedback('浏览器未能保存设定，当前页面仍可用。'); }
        view('chat');
    });
    panel.addEventListener('keydown', event => {
        if (event.key === 'Escape') { event.stopPropagation(); hide(); }
    });
    applySize(size);
    refresh();
    return { refresh };
}

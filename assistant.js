import { assistantPrompts, branchAssistant, defaultAssistant, readAssistantAnswer } from './assistant-data.js';
import { latestFloor } from './core.js';
import { assistantLayout } from './assistant-layout.js';
import { usageLabel } from './api.js';

const profileKey = 'story_sidecar_assistant_profiles_v1';
const globalProfileKey = 'story_sidecar_assistant_global_v1';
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

export function createAssistant(host, { generation, writable, getAppearance, showAssistantFloating, assistantPage, openSettings }) {
    const stored = load(profileKey, {});
    const legacyProfiles = Object.entries(stored && typeof stored === 'object' ? stored : {});
    const savedGlobal = load(globalProfileKey, null);
    let legacyProfile = !savedGlobal ? legacyProfiles.find(([key]) => key === host.workKey()) ?? legacyProfiles[0] : null;
    let profile = { ...defaultAssistant, ...(savedGlobal ?? legacyProfile?.[1]), sourceText: savedGlobal?.sourceText || '' };
    const drafts = new Map();
    let size = Math.min(86, Math.max(34, Number(load(iconKey, defaultAssistant.size)) || defaultAssistant.size));
    let pending = null;
    let activeChat = '';
    let activeWork = '';
    let activeView = 'chat';
    let feedback = '';
    let optionsWork;
    let availableSources = [];
    let scrollToEnd = false;
    let opener;

    const root = node('section', 'story-sidecar story-sidecar__assistant');
    root.hidden = true;
    const topLayer = typeof root.showPopover === 'function';
    if (topLayer) root.setAttribute('popover', 'manual');
    const panel = node('div', 'story-sidecar__assistant-window');
    panel.hidden = true;
    panel.id = 'story-sidecar-assistant';
    panel.setAttribute('aria-label', '助手聊天');
    const trigger = button('', () => panel.hidden ? show() : hide(), 'story-sidecar__assistant-launch');
    trigger.hidden = true;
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
    const settingsButton = button('设置', () => openSettings(true));
    settingsButton.setAttribute('aria-haspopup', 'dialog');
    const close = button('收起', hide);
    actions.append(inventoryButton, settingsButton, close);
    header.append(heading, actions);
    const transcript = node('div', 'story-sidecar__transcript story-sidecar__assistant-transcript');
    transcript.setAttribute('aria-label', '私聊记录');
    const inventory = node('div', 'story-sidecar__assistant-pane');
    inventory.setAttribute('aria-label', '已领取道具');
    let editing = false;
    let dirty = false;
    let personaEdited = false;
    const settings = node('div', 'story-sidecar__assistant-pane story-sidecar__assistant-settings');
    const profileName = node('input');
    profileName.maxLength = 24;
    profileName.pattern = '.*\\S.*';
    const sources = node('select', 'story-sidecar__select');
    const persona = node('textarea');
    persona.rows = 6;
    persona.maxLength = 6500;
    persona.placeholder = '填写助手的性格、语气与能力。所有作品共用。';
    const globalNote = node('p', 'story-sidecar__meta', '此人设应用于全部作品。导入的世界书文字会随全局设定保存。');
    const importSource = button('导入到人设', () => {
        const entry = availableSources.find(item => item.id === sources.value);
        if (!entry) return;
        persona.value = entry.content.slice(0, persona.maxLength);
        dirty = personaEdited = true;
        settingsNote.textContent = '已复制到人设，点击完成保存。';
    });
    const iconSize = node('input');
    iconSize.type = 'range';
    iconSize.min = 34;
    iconSize.max = 86;
    const iconLabel = node('output');
    const sizing = label('悬浮图标大小', iconSize);
    sizing.append(iconLabel);
    const windowWidth = node('input');
    const windowHeight = node('input');
    for (const input of [windowWidth, windowHeight]) {
        input.type = 'range';
        input.step = '1';
    }
    windowWidth.min = '280';
    windowWidth.max = '840';
    windowHeight.min = '280';
    windowHeight.max = '840';
    const widthValue = node('output');
    const heightValue = node('output');
    const widthField = label('聊天窗宽度', windowWidth);
    const heightField = label('聊天窗高度', windowHeight);
    widthField.append(widthValue);
    heightField.append(heightValue);
    const settingsNote = node('p', 'story-sidecar__meta');
    settingsNote.setAttribute('role', 'status');
    settings.append(globalNote, label('助手名称', profileName), label('从当前作品世界书导入', sources), importSource,
        label('全局人设', persona), sizing, widthField, heightField, settingsNote);
    assistantPage.append(settings);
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
    panel.append(header, transcript, inventory, references, composer, status);
    root.append(panel, trigger);
    document.documentElement.append(root);

    const target = () => host.anchor(latestFloor(host.chat()));
    const getProfile = () => profile;
    const currentBranch = () => branchAssistant(host.assistantData(), host.chat());
    const layout = assistantLayout(root, trigger, panel);

    function saveProfile() {
        window.localStorage.setItem(globalProfileKey, JSON.stringify(profile));
    }
    async function migrateSource(work) {
        if (work !== legacyProfile?.[0] || !legacyProfile[1]?.source) return;
        const before = profile;
        const source = legacyProfile[1].source;
        try {
            const found = (await host.assistantSources()).find(entry => entry.id === source);
            if (profile !== before || host.workKey() !== work || !found) return;
            profile = { ...profile, sourceText: found.content.slice(0, 6500) };
            legacyProfile = null;
            saveProfile();
            if (editing && !dirty) void loadSettings();
        } catch { /* A missing source can still be imported from its original work. */ }
    }

    function applySize(value) {
        root.style.setProperty('--assistant-icon-size', `${value}px`);
        iconLabel.value = `${value}px`;
        layout.place();
    }

    function updateLayer() {
        root.hidden = trigger.hidden && panel.hidden;
        if (!topLayer || root.matches(':popover-open') === !root.hidden) return;
        if (root.hidden) root.hidePopover();
        else root.showPopover();
    }

    function show(from = trigger) {
        opener = from;
        panel.hidden = false;
        trigger.setAttribute('aria-expanded', 'true');
        scrollToEnd = true;
        refresh();
        layout.place();
        if (activeView === 'chat' && !input.disabled) input.focus({ preventScroll: true });
    }

    function hide() {
        panel.hidden = true;
        trigger.setAttribute('aria-expanded', 'false');
        updateLayer();
        const returnFocus = opener?.isConnected && !opener.hidden ? opener : trigger;
        if (!returnFocus.hidden) returnFocus.focus({ preventScroll: true });
    }

    function showDimensions() {
        widthValue.value = `${windowWidth.value}px`;
        heightValue.value = `${windowHeight.value}px`;
        layout.preview(Number(windowWidth.value), Number(windowHeight.value));
    }

    async function loadSettings(populate = true) {
        const key = host.workKey();
        const profile = getProfile();
        optionsWork = key;
        if (populate) {
            profileName.value = profile.name;
            persona.value = [profile.sourceText, profile.persona].filter(Boolean).join('\n\n').slice(0, persona.maxLength);
            iconSize.value = size;
            iconLabel.value = `${size}px`;
            windowWidth.value = layout.size.width;
            windowHeight.value = layout.size.height;
            showDimensions();
        }
        availableSources = [];
        sources.replaceChildren(new Option('选择一个条目', ''));
        importSource.disabled = true;
        if (!key) return;
        try {
            const list = await host.assistantSources();
            if (optionsWork !== key || host.workKey() !== key || !editing) return;
            availableSources = list;
            sources.replaceChildren(new Option('选择一个条目', ''),
                ...list.map(entry => new Option(entry.label, entry.id)));
        } catch {
            if (editing && optionsWork === key) settingsNote.textContent = '暂未读取到世界书，可直接填写人设。';
        }
    }

    function view(next) {
        activeView = next;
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
        if (pending?.id === anchor?.id && pending?.question) {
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
        const wasHidden = trigger.hidden;
        trigger.hidden = !showAssistantFloating();
        trigger.setAttribute('aria-label', `与${profile.name}私聊`);
        trigger.title = `与${profile.name}私聊`;
        name.textContent = profile.name;
        if (!wasHidden && trigger.hidden && !panel.hidden) hide();
        updateLayer();
        if (key !== activeChat || work !== activeWork) {
            activeChat = key;
            activeWork = work;
            input.value = drafts.get(key) || '';
            setFeedback('');
            references.hidden = true;
            references.open = false;
            if (editing) void loadSettings(false);
            void migrateSource(work);
            scrollToEnd = true;
        }
        if (panel.hidden) {
            if (wasHidden && !trigger.hidden) layout.place();
            return;
        }
        const appearance = getAppearance();
        for (const property of Array.from(appearance)) root.style.setProperty(property, appearance.getPropertyValue(property));
        panel.dataset.view = activeView;
        transcript.hidden = activeView !== 'chat';
        composer.hidden = activeView !== 'chat';
        inventory.hidden = activeView !== 'items';
        inventoryButton.setAttribute('aria-pressed', String(activeView === 'items'));
        input.disabled = !anchor || Boolean(pending);
        input.placeholder = anchor ? `跟${profile.name}说点什么…` : '正文生成后可以在这里私聊';
        send.disabled = !anchor || !writable(anchor) || Boolean(pending) || !input.value.trim();
        status.hidden = !feedback && (!anchor || writable(anchor) || activeView !== 'chat');
        status.textContent = feedback || '正文正在生成。';
        const branch = currentBranch();
        if (activeView === 'chat') renderChat(branch, anchor);
        if (activeView === 'items') renderInventory(branch, anchor);
        layout.place();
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
            const snapshot = await host.read(anchor, [], lookup, { assistant: true });
            const preface = await generation.getPrompt();
            if (!writable(anchor)) throw new Error('正文或存档已变化。');
            const messages = assistantPrompts({ profile, source: profile.sourceText, snapshot, branch, question, preface });
            const response = await host.generate(messages, settings.maxTokens || (settings.source ? 3000 : undefined), settings);
            const result = readAssistantAnswer(response);
            if (!writable(anchor)) throw new Error('正文或存档已变化。');
            const id = Array.from(window.crypto.getRandomValues(new Uint32Array(3)), n => n.toString(36)).join('-');
            const turn = { id, key: anchor.key, branch: anchor.branch, floor: anchor.floor, name: profile.name, question,
                reply: result.reply, item: result.item };
            await host.updateAssistant(anchor, record => ({ ...record, turns: [...(record.turns ?? []), turn] }));
            drafts.delete(anchor.id);
            if (target()?.id === anchor.id) {
                input.value = '';
                const entries = [
                    node('p', 'story-sidecar__meta', usageLabel(response.usage)),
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
                const event = { type, turnId, key: anchor.key, branch: anchor.branch, floor: anchor.floor };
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
    windowWidth.addEventListener('input', showDimensions);
    windowHeight.addEventListener('input', showDimensions);
    sources.addEventListener('change', () => { importSource.disabled = !sources.value; });
    assistantPage.addEventListener('prepare', () => {
        if (editing) return;
        editing = true;
        profileName.required = true;
        void loadSettings();
    });
    settings.addEventListener('input', event => {
        if (event.target !== sources) dirty = true;
        if (event.target === persona) personaEdited = true;
    });
    assistantPage.addEventListener('finish', () => {
        editing = dirty = personaEdited = profileName.required = false;
        settingsNote.textContent = '';
        profileName.value = '';
        applySize(size);
        layout.preview(layout.size.width, layout.size.height);
    });
    assistantPage.addEventListener('commit', event => {
        if (!editing || !dirty) return;
        if (!profileName.value.trim()) { event.preventDefault(); return; }
        profile = { ...profile, name: profileName.value.trim() };
        if (personaEdited) profile = { name: profile.name, persona: persona.value.trim(), sourceText: '' };
        legacyProfile = null;
        size = Number(iconSize.value);
        layout.resize(Number(windowWidth.value), Number(windowHeight.value));
        try {
            saveProfile();
            window.localStorage.setItem(iconKey, JSON.stringify(size));
        } catch {
            settingsNote.textContent = '浏览器未能保存设定，当前页面仍可用。';
            event.preventDefault();
        }
    });
    panel.addEventListener('keydown', event => {
        if (event.key === 'Escape') { event.stopPropagation(); hide(); }
    });
    applySize(size);
    if (legacyProfile && !legacyProfile[1]?.source) {
        try { saveProfile(); } catch { /* The copied profile remains in memory. */ }
    }
    refresh();
    return { refresh, profile: getProfile, open: show, resetPosition: layout.resetPosition };
}

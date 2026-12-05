import { STORE, PROMPT_ID, anchorAt, buildSnapshot, endingExcerpt, handoffPrompt, storyScene, storyText } from './core.js';

export function createHost(window) {
    const context = () => window.SillyTavern?.getContext?.();
    const helper = () => window.TavernHelper;
    const chat = () => context()?.chat ?? [];
    const scope = () => String(context()?.getCurrentChatId?.() ?? context()?.chatId ?? '');
    const threads = () => context()?.chatMetadata?.[STORE]?.threads ?? {};
    let removePrompt;
    let sideRequest = false;

    function anchor(floor) {
        const id = scope();
        const key = anchorAt(chat(), floor);
        return id && key ? { id, key, floor } : null;
    }

    function same(target) {
        return Boolean(target && scope() === target.id && anchorAt(chat(), target.floor) === target.key);
    }

    async function update(target, change) {
        if (!same(target)) throw new Error('存档或候选回复已切换，请回到原楼层。');
        const ctx = context();
        if (!ctx?.chatMetadata || typeof ctx.saveMetadata !== 'function') throw new Error('当前存档尚未准备好。');
        const previous = ctx.chatMetadata[STORE];
        const items = previous?.threads ?? {};
        const record = items[target.key] ?? { turns: [], handoff: '' };
        const updated = change(record);
        const next = { version: 1, threads: { ...items, [target.key]: updated } };
        ctx.chatMetadata[STORE] = next;
        try {
            await ctx.saveMetadata();
        } catch (error) {
            if (same(target) && ctx.chatMetadata[STORE] === next) {
                if (previous === undefined) delete ctx.chatMetadata[STORE];
                else ctx.chatMetadata[STORE] = previous;
            }
            throw new Error(`对话保存失败。${error?.message || ''}`);
        }
        return updated;
    }

    function getCard(ctx) {
        const ch = ctx.characters?.[ctx.characterId]
            ?? ctx.characters?.find?.(character => character.name === ctx.name2)
            ?? {};
        return {
            name: ch.data?.name || ch.name || ctx.name2 || '',
            description: ch.data?.description || ch.description || '',
            personality: ch.data?.personality || ch.personality || '',
            scenario: ch.data?.scenario || ch.scenario || '',
            world: ch.data?.extensions?.world || '',
            embedded: ch.data?.character_book ?? ch.character_book,
        };
    }

    function floorVariables(row, floor, notices = []) {
        const savedVariables = row?.variables;
        const swipe = row?.swipe_id ?? 0;
        const fallback = [
            Array.isArray(savedVariables) ? savedVariables[swipe] : savedVariables,
            row?.swipe_info?.[swipe]?.extra?.variables,
            row?.extra?.variables,
        ].find(data => data?.stat_data);
        let variables;
        try {
            const settings = { type: 'message', message_id: floor };
            variables = helper()?.getVariables?.(settings);
            if (!variables?.stat_data) variables = window.Mvu?.getMvuData?.(settings);
        } catch {
            if (!fallback?.stat_data) notices.push('这个楼层的扩展状态未读取到。');
        }
        return { stat: variables?.stat_data ?? fallback?.stat_data, delta: variables?.delta_data ?? fallback?.delta_data };
    }

    function sceneAt(floor) {
        const row = chat()[floor];
        return storyScene(row?.mes, floorVariables(row, floor).stat);
    }

    function excerptAt(floor) {
        const row = chat()[floor];
        return endingExcerpt(row?.swipes?.[row.swipe_id ?? 0] ?? row?.mes);
    }

    function recognitionScene(target) {
        if (!same(target)) throw new Error('当前楼层已变化。');
        const rows = chat();
        const row = rows[target.floor];
        const prose = storyText(row.swipes?.[row.swipe_id ?? 0] ?? row.mes).slice(-12000);
        if (!prose) throw new Error('本楼没有可用于识别的正文。');
        const lastPlayer = rows.slice(0, target.floor).findLast(item => item.is_user);
        const playerNames = [...new Set([context()?.name1, lastPlayer?.name]
            .map(name => typeof name === 'string' ? name.trim() : '').filter(Boolean))];
        return { prose, playerNames };
    }

    async function read(target, targets = [], query = '') {
        if (!same(target)) throw new Error('当前楼层已变化。');
        const ctx = context();
        const api = helper();
        const card = getCard(ctx);
        const notices = [];
        const variables = floorVariables(chat()[target.floor], target.floor, notices);
        const names = new Set();
        let primary = card.world;
        if (api?.getWorldbook) {
            try {
                const binding = api.getCharWorldbookNames?.('current');
                primary = binding?.primary || primary;
                for (const name of [api.getChatWorldbookName?.('current'), primary, ...(binding?.additional ?? []),
                    ...(api.getGlobalWorldbookNames?.() ?? [])]) {
                    if (typeof name === 'string' && name) names.add(name);
                }
            } catch {
                notices.push('部分世界书绑定未读取到。');
                if (primary) names.add(primary);
            }
        } else {
            notices.push('酒馆助手未就绪，当前可读卡内嵌世界书。');
        }
        const named = [...names];
        const books = await Promise.allSettled(named.map(async name => [name, await api.getWorldbook(name)]));
        const entries = [];
        for (const [i, result] of books.entries()) {
            if (result.status === 'fulfilled') {
                const [source, rows] = result.value;
                if (Array.isArray(rows)) entries.push(...rows.map(row => ({ ...row, source })));
            } else notices.push(`世界书读取失败 · ${named[i]}`);
        }
        const primaryLoaded = books.some(result => result.status === 'fulfilled' && result.value[0] === primary);
        const embedded = card.embedded?.entries;
        if (Array.isArray(embedded) && !primaryLoaded) entries.push(...embedded.map(row => ({ ...row, source: '卡内世界书' })));
        if (!same(target)) throw new Error('读取期间切换了楼层。');
        let persona = ctx.powerUserSettings?.persona_description || '';
        if (!persona && ctx.substituteParams) {
            const expanded = ctx.substituteParams('{{persona}}');
            if (typeof expanded === 'string' && expanded !== '{{persona}}') persona = expanded;
        }
        const cached = threads()[target.key]?.aiPeople;
        const aiPeople = Array.isArray(cached) ? cached.filter(name => typeof name === 'string' && name.trim()) : [];
        return buildSnapshot({
            card, persona, chat: chat(), floor: target.floor, entries, targets, query, notices, userName: ctx.name1,
            aiPeople, ...variables,
        });
    }

    async function generate(messages, maxTokens = 1050, customApi = {}) {
        const api = helper();
        if (typeof api?.generateRaw !== 'function') throw new Error('请启用酒馆助手，并在酒馆里连接聊天补全 API。');
        if (sideRequest) throw new Error('已有一条楼内对话在生成。');
        const id = `story-sidecar-${Date.now().toString(36)}`;
        sideRequest = true;
        let timer;
        try {
            const timeout = new Promise((_resolve, reject) => {
                timer = window.setTimeout(() => {
                    reject(new Error('楼内回复超时，请重试。'));
                    void Promise.resolve().then(() => api.stopGenerationById?.(id)).catch(() => {});
                }, 90000);
            });
            return await Promise.race([timeout, api.generateRaw({
                generation_id: id,
                should_silence: true,
                should_stream: false,
                max_chat_history: 0,
                custom_api: { ...customApi, max_tokens: maxTokens },
                ordered_prompts: messages,
            })]);
        } finally {
            window.clearTimeout(timer);
            sideRequest = false;
        }
    }

    function clearHandoff() {
        removePrompt?.();
        removePrompt = undefined;
    }

    function onGeneration(type, _options, dryRun) {
        if (dryRun || sideRequest) return;
        clearHandoff();
        if (type && !['normal', 'regenerate', 'swipe', 'continue', 'group_chat'].includes(type)) return;
        const content = handoffPrompt(chat(), threads(), type || 'normal');
        const api = helper();
        if (!content || typeof api?.injectPrompts !== 'function') return;
        const id = scope();
        removePrompt = api.injectPrompts([{
            id: PROMPT_ID, position: 'in_chat', depth: 0, role: 'system', content,
            should_scan: false, filter: () => id === scope() && !sideRequest,
        }])?.uninject;
    }

    return { context, chat, anchor, same, threads, update, sceneAt, excerptAt, recognitionScene, read, generate, onGeneration, clearHandoff,
        isSideRequest: () => sideRequest };
}

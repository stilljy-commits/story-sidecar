import { STORE, PROMPT_ID, anchorAt, buildSnapshot, endingExcerpt, handoffPrompt, latestFloor, storyScene, storyText } from './core.js';
import { chronicleMemory } from './memory.js';
import { apiIssue, completionResult, directModels, generateDirect } from './api.js';
import { assistantEntries, assistantHandoff } from './assistant-data.js';

export function createHost(window) {
    const context = () => window.SillyTavern?.getContext?.();
    const helper = () => window.TavernHelper;
    const chat = () => context()?.chat ?? [];
    const scope = () => String(context()?.getCurrentChatId?.() ?? context()?.chatId ?? '');
    const threads = () => context()?.chatMetadata?.[STORE]?.threads ?? {};
    const assistantData = () => context()?.chatMetadata?.[STORE]?.assistant ?? { turns: [], events: [] };
    const memoryScopes = new WeakMap();
    let removePrompt;
    let sideRequest = false;
    let saveQueue = Promise.resolve();

    function anchor(floor) {
        const id = scope();
        const key = anchorAt(chat(), floor);
        return id && key ? { id, key, floor } : null;
    }

    function same(target) {
        return Boolean(target && scope() === target.id && anchorAt(chat(), target.floor) === target.key);
    }

    function storeChange(target, change) {
        const task = saveQueue.then(async () => {
            if (!same(target)) throw new Error('存档或候选回复已切换，请回到原楼层。');
            const ctx = context();
            const metadata = ctx?.chatMetadata;
            if (!metadata || typeof ctx.saveMetadata !== 'function') throw new Error('当前存档尚未准备好。');
            const previous = metadata[STORE];
            const { next, result } = change(previous ?? { version: 1, threads: {} });
            metadata[STORE] = next;
            try {
                await ctx.saveMetadata();
            } catch (error) {
                if (metadata[STORE] === next) {
                    if (previous === undefined) delete metadata[STORE];
                    else metadata[STORE] = previous;
                }
                throw new Error(`对话保存失败。${error?.message || ''}`);
            }
            return result;
        });
        saveQueue = task.catch(() => {});
        return task;
    }

    function update(target, change) {
        return storeChange(target, store => {
            const items = store.threads ?? {};
            const result = change(items[target.key] ?? { turns: [], handoff: '' });
            return { next: { ...store, threads: { ...items, [target.key]: result } }, result };
        });
    }

    function updateAssistant(target, change) {
        return storeChange(target, store => {
            if (target.floor !== latestFloor(chat())) throw new Error('请在当前正文的最新楼层确认。');
            const result = change(store.assistant ?? { turns: [], events: [] });
            return { next: { ...store, assistant: result }, result };
        });
    }

    function getCard(ctx) {
        const ch = ctx.characters?.[ctx.characterId]
            ?? ctx.characters?.find?.(character => character.name === ctx.name2)
            ?? {};
        return {
            avatar: ch.avatar || '',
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

    function addDatabaseMemory(snapshot, target, entries, targets, query, rows, ctx) {
        const database = window.AutoCardUpdaterAPI;
        if (typeof database?.exportTableAsJson !== 'function') return;
        if (target.floor !== latestFloor(rows)) {
            snapshot.notices.push('正在回看旧楼，数据库的当前资料仅用于最新楼。');
            return;
        }
        try {
            if (typeof database.getTableHistoryContext === 'function') {
                const source = database.getTableHistoryContext();
                const id = value => String(value ?? '').replace(/\.jsonl$/i, '');
                if (!source || id(source.chatId) !== id(target.id)
                    || (source.characterId != null && ctx.characterId != null && String(source.characterId) !== String(ctx.characterId))) {
                    snapshot.notices.push('数据库尚未就绪，当前使用本楼已有资料。');
                    return;
                }
            }
            const tables = database.exportTableAsJson();
            if (!tables || typeof tables !== 'object') return;
            const memoryScope = JSON.stringify([ctx.characterId ?? null, target.id]);
            if (memoryScopes.has(tables) && memoryScopes.get(tables) !== memoryScope) {
                snapshot.notices.push('数据库尚未切换到当前存档，当前使用本楼已有资料。');
                return;
            }
            const memory = chronicleMemory({
                tables, chat: rows, floor: target.floor, entries,
                targets: targets.length ? targets : snapshot.people.map(person => person.name),
                query, scene: [snapshot.scene.place, ...excerptAt(target.floor)].filter(Boolean).join('\n'),
            });
            if (memory.length) {
                memoryScopes.set(tables, memoryScope);
                snapshot.sections.push(...memory);
            }
        } catch {
            snapshot.notices.push('数据库资料暂未读取到，当前使用本楼已有资料。');
        }
    }

    function workKey() {
        const ctx = context();
        if (!ctx || !scope()) return '';
        const card = getCard(ctx);
        return ctx.groupId != null ? `group:${ctx.groupId}`
            : `card:${card.avatar || card.name || ctx.characterId || scope()}`;
    }

    async function readWorldbooks(ctx, card, notices) {
        const api = helper();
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
        return entries;
    }

    async function assistantSources() {
        const ctx = context();
        if (!ctx) return [];
        return assistantEntries(await readWorldbooks(ctx, getCard(ctx), []));
    }

    async function read(target, targets = [], query = '', options = {}) {
        if (!same(target)) throw new Error('当前楼层已变化。');
        const ctx = context();
        const card = getCard(ctx);
        const notices = [];
        const variables = floorVariables(chat()[target.floor], target.floor, notices);
        const entries = await readWorldbooks(ctx, card, notices);
        if (!same(target)) throw new Error('读取期间切换了楼层。');
        const source = options.source ? assistantEntries(entries).find(item => item.id === options.source) : null;
        if (options.source && !source) notices.push('已绑定的助手人设条目未读取到，当前使用面板中的人设。');
        let persona = ctx.powerUserSettings?.persona_description || '';
        if (!persona && ctx.substituteParams) {
            const expanded = ctx.substituteParams('{{persona}}');
            if (typeof expanded === 'string' && expanded !== '{{persona}}') persona = expanded;
        }
        const cached = threads()[target.key]?.aiPeople;
        const aiPeople = Array.isArray(cached) ? cached.filter(name => typeof name === 'string' && name.trim()) : [];
        const rows = chat();
        const snapshot = buildSnapshot({
            card, persona, chat: rows, floor: target.floor, entries: source ? entries.filter(entry => entry !== source.entry) : entries,
            targets, query, notices, userName: ctx.name1, aiPeople, assistant: options.assistant, ...variables,
        });
        if (options.assistant) {
            const side = handoffPrompt(rows, threads(), 'normal');
            if (side) snapshot.sections.push({ title: '近期楼内现场对话', value: side.slice(0, 2700) });
        }
        addDatabaseMemory(snapshot, target, entries, targets, query, rows, ctx);
        if (source) {
            snapshot.assistantPersona = String(source.content).slice(0, 10000)
                .replace(/\{\{user\}\}/gi, String(ctx.name1 || '玩家')).replace(/\{\{char\}\}/gi, String(options.name || '助手'));
        }
        return snapshot;
    }

    async function generate(messages, maxTokens, config = {}) {
        const api = helper();
        const direct = ['gemini', 'direct'].includes(config.source);
        if (!direct && typeof api?.generateRaw !== 'function') throw new Error('请启用酒馆助手，并在酒馆里连接聊天补全 API。');
        if (sideRequest) throw new Error('已有一条楼内对话在生成。');
        const id = `story-sidecar-${Date.now().toString(36)}`;
        sideRequest = true;
        const controller = new AbortController();
        let timer;
        try {
            const timeout = new Promise((_resolve, reject) => {
                timer = window.setTimeout(() => {
                    reject(apiIssue('connection', '楼内回复超时。'));
                    controller.abort();
                    if (!direct) void Promise.resolve().then(() => api.stopGenerationById?.(id)).catch(() => {});
                }, 90000);
            });
            const customApi = {
                ...(config.source === 'openai' ? { source: 'openai', apiurl: config.apiurl, model: config.model, key: config.key } : {}),
                ...(maxTokens ? { max_tokens: maxTokens } : {}),
            };
            const reply = direct ? generateDirect(window, config, messages, maxTokens, controller.signal) : Promise.resolve(api.generateRaw({
                generation_id: id,
                should_silence: true,
                should_stream: false,
                max_chat_history: 0,
                ...(Object.keys(customApi).length ? { custom_api: customApi } : {}),
                should_return_reasoning: true,
                ordered_prompts: messages,
            })).then(completionResult);
            return await Promise.race([timeout, reply]);
        } catch (error) {
            const redact = value => config.key ? String(value ?? '').split(config.key).join('［密钥］') : String(value ?? '');
            if (error?.code && ['blocked', 'refusal', 'format', 'connection'].includes(error.code)) {
                throw apiIssue(error.code, redact(error.message), redact(error.output), redact(error.reason));
            }
            const message = redact(error?.message || error);
            if (/content[_ -]?(?:filter|policy)|安全(?:策略|拦截)|moderation/i.test(message)) {
                throw apiIssue('blocked', '接口报告内容拦截。', '', message.slice(0, 140));
            }
            if (direct && error instanceof TypeError) throw apiIssue('connection', '浏览器无法直连接口，请检查网络和该服务的跨域支持。');
            throw apiIssue('connection', message || '酒馆未返回可用的接口响应。');
        } finally {
            window.clearTimeout(timer);
            sideRequest = false;
        }
    }

    async function listModels(config) {
        const api = helper();
        if (['gemini', 'direct'].includes(config.source)) return directModels(window, config, AbortSignal.timeout(20000));
        if (typeof api?.getModelList !== 'function') throw new Error('当前酒馆助手未提供模型列表接口。');
        let timer;
        try {
            const timeout = new Promise((_, reject) => {
                timer = window.setTimeout(() => reject(new Error('模型列表请求超时。')), 20000);
            });
            return await Promise.race([Promise.resolve(api.getModelList({ apiurl: config.apiurl, key: config.key })), timeout]);
        } finally {
            window.clearTimeout(timer);
        }
    }

    async function testApi(config) {
        const result = await generate([{ role: 'user', content: '这是一次连接测试。请只回复 SIDECAR_OK。' }], 256, config);
        const text = result.text;
        if (!text.trim()) throw new Error(result.truncated ? '测试达到输出上限，未返回正文。' : '接口没有返回任何测试文本。');
        return /\bSIDECAR_OK\b/.test(text);
    }

    function clearHandoff() {
        removePrompt?.();
        removePrompt = undefined;
    }

    function onGeneration(type, _options, dryRun) {
        if (dryRun || sideRequest) return;
        clearHandoff();
        if (type && !['normal', 'regenerate', 'swipe', 'continue', 'group_chat'].includes(type)) return;
        const rows = chat();
        const content = [handoffPrompt(rows, threads(), type || 'normal'), assistantHandoff(rows, assistantData(), type)].filter(Boolean).join('\n\n');
        const api = helper();
        if (!content || typeof api?.injectPrompts !== 'function') return;
        const id = scope();
        removePrompt = api.injectPrompts([{
            id: PROMPT_ID, position: 'in_chat', depth: 0, role: 'system', content,
            should_scan: false, filter: () => id === scope() && !sideRequest,
        }])?.uninject;
    }

    return { context, chat, anchor, same, threads, update, workKey, assistantData, updateAssistant, assistantSources,
        sceneAt, excerptAt, recognitionScene, read, generate, listModels, testApi, onGeneration, clearHandoff,
        isSideRequest: () => sideRequest };
}

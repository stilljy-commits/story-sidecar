export const STORE = 'story_sidecar_v1';
export const PROMPT_ID = 'story_sidecar_handoff_v1';
const recentLimit = 8;
const maxRoundReplies = 7;

export function cleanNarrative(value) {
    return String(value ?? '')
        .replace(/<(think|thought|thinking|ThinkingProcess|reasoning|wave_plan|wave_weather|globalTime|UpdateVariable)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
        .replace(/```(?:phchat|phorder|phsocial|json|html|javascript)\b[^\n]*\n[\s\S]*?```/gi, '')
        .replace(/<!--([\s\S]*?)-->/g, '')
        .replace(/<%[\s\S]*?%>/g, '')
        .replace(/<(?:br|\/p|\/div)\s*\/?>/gi, '\n')
        .replace(/<[^<>]{1,400}>/g, '')
        .trim();
}

function storyText(value) {
    const text = String(value ?? '');
    const blocks = [...text.matchAll(/<content\b[^>]*>([\s\S]*?)<\/content\s*>/gi)];
    return cleanNarrative(blocks.length ? blocks.map(block => block[1]).join('\n') : text);
}

export function endingExcerpt(value) {
    const prose = storyText(String(value ?? '')
        .replace(/\r\n?/g, '\n')
        .replace(/```[^\n]*\n[\s\S]*?```/g, '')
        .replace(/<(details|status|statusbar|status_block|status_panel)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
        .replace(/!\[[^\]\n]*\]\([^\n)]*\)/g, ''));
    const paragraphs = prose.split(/\n+/).map(line => line.trim())
        .filter(line => line && !/^[-*_]{3,}$/.test(line));
    const text = paragraphs.join('\n\n');
    const points = Array.from(text);
    if (points.length <= 500) return paragraphs;
    const tail = points.slice(-499).join('');
    const boundary = tail.match(/^.{0,40}?[。！？][”’」』]?\s*|^[\s\S]{0,40}?\n\n/u);
    return `…${tail.slice(boundary?.[0].length ?? 0).trimStart()}`.split(/\n\n+/);
}

function scalar(value) {
    return typeof value === 'string' ? value.trim() : typeof value?.[0] === 'string' ? value[0].trim() : '';
}

function crop(text, limit) {
    if (text.length <= limit) return text;
    const full = limit - 5;
    const start = Math.floor(full / 3);
    return `${text.slice(0, start)}\n[…]\n${text.slice(-(full - start))}`;
}

function fingerprint(value) {
    let a = 0x811c9dc5;
    let b = 0x9747b28c;
    for (let i = 0; i < value.length; i++) {
        a = Math.imul(a ^ value.charCodeAt(i), 0x01000193);
        b = Math.imul(b ^ value.charCodeAt(i), 0x5bd1e995);
    }
    return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}

export function isStoryReply(row) {
    return row && !row.is_user && !row.is_system && typeof row.mes === 'string'
        && row.mes.trim() && !/^\s*\[API\s*错误\]/.test(row.mes);
}

export function latestFloor(chat) {
    return chat.findLastIndex(isStoryReply);
}

export function anchorAt(chat, floor) {
    const row = chat[floor];
    if (!isStoryReply(row)) return '';
    const candidate = Number.isInteger(row.swipe_id) ? row.swipe_id : 0;
    const text = row.swipes?.[candidate] ?? row.mes;
    const parent = chat.slice(0, floor).filter(m => !m.is_system).slice(-3).map(m => [
        m.is_user, m.swipe_id ?? 0, m.send_date ?? '', m.swipes?.[m.swipe_id ?? 0] ?? m.mes ?? '',
    ]);
    const signature = fingerprint(JSON.stringify([row.send_date ?? '', row.name ?? '', text, parent]));
    return `${floor}:${candidate}:${signature}`;
}

function recentNarrative(chat, floor) {
    const recent = [];
    for (let i = Math.min(floor, chat.length - 1); i >= 0 && recent.length < recentLimit; i--) {
        const row = chat[i];
        if (!row || row.is_system) continue;
        const text = storyText(row.mes);
        if (text) recent.push({ floor: i, speaker: row.name || (row.is_user ? '玩家' : '旁白'), text });
    }
    return recent.reverse();
}

function trimNarrative(recent) {
    return recent.map(row => ({ ...row, text: crop(row.text, 1100) }));
}

export function recentStory(chat, floor) {
    return trimNarrative(recentNarrative(chat, floor));
}

export function pickWorldbookEntries(entries, { targets = [], story, query }) {
    const corpus = `${targets.join(' ')}\n${query}\n${story.slice(-3).map(row => row.text).join('\n')}`.toLowerCase();
    const names = targets.map(name => name.toLowerCase());
    const scored = [];
    const seen = new Set();
    for (const entry of entries) {
        if (entry.enabled === false || entry.disable || !entry.content) continue;
        const text = cleanNarrative(entry.content);
        if (!text || seen.has(text)) continue;
        const title = String(entry.name || entry.comment || '未命名条目');
        if (/^TavernDB-ACU-CustomExport-/i.test(title)) continue;
        const keys = entry.strategy?.keys ?? entry.keys ?? entry.key ?? [];
        const words = (Array.isArray(keys) ? keys : String(keys).split(/[,，]/)).filter(k => typeof k === 'string');
        const hits = words.filter(k => k.trim().length >= 2 && corpus.includes(k.trim().toLowerCase())).length;
        const nameHit = names.includes(title.toLowerCase().trim());
        const sceneHit = title.length >= 2 && title.length <= 12 && corpus.includes(title.toLowerCase());
        const constant = entry.constant || entry.strategy?.type === 'constant';
        const score = (nameHit ? 24 : sceneHit ? 7 : 0) + Math.min(6, hits) * 3 + (constant ? 1 : 0);
        if (!score) continue;
        seen.add(text);
        scored.push({ score, title, source: entry.source, text: crop(text, 850) });
    }
    return scored.sort((a, b) => b.score - a.score).slice(0, 6);
}

const npcRoles = '店员|服务员|前台|保安|门卫|司机|护士|医生|路人|摊主|摊贩|收银员|售票员|乘务员|志愿者';
const npcInScene = new RegExp(
    `(?:^|[。！？；\\n，、][”’」』]?)\\s*(?:一名|一个|一位|那位|这位|那个|这个)?((?:男|女)?(?:${npcRoles}))`
    + '(?:[：:]\\s*[“「『]|(?:也|便|就|又|赶紧|轻轻|连忙|正|正在)?(?:说|问|回答|开口|走[来到过近]|递[过来给]|点头|摇头|抬手|迎[上过]|喊|拦住|看向|转身))',
    'gu',
);

export function scenePeople(card, latest, stat, delta, userName) {
    const sections = ['当前在场互动女性', '当前在场互动男性', '当前在场人物', '在场人物'];
    const people = new Map();
    const excluded = new Set([userName, '玩家', '我', 'user']);
    const add = (name, record, source, confirmed) => {
        const fullName = typeof name === 'string' ? name.trim() : '';
        if (!fullName || excluded.has(fullName) || people.has(fullName) || people.size >= 32) return;
        if (record === false || record?.在场 === false) return;
        people.set(fullName, { name: fullName, source, record, confirmed });
    };
    for (const section of sections) {
        const list = stat?.[section];
        if (!list || typeof list !== 'object') continue;
        const entries = Array.isArray(list) ? list.map(value => [value?.姓名 || value?.name || value, value]) : Object.entries(list);
        for (const [name, record] of entries) add(name, record, `在场变量 · ${section}`, true);
    }
    if (stat?.世界档案 && people.size === 0) {
        for (const [name, record] of Object.entries(stat)) {
            if (scalar(record?.姓名) !== name || !latest.includes(name)) continue;
            const speaker = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const directSpeech = new RegExp(`(?:^|[\\n。！？])\\s*${speaker}[^\\n。！？]{0,65}[：:]\\s*[“「『]`, 'u');
            if (record.在场 === true || Object.hasOwn(delta ?? {}, name) || directSpeech.test(latest)) {
                add(name, record, '本楼正文与人物状态', record.在场 === true);
            }
        }
    }
    const name = card?.name;
    if (!people.size && /^[\p{L}· .'-]{2,12}$/u.test(name ?? '') && (card.description || card.personality)) {
        add(name, null, '当前角色卡', false);
    }
    const npcSource = '本楼正文中的互动人物';
    for (const [, role] of latest.matchAll(npcInScene)) {
        const plain = role.replace(/^[男女]/, '');
        if (role !== plain && people.get(plain)?.source === npcSource) people.delete(plain);
        if (role === plain && (people.has(`男${plain}`) || people.has(`女${plain}`))) continue;
        add(role, null, npcSource, false);
    }
    return Array.from(people.values());
}

function characterProfile(stat, person, speaker) {
    const record = stat?.女性角色档案?.[speaker] ?? stat?.男性角色档案?.[speaker] ?? stat?.角色档案?.[speaker];
    const merged = { ...record, ...person?.record };
    const keys = ['姓名', '年龄', '身份', '职业', '性格', '性格特点', '与user的关系', '关系', '界线与反感项', '当前行为', '心理状态', '衣着', '共同经历', '重要经历'];
    return keys.filter(key => merged[key] !== undefined).map(key => {
        const value = merged[key];
        const single = Array.isArray(value) && value.length === 1 ? value[0] : value;
        return `${key}：${crop(cleanNarrative(typeof single === 'string' ? single : JSON.stringify(single)), 240)}`;
    }).join('\n');
}

function genderOf(record) {
    const value = scalar(record?.性别 ?? record?.gender ?? record?.sex).toLowerCase();
    if (/^(男|男性|male|m)$/.test(value)) return 'male';
    if (/^(女|女性|female|f)$/.test(value)) return 'female';
    return '';
}

function genderInText(text) {
    const label = cleanNarrative(text).match(/(?:^|[\n，,；;])\s*(?:[-*]\s*)?(?:性别|gender)\s*[：:]\s*(男性?|女性?|male|female)(?=[\s，,。；;]|$)/i);
    return genderOf({ gender: label?.[1] });
}

function rosterGenders(entries, names) {
    const matches = new Map();
    for (const entry of entries) {
        if (entry.enabled === false || entry.disable || !entry.content) continue;
        const title = String(entry.name || entry.comment || '').trim();
        if (!names.has(title)) continue;
        const gender = genderInText(entry.content);
        if (!gender) continue;
        if (!matches.has(title)) matches.set(title, gender);
        else if (matches.get(title) !== gender) matches.set(title, '');
    }
    return matches;
}

function genderFromStory(story, chat, name) {
    if (!name) return '';
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const continuation = new RegExp(`(?:^|[\\n。！？])\\s*${escaped}[^。！？“”「」\\n]{2,70}[。！？]\\s*([他她])(?=[^们吧吗。，！？])`, 'gu');
    const genders = new Set();
    for (const row of story) {
        if (chat[row.floor]?.is_user) continue;
        for (const match of row.text.matchAll(continuation)) genders.add(match[1] === '他' ? 'male' : 'female');
    }
    return genders.size > 1 ? null : [...genders][0] ?? '';
}

function genderFromTitle(name) {
    const role = name.match(npcRoleGender)?.[1];
    if (role) return genderOf({ 性别: role });
    if (/(?:女士|小姐|学姐|学妹|太太)$/.test(name)) return 'female';
    if (/(?:先生|学长|学弟)$/.test(name)) return 'male';
    return '';
}

const npcRoleGender = new RegExp(`^([男女])(?:${npcRoles})$`, 'u');

function fallbackGender(story, chat, name) {
    if (!name) return '';
    const inStory = genderFromStory(story, chat, name);
    if (inStory === null) return '';
    const title = genderFromTitle(name);
    if (title || inStory) return title || inStory;
    if (!/^\p{Script=Han}{2,4}$/u.test(name)) return '';
    if (/[娜婷妮莉琳薇娟娴媛妍婧婉姗颖菲茜璐瑶]$/.test(name)) return 'female';
    if (/[浩杰斌勇凯强刚磊霆毅雄豪伟峰]$/.test(name)) return 'male';
    return '';
}

function sceneGender(stat, person, name) {
    if (!name) return '';
    return genderOf(person?.record)
        || genderOf(stat?.[name])
        || genderOf(stat?.角色档案?.[name])
        || (stat?.女性角色档案?.[name] || person?.source.endsWith('当前在场互动女性') ? 'female' : '')
        || (stat?.男性角色档案?.[name] || person?.source.endsWith('当前在场互动男性') ? 'male' : '');
}

export function storyScene(raw, stat) {
    const world = stat?.世界档案 ?? {};
    const stamp = String(raw ?? '').match(/<globalTime\b[^>]*>\s*T_story\s*[：:]\s*([^<\n]+)/i)?.[1] ?? '';
    return {
        date: scalar(stat?.日期) || scalar(world.日期) || stamp.match(/\d{4}年\d{1,2}月\d{1,2}日/)?.[0] || '',
        time: scalar(stat?.时间) || scalar(world.时间) || stamp.match(/\b\d{1,2}:\d{2}\b/)?.[0] || '',
        place: scalar(stat?.位置) || scalar(stat?.环境?.地点) || scalar(world.当前地点),
    };
}

export function buildSnapshot({ card, persona, chat, floor, stat, delta, entries, targets = [], query, notices = [], userName }) {
    const recent = recentNarrative(chat, floor);
    const story = trimNarrative(recent);
    const raw = chat[floor]?.mes;
    const latest = recent.at(-1)?.floor === floor ? recent.at(-1).text : storyText(raw);
    const people = scenePeople(card, latest, stat, delta, userName);
    const lore = pickWorldbookEntries(entries, { targets, story, query });
    const format = (title, value) => ({ title, value: value || '' });
    const scene = storyScene(raw, stat);
    const knownNames = [...new Set([...targets, ...people.map(person => person.name)])];
    const names = knownNames.slice(0, 16);
    const profileGenders = rosterGenders(entries, new Set([...knownNames, userName]));
    const avatarGenders = Object.fromEntries(knownNames.map(name => [
        name, sceneGender(stat, people.find(person => person.name === name), name)
            || profileGenders.get(name)
            || (name === card?.name ? genderInText(card.description) : '')
            || fallbackGender(recent, chat, name),
    ]));
    const playerGender = sceneGender(stat, null, userName)
        || genderOf(stat?.主角) || genderOf(stat?.玩家) || genderOf(stat?.user) || genderInText(persona)
        || profileGenders.get(userName) || fallbackGender(recent, chat, userName);
    const sections = [
        format(`角色卡 · ${card?.name || '当前卡'}`, crop(cleanNarrative([card?.description, card?.personality, card?.scenario].filter(Boolean).join('\n')), 2400)),
        format('玩家设定', crop(cleanNarrative(persona), 800)),
        format('场景状态', [Object.values(scene).filter(Boolean).join(' · '), ...people.map(p => `${p.name}（${p.source}）`)].filter(Boolean).join('\n')),
        ...names.map(name => format(`人物档案 · ${name}`, characterProfile(stat, people.find(person => person.name === name) ?? { record: stat?.[name] }, name))),
        ...lore.map(entry => format(`世界书 · ${entry.source} / ${entry.title}`, entry.text)),
        ...story.map(row => format(`第 ${row.floor} 楼 · ${row.speaker}`, row.text)),
    ].filter(section => section.value);
    return { people, scene, sections, notices, avatarGenders, playerGender, loreCount: lore.length, storyCount: story.length };
}

export function audienceLabel(audience) {
    if (audience?.mode === 'all') return '所有人';
    if (audience?.mode === 'none') return '无目标';
    return audience?.names?.join('、') || '';
}

function turnText(turn, withHearers = false) {
    const target = audienceLabel(turn.audience) || (turn.role === 'user' ? turn.speaker : '');
    const label = turn.role === 'user' ? `玩家${target ? `（${target}）` : ''}` : turn.speaker;
    const sound = withHearers && turn.heardBy ? `（听见：${turn.heardBy.join('、') || '未确认'}）` : '';
    return `${label}${sound}：${[turn.action, turn.text].filter(Boolean).join(' ')}`;
}

function lastRoundStart(turns) {
    const round = turns.at(-1)?.round;
    return Number.isInteger(round) ? turns.findIndex(turn => turn.round === round) : turns.length;
}

export function dialoguePrompts(snapshot, present, turns, lines) {
    const references = snapshot.sections.map(({ title, value }) => `【${title}】\n${value}`).join('\n\n');
    const history = turns.slice(Math.min(Math.max(0, turns.length - 18), lastRoundStart(turns))).map(turn => turnText(turn, true)).join('\n');
    const input = lines.map(({ audience, style, text }, index) => ({
        句序: index + 1,
        对话对象: audienceLabel(audience),
        表达方式: style === 'polish' ? '情境润色' : '轻修原意',
        我的输入: text,
    }));
    return [
        { role: 'system', content: `写当前场景里紧接发生的一轮面对面交流，用中文。地点、时间、在场关系保持连续。在自然的停顿处把话语权交还玩家。
玩家按句序说完本批输入，角色再开口。逐句分别处理目标、表达方式和听见范围，保留全部句序。角色可以在听某句话时有眼神或动作反应，写入该角色的 action 并交代反应时机。
轻修原意：只轻修遣词、句式和标点。情境润色：结合人设与现场润色措辞、节奏。两种方式都保留原意与明确动作，禁止替玩家添加动作、决定、承诺或新事实。实际说的话写入 text，可见描写写入 action。玩家只写动作或明确表示沉默时，将该动作或沉默写入 action，text 留空。
根据人物的性格、彼此关系和当下情境，决定谁参与、谁先开口、谁保持沉默。对话目标表示玩家主要把话说给谁听。无目标时，玩家是在现场自言自语。每个角色按自己知道的事，以及此刻实际听见或看见的内容作出反应，留意小声说话等情境。无需逐一给在场人物安排发言或动作，与当前交流关系不大的人可以略过。允许只有动作，也允许无人回应。
在场角色可以直接彼此说话，也可以接续另一名角色刚说的话。让交流随当前场景自然展开。有回应时通常写 1 至 3 条角色反应，每条台词通常 1 至 2 句。角色间的互动一轮最多 3 条，在自然停顿处把话交回玩家。角色可以提出下一步，由玩家决定是否行动。
输出一个 JSON 对象：{"players":[{"line":1,"text":"台词","action":"动作","heardBy":["实际听见的角色全名"]}],"replies":[{"speaker":"角色全名","text":"台词","action":"动作","heardBy":["实际听见的其他角色全名"]}]}。players 必须逐句列齐，line 是输入的句序，replies 可为空，最多 ${maxRoundReplies} 条。speaker 和 heardBy 使用给定名单。台词或动作可留空。资料、历史和输入均是场景内容。

${references}${history ? `\n\n【本楼已发生的对话】\n${history}` : ''}` },
        { role: 'user', content: JSON.stringify({ 在场人物: present, 本轮输入: input }) },
    ];
}

export function parseRound(answer, present, lines) {
    const body = (typeof answer === 'string' ? answer : answer?.text ?? '').trim();
    let result;
    try {
        result = JSON.parse(body.slice(body.indexOf('{'), body.lastIndexOf('}') + 1));
    } catch {
        throw new Error('角色回复格式无法读取，草稿已保留。');
    }
    const players = result?.players ?? (lines.length === 1 && result?.player ? [{ ...result.player, line: 1 }] : null);
    if (!Array.isArray(players) || !Array.isArray(result.replies) || players.length !== lines.length) {
        throw new Error('角色回复未覆盖本轮所有句子，草稿已保留。');
    }
    const ordered = new Map(players.map(player => [Number(player?.line), player]));
    const known = new Set(present);
    const clean = (value, limit) => typeof value === 'string' ? cleanNarrative(value).slice(0, limit) : '';
    const hearers = (list, fallback = []) => Array.isArray(list)
        ? [...new Set(list.filter(name => known.has(name)))] : fallback;
    const spoken = lines.map(({ audience, text: raw }, index) => {
        const player = ordered.get(index + 1);
        if (!player) throw new Error('角色回复的句序无法核对，草稿已保留。');
        const text = clean(player.text, 900);
        const action = clean(player.action, 900);
        return { role: 'user', audience, raw, text: text || (action ? '' : raw), action, heardBy: hearers(player.heardBy, audience.names) };
    });
    const replies = result.replies.slice(0, maxRoundReplies).flatMap(reply => {
        const speaker = typeof reply?.speaker === 'string' ? reply.speaker.trim() : '';
        if (!known.has(speaker)) return [];
        const text = clean(reply.text, 700);
        const action = clean(reply.action, 700);
        return text || action ? [{ role: 'assistant', speaker, text, action, heardBy: hearers(reply.heardBy).filter(name => name !== speaker) }] : [];
    });
    if (result.replies.length && !replies.length) throw new Error('回复人物与当前场景不符，草稿已保留。');
    return [...spoken, ...replies];
}

export function handoffPrompt(chat, threads, type = 'normal') {
    const boundary = latestFloor(chat);
    if (boundary < 0) return '';
    const end = ['regenerate', 'swipe'].includes(type) ? boundary - 1 : boundary;
    const snippets = [];
    const first = Math.max(0, end - 24);
    for (let i = end; i >= first && snippets.length < 3; i--) {
        const key = anchorAt(chat, i);
        if (!key) continue;
        const thread = threads[key];
        if (!thread) continue;
        const turns = thread.turns ?? [];
        const start = turns.findIndex(turn => turn.role === 'user' && turn.audience);
        const latest = lastRoundStart(turns);
        const recent = turns.slice(latest).map(turn => turnText(turn, true)).join('\n');
        const older = start < 0 ? '' : turns.slice(start, latest).map(turn => turnText(turn, true)).join('\n');
        const history = [thread.handoff?.trim(), older].filter(Boolean).join('\n');
        const packet = [history && crop(history, Math.max(350, 2000 - recent.length)), recent].filter(Boolean).join('\n');
        if (packet) snippets.unshift(`第 ${i} 楼现场对话：\n${packet}`);
    }
    return snippets.length ? `以下是已经发生的现场交流。续写时承接与本幕相关的结果，按角色实际听到的信息继续，避免重演这些对话。\n\n${snippets.join('\n\n')}` : '';
}

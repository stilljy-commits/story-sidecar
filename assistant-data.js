import { anchorAt, branchKeys, latestFloor, promptReferences, storyText } from './core.js';

export const defaultAssistant = {
    name: '夭夭', source: '', size: 48,
    persona: '夭夭是只与玩家私下交谈的故事助手。她热情、话多、护短，爱假装冷艳，开口又会露出小小的狡黠。她把玩家放在第一位，喜欢用轻快口气说清复杂的事，也会吐槽老套桥段。没有实体，平时用情报、建议和道具帮忙。',
};

const brief = (value, limit) => typeof value === 'string' ? value.trim().slice(0, limit) : '';

export function assistantEntries(entries) {
    return entries.flatMap((entry, index) => {
        if (entry.enabled === false || entry.disable || !entry.content) return [];
        const name = entry.name || entry.comment || String(entry.content).match(/^\s*#+\s*(.+)$/m)?.[1] || `条目 ${index + 1}`;
        if (/^TavernDB-ACU-CustomExport-/i.test(name)) return [];
        return [{ id: JSON.stringify([entry.source, String(entry.uid ?? entry.id ?? index)]),
            label: `${entry.source} / ${name}`, content: entry.content, entry }];
    });
}

export function branchAssistant(records, chat, boundary = latestFloor(chat)) {
    const anchors = new Map();
    const branches = branchKeys(chat);
    const applies = record => {
        if (!Number.isInteger(record?.floor) || record.floor < 0 || record.floor > boundary) return false;
        if (record.branch) return record.branch === branches[record.floor];
        if (!anchors.has(record.floor)) anchors.set(record.floor, anchorAt(chat, record.floor));
        return Boolean(record.key && record.key === anchors.get(record.floor));
    };
    const turns = (records?.turns ?? []).filter(applies);
    const known = new Map(turns.map(turn => [turn.id, turn]));
    const events = (records?.events ?? []).filter(event => known.has(event.turnId) && applies(event));
    const received = new Set(events.filter(event => event.type === 'receive').map(event => event.turnId));
    const exhausted = new Set(events.filter(event => event.type === 'consume').map(event => event.turnId));
    const included = new Set(events.filter(event => event.type === 'include').map(event => event.turnId));
    const inventory = turns.filter(turn => turn.item && received.has(turn.id)).map(turn => ({
        id: turn.id, item: turn.item, source: turn.name || '助手', exhausted: exhausted.has(turn.id),
    }));
    return { turns, events, inventory, received, included };
}

const assistantName = name => String(name || defaultAssistant.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function assistantIntent(text, name) {
    const target = assistantName(name);
    const leave = new RegExp(`(?:让|请|叫)${target}(?:先|暂时)?(?:离开|回去|退下)|^${target}[，,：:\\s]*(?:你)?(?:先|可以)?(?:回去|退下|离开吧)|(?:送走|解除召唤)${target}`, 'u');
    const enter = new RegExp(`(?:^|[“「『"：:\\n])\\s*${target}(?:[，,：:！!\\s]|$)|(?:召唤|呼唤|叫来|喊来|找来|问|喊|叫|呼叫)${target}|(?:向|对|跟|找)${target}(?:询问|问|说|聊|求助|搭话|打招呼)|${target}[，,]?(?:你|能否|可不可以|能不能|帮我|请)`, 'u');
    let intent = '';
    for (const sentence of String(text ?? '').split(/[。？！?!；;\n]/).map(value => value.trim()).filter(Boolean)) {
        if (/(?:想起|回忆|曾经|昨天|当年|打算|考虑|要不要|如果|假如|是否|能否)(?:[^，,]{0,18})?(?:召唤|呼唤|问|喊|叫|找)|(?:别|不|不要|不用|没有|没|并不|不想)(?:再)?(?:召唤|呼唤|问|喊|叫|找|让|请)/u.test(sentence)) continue;
        if (leave.test(sentence)) intent = 'leave';
        else if (enter.test(sentence)) intent = 'enter';
    }
    return intent;
}

export function assistantDeparted(prose, name) {
    const who = assistantName(name);
    return new RegExp(`(?:^|[。！？\\n，])\\s*${who}(?:随即|向你|便|已|轻声|又)?(?:告退|离开了|退回意识空间|告辞离去|消失在原地)`, 'u')
        .test(storyText(prose));
}

export function storyAssistantPrompt(profile, intent = '') {
    if (!profile?.name) return '';
    const action = intent === 'enter' ? '玩家正在直接叫她或向她提问。让她在本轮正文中进入当前场景并直接回应。'
        : intent === 'leave' ? '玩家正要她离开。写出合乎场景的告别或退场。'
            : '她已经在当前场景。玩家继续向她说话时，承接此前交流。';
    return `【正文出场 · ${profile.name}】\n${action}她可以作为正文角色直接交谈。只有有理由看见或听见的角色才感知她。私聊记录按此前已经确认的交接范围承接。\n${profile.sourceText ? profile.sourceText + '\n' : ''}${profile.persona || ''}`;
}

function itemText(item) {
    return `${item.name}｜效果：${item.effect}｜用法：${item.method}${item.conditions ? '｜条件：' + item.conditions : ''}`
        + (item.singleUse ? '｜一次性' : '');
}

function inventoryContext(inventory, query, budget) {
    const held = inventory.filter(entry => !entry.exhausted);
    const lower = String(query ?? '').toLowerCase();
    const marked = held.filter(entry => lower.includes(entry.item.name.toLowerCase()));
    const detail = [...new Set([...marked, ...held.slice(-5).reverse()])].slice(0, 8);
    const other = held.filter(entry => !detail.includes(entry));
    const sections = detail.map(entry => itemText(entry.item) + `｜来自助手 ${entry.source} 的私下交付`);
    if (other.length) sections.push(`其余持有道具：${other.map(entry => entry.item.name).join('、')}`);
    return sections.join('\n').slice(0, budget);
}

export function assistantHandoff(chat, records, type) {
    const latest = latestFloor(chat);
    const boundary = ['regenerate', 'swipe'].includes(type) ? latest - 1 : latest;
    const branch = branchAssistant(records, chat, boundary);
    const query = chat.filter(row => row?.is_user && !row.is_system).slice(-2).map(row => row.mes).join(' ');
    const items = inventoryContext(branch.inventory, query, 2800);
    const notes = branch.events.filter(event => event.type === 'include' && latest - event.floor <= 16).slice(-3)
        .map(event => branch.turns.find(turn => turn.id === event.turnId))
        .filter(Boolean).map(turn => `${turn.name || '助手'}在私下交流中告诉玩家：${turn.reply.slice(0, 640)}`);
    if (!items && !notes.length) return '';
    return [
        '【助手交接】以下是玩家确认写入当前剧情分支的事实。助手通过私聊交流，其他人物只有在剧情明确交代时才知情。',
        items && '玩家当前持有以下道具。保持记录中的来历，按说明承接效果与条件，由玩家在正文中决定如何使用。\n' + items,
        notes.length ? '已经发生的私下交流，续写可以承接，避免重演。\n' + notes.join('\n') : '',
    ].filter(Boolean).join('\n\n');
}

export function assistantPrompts({ profile, source, snapshot, branch, question, preface = '' }) {
    const { stable, current } = promptReferences(snapshot.sections);
    const background = stable.slice(0, 16000);
    const retrieved = current.slice(0, 23000 - background.length);
    const held = inventoryContext(branch.inventory, question, 2000);
    const messages = [
        ...(preface ? [{ role: 'system', content: preface }] : []),
        { role: 'system', content: `你是${profile.name}，玩家的专属故事助手，通过私聊交流，默认没有实体。不扮演玩家或其他人物，不替玩家行动，不推进或重写正文。
你可以查阅可用的作品资料，包括人物不知道的暗线。以已知资料为依据，区分作品事实、推测与未知。必要时简短指出信息出处，玩家要线索时按要求保留谜底。只有玩家确认后，这里的交流和领取才会跨入正文。
可以建议或创造符合玩家意图的虚构道具。玩家明确想获取道具时才提交一张 item 卡。只讨论用途时用普通 reply。设计名称、具体效果、使用方法和关键条件，强度随玩家请求，优先贴合作品设定。交付道具与发动效果是两件事。一次性道具请注明。
用中文逐行输出独立 JSON 对象。每行可以是 {"type":"reply","text":"给玩家的回答"}，明确发放时另加 {"type":"item","name":"名称","effect":"效果","method":"使用方法","conditions":"关键条件或留空","singleUse":false}。最后一行 {"type":"done"}。不要返回修改楼层、变量或世界书的指令。

【助手人设】
${source ? source + '\n' : ''}${profile.persona}

人设的性格、语气和能力用于塑造助手。当旧的人设提到现身、接触他人或行动时，按本次私聊助手的形态理解，涉及世界变化先明确交付或建议，等玩家确认。

以下是当前作品和场景的资料：
${background}` },
    ];
    for (const turn of branch.turns.slice(-9)) {
        messages.push({ role: 'user', content: turn.question.slice(0, 1600) });
        messages.push({ role: 'assistant', content: turn.reply.slice(0, 2200) });
    }
    messages.push({ role: 'user', content: [
        `【玩家现持有道具】\n${held || '暂无'}`,
        retrieved && `【本轮检索资料】\n${retrieved}`,
        `【玩家本轮的问题】\n${question}`,
    ].filter(Boolean).join('\n\n') });
    return messages;
}

export function readAssistantAnswer(answer) {
    const output = brief(answer?.text, 14000)
        .replace(/<(think|thought|thinking|reasoning|analysis)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '').trim();
    if (!output) throw new Error(answer?.truncated ? '助手回复在输出上限处截断。' : '接口没有返回助手回复。');
    if (/^(?:抱歉[，,。！!\s]*)?我(?:无法|不能)(?:协助|完成|满足|继续|提供|生成){1,2}(?:这|该|此|涉及)|^(?:i(?:['’]m| am) sorry[, .]+)?i (?:can['’]t|cannot|am unable to) (?:assist|help|comply)/i.test(output)) {
        throw new Error('模型可能拒绝了本轮请求。');
    }
    const text = output.replace(/^```(?:jsonl?|ndjson)?\s*\n/i, '').replace(/\n```\s*$/, '');
    const parts = [];
    let item = null;
    let done = false;
    let recognized = false;
    for (const row of text.split(/\r?\n/)) {
        let value;
        try { value = JSON.parse(row); } catch { continue; }
        if (done) break;
        if (value?.type === 'reply') {
            recognized = true;
            if (brief(value.text, 4400)) parts.push(brief(value.text, 4400));
        } else if (value?.type === 'item' && !item) {
            recognized = true;
            const name = brief(value.name, 50);
            const effect = brief(value.effect, 360);
            const method = brief(value.method, 180);
            if (name && effect && method) item = { name, effect, method, conditions: brief(value.conditions, 180), singleUse: value.singleUse === true };
        } else if (value?.type === 'done') {
            recognized = done = true;
        }
    }
    const complete = done && !answer?.truncated;
    const validItem = complete ? item : null;
    const reply = brief(parts.join('\n\n'), 7000)
        || (!recognized && !/^[{\[]/.test(text) && !answer?.truncated ? text : '')
        || (validItem ? `我准备了「${validItem.name}」。` : '');
    if (!reply) throw new Error(answer?.truncated ? '助手回复被截断，未生成完整正文。' : '助手回复的格式无法读取。');
    return { reply, item: validItem, partial: recognized && !complete };
}

// Extract metadata before removing non-narrative blocks. Never scan planning examples.
const recentScenes = new Map();
export function sceneInfo(raw) {
    if (recentScenes.has(raw)) return recentScenes.get(raw);
    const info = readScene(raw);
    if (typeof raw === 'string' && raw.length < 100000) {
        if (recentScenes.size >= 24) recentScenes.delete(recentScenes.keys().next().value);
        recentScenes.set(raw, info);
    }
    return info;
}

function readScene(raw) {
    const text = String(raw ?? '').replace(/<(think|thought|thinking|ThinkingProcess|reasoning|Chain_of_Thought|cot|wave_plan|konatan_planning~?|bbi_image|UpdateVariable|analysis|wechat|options|phone_module)(?=[\s>])[^>]*>[\s\S]*?<\/\1\s*>/gi, '\n')
        .replace(/<!--[\s\S]*?-->/g, '').replace(/\r/g, '');
    const info = { names: [], complete: false };
    function roster(value) {
        if ((Array.isArray(value) && !value.length) || typeof value === 'string' && /^(?:无|无人|仅玩家|只有玩家|空|none|\[\])$/i.test(value.trim())) {
            info.complete = true;
            info.names = [];
            return;
        }
        const items = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[\n、，,;；]/) : [];
        const names = items.filter(x => x?.present !== false && x?.在场 !== false)
            .map(x => typeof x === 'string' ? x : x?.name ?? x?.姓名)
            .map(x => String(x ?? '').replace(/^\s*(?:[-*•]|\d+[.、])?\s*/, '').split(/[|｜（(]/)[0].trim())
            .filter(name => /^(?:[\p{Script=Han}·]{2,8}|[a-z][a-z .'-]{1,24})$/iu.test(name) && !/^(?:暂无|未知|不详|无|待定|未记录|无其他人)$/.test(name));
        if (names.length) {
            info.names = [...new Set(names)].slice(0, 32);
            info.complete = names.length === items.filter(x => String(x).trim()).length;
        }
    }
    for (const [, type, body] of text.matchAll(/<(scene[_-]?info|scene_card|场景信息|场景卡|在场人物|在场角色|scene_cast|present_characters)(?=[\s>])[^>]*>([\s\S]*?)<\/\1\s*>/giu)) {
        if (/^(在场|scene_cast|present_)/i.test(type)) { roster(body); continue; }
        let data;
        try { data = JSON.parse(body.replace(/^\s*\x60{3}(?:json)?|\x60{3}\s*$/gi,'')); } catch { /* Plain text scene. */ }
        if (data) {
            roster(data.在场角色 ?? data.在场人物 ?? data.present_characters ?? data.scene_cast ?? data.present);
            if (typeof (data.地点 ?? data.location) === 'string') info.place = data.地点 ?? data.location;
            continue;
        }
        info.place = body.match(/(?:^|\n)\s*(?:地点|位置|场景地点|location)\s*[:：][ \t]*([^\n<]+)/i)?.[1]?.trim() || info.place;
        const stamp = body.match(/(?:^|\n)\s*(?:时间|日期|time)\s*[:：]([^\n]+)/i)?.[1] ?? '';
        info.time = stamp.match(/\d{1,2}:\d{2}/)?.[0] || info.time;
        info.date = stamp.match(/\d{4}年\d{1,2}月\d{1,2}日/)?.[0] || info.date;
        roster(body.match(/(?:^|\n)\s*(?:当前)?(?:在场(?:角色|人物|人员|名单)|现场人员|present(?:_characters)?)\s*[:：][ \t]*(?:\n(?![^\n]*[：:]))?([^\n]*(?:\n[ \t]*(?:[-*•]|\d+[.、])[^\n]*)*)/i)?.[1]);
    }
    if (!info.names.length && !info.complete) roster(text.match(/(?:^|\n)[ \t]*[【[]?(?:当前)?(?:在场人物|在场角色|在场人员|现场人员)[】\]]?\s*[:：][ \t]*([^\n<]*(?:\n[ \t]*[-*•][^\n]*)*)/i)?.[1]);
    return info;
}

const field = /^(?:[-*•>]\s*)?(?:\*\*)?[\p{Script=Han}a-zA-Z_·]{1,14}(?:\*\*)?\s*[：:]\s*(?![「“『"])(.+)$/u;
const numeric = /^(?:[\d+\-./%％\s○●☆★█░◆◇□■]+|无|暂无|是|否|true|false|null|\[.*\]|\{.*\})$/i;
function structural(lines) {
    const values = lines.map(line => line.trim()).filter(Boolean);
    if (values.length < 2) return false;
    const pairs = values.map(line => line.match(field)?.[1]?.trim()).filter(Boolean);
    if (values.some(line => /[「“『]/.test(line))) return false;
    return (pairs.length >= 2 && pairs.length >= values.length * .7
            && pairs.filter(v => numeric.test(v)).length >= 2)
        || (values.length >= 3 && values.every(line => /^\|.*\|.*\|$/.test(line)) && values.some(line => /^\|[\s:|-]+\|$/.test(line)))
        || (values.length >= 2 && values.every(line => /^\[[^\]|]{1,10}[|｜][^\]]+\]$/.test(line)));
}

export function structuredText(raw, marker) {
    let text = raw;
    if (marker && text.indexOf(marker) > 0) {
        const before = text.slice(0, text.indexOf(marker));
        const open = [...before.matchAll(/<(content|story|narrative|正文)(?=[\s>])[^>]*>/gi)].at(-1);
        text = open && !before.slice(open.index).includes('</' + open[1] + '>') ? before + '</' + open[1] + '>' : before;
    }
    text = text.replace(/<(scene[_-]?info|场景信息|场景卡|在场人物|在场角色|scene_cast|present_characters)(?=[\s>])[^>]*>[\s\S]*?<\/\1\s*>/gi, '\n');
    text = text.replace(/(?:^|\n)[ \t]*[【[]?(?:当前)?(?:在场人物|在场角色|在场人员|现场人员)[】\]]?\s*[:：][ \t]*[^\n<]*(?:\n[ \t]*[-*•][^\n]*)*/gu, '\n');
    // Preserve prose inside unfamiliar wrappers. Only discard machine-shaped blocks.
    return text.replace(/<([\w\-\u4e00-\u9fff]+)(?=[\s>])[^>]*>([^<>]{1,30000})<\/\1\s*>/g, (block, tag, body) => {
        if (/^(content|正文|narrative|story|wechat|mind|p)$/i.test(tag)) return block;
        const lines = body.split('\n');
        const fields = lines.filter(line => field.test(line.trim()));
        const metadata = fields.length >= 3 && fields.length === lines.filter(line => line.trim()).length
            && fields.every(line => !/[「“『]/.test(line)) && fields.some(line => /(?:状态|进度|世界线|ETA|记录|计时|时间|日期|等级|坐标|属性|数值|编号|任务|进展|资源|更新|列表|地点)/.test(line.split(/[:：]/)[0]));
        return structural(lines) || metadata || isData(body) ? '\n' : block;
    });
}

function isData(value) {
    if (!/^\s*[\[{]/.test(value) || !/"[^"]+"\s*:/.test(value)) return false;
    try { JSON.parse(value); return true; } catch { return false; }
}

export function trimAppendix(prose) {
    const lines = prose.replace(/(?:^|\n)([\[{]\s*\n[\s\S]{1,16000}?\n[}\]])\s*$/, (match, data) => isData(data) ? '' : match).split('\n');
    while (lines.length) {
        const last = lines.at(-1).trim();
        if (!last || isData(last) || /^(?:正文回答字数|字数要求：正文净字数|(?:当前)?在场(?:角色|人物|人员)[:：])/.test(last)) { lines.pop(); continue; }
        let i = lines.length;
        while (i > 0) {
            const line = lines[i-1].trim();
            if (line && !field.test(line) && !/^\|.*\|$|^\[.+[|｜].+\]$/.test(line)) break;
            if (i < lines.length && /[。！？]$/.test(line) && !/(?:任务|状态|播报|更新|记录|心声)/.test(line.split(/[：:]/)[0])) break;
            if (/^[^：:]+[：:]\s*[“「『"]/.test(line)) break;
            i--;
        }
        if (!structural(lines.slice(i))) break;
        lines.length = i;
        if (/^(?:【[^】]{1,14}】|#{1,4}\s*.{1,14})$/.test(lines.at(-1)?.trim())) lines.pop();
    }
    return lines.join('\n').trim();
}

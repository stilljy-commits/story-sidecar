import { cleanNarrative } from './core.js';

const sectionBudget = 1200;
const defaultRecentRows = 15;
const commonPairs = new Set('你好 真的 什么 怎么 怎么样 感觉 现在 今天 刚才 事情 这个 那个 这样 那样 有没有 一个 我们 你们 他们 是不 不是 可以 还是 就是 你说 我说 一下 能不 能否 这件 那件 记得 关于 是否'.split(' '));

function clip(text, size) {
    const value = String(text ?? '').trim();
    if (size <= 0) return '';
    return value.length > size ? value.slice(0, size - 1).trimEnd() + '…' : value;
}

function cell(value) {
    return typeof value === 'string' || typeof value === 'number' ? cleanNarrative(value).replace(/\s+/g, ' ') : '';
}

function normalize(text) {
    return String(text ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

function terms(text) {
    const values = new Set();
    for (const [word] of String(text ?? '').toLowerCase().matchAll(/\p{Script=Han}+|[a-z\d][a-z\d-]{1,}/gu)) {
        if (!/^\p{Script=Han}/u.test(word)) {
            values.add(word);
            continue;
        }
        for (let i = 0; i + 1 < word.length; i++) {
            const pair = word.slice(i, i + 2);
            if (!commonPairs.has(pair)) values.add(pair);
        }
    }
    return [...values];
}

function readTable(table) {
    const matrix = table?.content;
    if (!Array.isArray(matrix?.[0])) return [];
    const header = matrix[0].map(cell);
    const column = pattern => header.findIndex(name => pattern.test(name));
    const code = column(/编码|编号|^am$/i);
    const time = column(/时间|日期/);
    const overview = column(/概览|概要|标题|事件名称/);
    const digest = column(/纪要|正文|总结|摘要|内容|详情/);
    const dialogue = column(/重要对话|关键对话/);
    return matrix.slice(1).flatMap((row, index) => {
        if (!Array.isArray(row)) return [];
        const entry = {
            index, code: cell(row[code]).match(/^AM\d+$/i)?.[0].toUpperCase() ?? '',
            time: cell(row[time]), overview: cell(row[overview]), digest: cell(row[digest]), dialogue: cell(row[dialogue]),
        };
        if (!entry.overview && !entry.digest && !entry.dialogue && digest < 0) {
            entry.digest = row.map(cell).filter((value, i) => i !== code && i !== time && !/^row_id$/i.test(header[i] ?? '')).filter(Boolean).join(' · ');
        }
        return entry.overview || entry.digest || entry.dialogue ? [entry] : [];
    });
}

function recalledCodes(chat, floor) {
    const message = chat.slice(0, floor).findLast(row => row?.is_user && !row.is_system);
    const content = message?.swipes?.[message.swipe_id ?? 0] ?? message?.mes ?? '';
    const tags = [...String(content).matchAll(/<recall\b[^>]*>([\s\S]*?)<\/recall\s*>/gi)];
    return new Set(tags.flatMap(tag => (tag[1].match(/\bAM\d+\b/gi) ?? []).map(code => code.toUpperCase())));
}

function recentWindow(rows, entries) {
    const projections = entries.filter(entry => entry.enabled !== false && !entry.disable
        && /TavernDB-ACU-CustomExport-纪要表(?:-\d+)?$/i.test(String(entry.name || entry.comment || '')));
    const projectedCodes = new Set(projections.flatMap(entry =>
        (String(entry.content ?? '').match(/\bAM\d+\b/gi) ?? []).map(code => code.toUpperCase())));
    const projected = rows.filter(row => row.code && projectedCodes.has(row.code));
    return projected.length ? projected : rows.slice(-defaultRecentRows);
}

function renderRow(row, detailed, limit) {
    const prose = detailed ? row.digest || row.overview : row.overview || row.digest || row.dialogue;
    const value = [...new Set([row.time, prose, detailed ? row.dialogue : ''].filter(Boolean))].join(' · ');
    return clip([row.code, value].filter(Boolean).join('｜'), limit);
}

function renderRecent(rows, score) {
    const detailedRows = rows.filter(row => score(row) > 0).sort((a, b) => score(b) - score(a)).slice(0, 2);
    const details = new Set(detailedRows);
    const remaining = sectionBudget - details.size * 240;
    const basics = rows.filter(row => !details.has(row)).slice(-Math.floor(remaining / 25));
    const width = Math.floor(remaining / Math.max(1, basics.length)) - 1;
    return [...basics, ...detailedRows].sort((a, b) => a.index - b.index)
        .map(row => renderRow(row, details.has(row), details.has(row) ? 239 : width)).join('\n');
}

export function chronicleMemory({ tables, chat, floor, entries = [], targets = [], query = '', scene = '' }) {
    if (!tables || typeof tables !== 'object') return [];
    const sheets = Object.values(tables);
    const chronicle = sheets.find(sheet => sheet?.name === '纪要表');
    const summary = sheets.find(sheet => sheet?.name === '大总结表');
    const rows = readTable(chronicle);
    const topic = terms(query);
    const actors = targets.map(normalize).filter(name => name.length >= 2);
    const setting = terms(scene).slice(0, 10);
    const scores = new WeakMap();
    const score = row => {
        if (!scores.has(row)) {
            const text = normalize([row.overview, row.digest, row.dialogue].join(' '));
            const hits = topic.filter(term => text.includes(term));
            const relevance = hits.length ? hits.length * 3
                + actors.filter(name => text.includes(name)).length * 2
                + (setting.filter(term => text.includes(term)).length > 2 ? 1 : 0) : 0;
            scores.set(row, relevance);
        }
        return scores.get(row);
    };
    const codes = recalledCodes(chat, floor);
    const matched = rows.filter(row => codes.has(row.code)).slice(-3);
    const used = new Set(matched);
    const recent = recentWindow(rows, entries).filter(row => !used.has(row));
    const recentSet = new Set(recent);
    const older = rows.filter(row => !used.has(row) && !recentSet.has(row) && score(row) > 0)
        .sort((a, b) => score(b) - score(a) || b.index - a.index)
        .slice(0, 3 - matched.length).sort((a, b) => a.index - b.index);
    const summaryRows = readTable(summary);
    const relevantSummary = summaryRows.filter(row => score(row) > 0).sort((a, b) => score(b) - score(a)).slice(0, 3);
    const selectedSummary = relevantSummary.length ? relevantSummary : summaryRows.slice(-3);
    const summaryWidth = Math.floor(sectionBudget / Math.max(1, selectedSummary.length)) - 1;
    const renderedSummary = selectedSummary.sort((a, b) => a.index - b.index)
        .map(row => renderRow(row, true, summaryWidth)).join('\n');
    const groups = [
        { title: '数据库 · 大总结', value: renderedSummary },
        { title: '数据库 · 近期纪要', value: renderRecent(recent, score) },
        { title: '数据库 · 正文已召回', value: matched.map(row => renderRow(row, true, 399)).join('\n') },
        { title: '数据库 · 相关旧纪要', value: older.map(row => renderRow(row, true, 399)).join('\n') },
    ];
    return groups.filter(section => section.value);
}

const geminiRoot = 'https://generativelanguage.googleapis.com/v1beta/';
const filterCategories = ['HARASSMENT', 'HATE_SPEECH', 'SEXUALLY_EXPLICIT', 'DANGEROUS_CONTENT'];
const safetyReasons = /^(safety|content_filter|prohibited_content|blocklist|spii|image_safety|model_armor|recitation)$/i;
const limitReasons = /^(length|max_(?:output_)?tokens)$/i;

export function apiIssue(code, message, output = '', reason = '') {
    return Object.assign(new Error(message), { code, output, reason });
}

function responseUsage(value, data) {
    const usage = data?.usage ?? value?.usage;
    const google = data?.usageMetadata ?? value?.usageMetadata;
    const count = (...values) => values.find(value => Number.isSafeInteger(value) && value >= 0);
    const cached = count(usage?.prompt_cache_hit_tokens, usage?.prompt_tokens_details?.cached_tokens,
        usage?.input_tokens_details?.cached_tokens, usage?.cache_read_input_tokens, google?.cachedContentTokenCount);
    const providerMiss = count(usage?.prompt_cache_miss_tokens);
    const input = count(usage?.prompt_tokens, google?.promptTokenCount,
        Number.isSafeInteger(usage?.input_tokens) && Number.isSafeInteger(usage?.cache_read_input_tokens)
            ? usage.input_tokens + usage.cache_read_input_tokens + (count(usage?.cache_creation_input_tokens) ?? 0)
            : usage?.input_tokens,
        cached !== undefined && providerMiss !== undefined ? cached + providerMiss : undefined);
    const uncached = count(providerMiss, input !== undefined && cached !== undefined ? input - cached : undefined);
    const output = count(usage?.completion_tokens, usage?.output_tokens, google?.candidatesTokenCount);
    return { input, cached, uncached, output };
}

export function usageLabel(usage) {
    const { input, cached, uncached, output } = usage ?? {};
    return [
        '上次请求',
        input !== undefined && `输入 ${input}`,
        cached === undefined ? '接口未返回缓存命中数据' : `缓存命中 ${cached}`,
        uncached !== undefined && `未命中 ${uncached}`,
        output !== undefined && `输出 ${output}`,
    ].filter(Boolean).join(' · ') + ([input, cached, uncached, output].some(value => value !== undefined) ? '（tokens）' : '');
}

export function completionResult(value) {
    if (typeof value === 'string') return { text: value };
    const data = value?.data ?? value;
    const choice = data?.choices?.[0];
    const candidate = data?.candidates?.[0];
    const reason = choice?.finish_reason ?? candidate?.finishReason ?? data?.finish_reason ?? data?.finishReason ?? '';
    const block = data?.promptFeedback?.blockReason;
    const parts = candidate?.content?.parts ?? choice?.message?.content;
    const combined = Array.isArray(parts) ? parts.filter(part => !part?.thought).map(part => part?.text || '').join('') : parts;
    const text = [combined, choice?.text, data?.text, data?.content].find(item => typeof item === 'string') ?? '';
    if (block && block !== 'BLOCK_REASON_UNSPECIFIED' || safetyReasons.test(reason)) {
        throw apiIssue('blocked', '服务商拦截了本轮内容。', '', block || reason);
    }
    const refusal = choice?.message?.refusal ?? data?.refusal;
    if (typeof refusal === 'string' && refusal.trim()) throw apiIssue('refusal', '模型明确拒绝了本轮请求。', refusal, reason);
    return { text, reason, usage: responseUsage(value, data), truncated: limitReasons.test(reason), reasoningOnly: !text.trim() && Boolean(
        data?.reasoning || choice?.message?.reasoning_content || (Array.isArray(parts) && parts.some(part => part?.thought)),
    ) };
}

function compatibleUrl(base, path) {
    const url = new URL(base);
    url.pathname = url.pathname.replace(/\/+$/, '').replace(/\/chat\/completions$/, '') + '/' + path;
    url.hash = '';
    return url;
}

async function request(window, url, headers, signal, body) {
    const response = await window.fetch(url, {
        method: body ? 'POST' : 'GET', credentials: 'omit', redirect: 'error', signal,
        headers: body ? { ...headers, 'Content-Type': 'application/json' } : headers,
        ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const raw = await response.text();
    let data;
    try { data = JSON.parse(raw); } catch { /* Report invalid responses below. */ }
    if (!response.ok || data?.error) {
        const error = data?.error;
        const detail = typeof error?.message === 'string' ? error.message.slice(0, 350) : '';
        const blocked = /content[_ -]?(?:filter|policy)|safety|moderation/i.test([error?.code, error?.status, detail].join(' '));
        throw apiIssue(blocked ? 'blocked' : 'connection', blocked ? '服务商拦截了本轮内容。'
            : `接口请求失败（HTTP ${response.status}）${detail ? '。' + detail : '。'}`, '', String(error?.code ?? ''));
    }
    if (!data || typeof data !== 'object') throw apiIssue('format', '接口未返回有效的 API 响应。');
    return data;
}

const apiHeaders = config => config.source === 'gemini'
    ? { 'x-goog-api-key': config.key }
    : config.key ? { Authorization: 'Bearer ' + config.key } : {};

export async function generateDirect(window, config, messages, maxTokens, signal) {
    const headers = apiHeaders(config);
    if (config.source !== 'gemini') {
        const body = { model: config.model, messages, stream: false, ...(maxTokens ? { max_tokens: maxTokens } : {}) };
        return completionResult(await request(window, compatibleUrl(config.apiurl, 'chat/completions'), headers, signal, body));
    }
    const model = config.model.replace(/^models\//, '');
    const system = messages.filter(item => item.role === 'system').map(item => item.content).join('\n\n');
    const contents = messages.filter(item => item.role !== 'system').map(item => ({
        role: item.role === 'assistant' ? 'model' : 'user', parts: [{ text: item.content }],
    }));
    const body = { contents };
    if (system) body.systemInstruction = { parts: [{ text: system }] };
    if (maxTokens) body.generationConfig = { maxOutputTokens: maxTokens };
    if (config.safety) body.safetySettings = filterCategories.map(category => ({
        category: 'HARM_CATEGORY_' + category, threshold: config.safety,
    }));
    return completionResult(await request(window, geminiRoot + 'models/' + encodeURIComponent(model) + ':generateContent', headers, signal, body));
}

export async function directModels(window, config, signal) {
    const headers = apiHeaders(config);
    if (config.source !== 'gemini') {
        const result = await request(window, compatibleUrl(config.apiurl, 'models'), headers, signal);
        return (Array.isArray(result.data) ? result.data : []).map(item => item.id);
    }
    const names = [];
    let page = '';
    do {
        const url = new URL('models', geminiRoot);
        url.searchParams.set('pageSize', '100');
        if (page) url.searchParams.set('pageToken', page);
        const result = await request(window, url, headers, signal);
        names.push(...(result.models ?? []).filter(model => model.supportedGenerationMethods?.includes('generateContent'))
            .map(model => model.name?.replace(/^models\//, '')));
        const next = result.nextPageToken;
        if (next === page) break;
        page = next;
    } while (page);
    return names;
}

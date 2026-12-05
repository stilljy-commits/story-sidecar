const defaultPromptId = 'builtin:wechat:override:default';

function create(tag, text) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    return node;
}

function field(label, input) {
    const row = create('label', label);
    row.append(input);
    return row;
}

function group(title) {
    const details = create('details');
    details.className = 'story-sidecar__setting-generation';
    details.append(create('summary', title));
    return details;
}

async function readYuzukiPrompt() {
    try {
        const phone = window.VirtualPhone;
        const manager = phone?.promptManager ?? await phone?.loadPromptManager?.();
        const list = manager?.getBuiltInPromptPresets?.('wechat', 'override');
        const entry = Array.isArray(list) ? list.find(item => item?.id === defaultPromptId) : undefined;
        const content = entry?.content ?? manager?.getDefaultPrompts?.()?.wechat?.override?.content;
        return typeof content === 'string' ? content.trim() : '';
    } catch {
        return '';
    }
}

function validEndpoint(value) {
    try {
        const url = new URL(value.trim());
        return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password;
    } catch {
        return false;
    }
}

export function createGenerationSettings(saved) {
    const prompt = group('楼内对话提示词');
    const mode = create('select');
    mode.className = 'story-sidecar__select';
    mode.append(new Option('柚月默认', 'yuzuki', true), new Option('自定义', 'custom'), new Option('关闭', 'off'));
    mode.value = ['custom', 'off'].includes(saved?.promptMode) ? saved.promptMode : 'yuzuki';
    const custom = create('textarea');
    custom.rows = 5;
    custom.spellcheck = false;
    custom.setAttribute('aria-label', '自定义楼内对话提示词');
    custom.placeholder = '粘贴要附加给楼内对话的提示词';
    custom.value = typeof saved?.customPrompt === 'string' ? saved.customPrompt : '';
    const preview = create('textarea');
    preview.rows = 5;
    preview.readOnly = true;
    preview.setAttribute('aria-label', '柚月默认提示词预览');
    const promptStatus = create('p', '从已启用的柚月小手机读取微信默认提示词。');
    promptStatus.setAttribute('role', 'status');
    prompt.append(field('提示词来源', mode), custom, preview, promptStatus);

    const connection = group('独立 API');
    const enabled = create('input');
    enabled.type = 'checkbox';
    enabled.checked = saved?.independentApi === true;
    const toggle = field('启用独立 API', enabled);
    toggle.className = 'story-sidecar__setting-toggle';
    const address = create('input');
    address.type = 'url';
    address.required = true;
    address.placeholder = 'https://api.example.com/v1';
    address.value = typeof saved?.apiAddress === 'string' ? saved.apiAddress : '';
    const model = create('input');
    model.required = true;
    model.placeholder = '模型 ID';
    model.value = typeof saved?.apiModel === 'string' ? saved.apiModel : '';
    const secret = create('input');
    secret.type = 'password';
    secret.autocomplete = 'off';
    secret.placeholder = '服务要求鉴权时填写';
    const apiFields = create('div');
    apiFields.className = 'story-sidecar__setting-api-fields';
    apiFields.append(field('API 基础地址', address), field('模型', model), field('API 密钥', secret),
        create('p', '使用 OpenAI 兼容接口，供楼内回复和 AI 补识别使用。密钥只保留到当前页面关闭或刷新。关闭开关即使用 TT 当前连接。'));
    connection.append(toggle, apiFields);
    connection.open = enabled.checked;

    function sync() {
        custom.hidden = mode.value !== 'custom';
        preview.hidden = mode.value !== 'yuzuki';
        promptStatus.hidden = preview.hidden;
        apiFields.hidden = !enabled.checked;
        for (const input of [address, model, secret]) input.disabled = !enabled.checked;
        address.setCustomValidity(enabled.checked && !validEndpoint(address.value) ? '请填写有效的 HTTP 或 HTTPS 基础地址。' : '');
        model.setCustomValidity(enabled.checked && !model.value.trim() ? '请填写模型 ID。' : '');
    }

    async function previewPrompt() {
        if (mode.value !== 'yuzuki') return;
        promptStatus.textContent = '正在读取柚月默认提示词…';
        const content = await readYuzukiPrompt();
        preview.value = content;
        promptStatus.textContent = content
            ? '已加载柚月微信的默认提示词。需要编辑时可切换为自定义。'
            : '当前未读到柚月默认词。可启用柚月小手机，或切换为自定义。';
    }

    mode.addEventListener('change', () => {
        if (mode.value === 'custom' && !custom.value) custom.value = preview.value;
        sync();
        if (prompt.open) void previewPrompt();
    });
    prompt.addEventListener('toggle', () => { if (prompt.open) void previewPrompt(); });
    enabled.addEventListener('change', sync);
    address.addEventListener('input', sync);
    model.addEventListener('input', sync);
    sync();

    return {
        sections: [prompt, connection],
        sync,
        preferences: () => ({
            promptMode: mode.value,
            customPrompt: custom.value,
            independentApi: enabled.checked,
            apiAddress: address.value.trim(),
            apiModel: model.value.trim(),
        }),
        getPrompt: () => mode.value === 'custom' ? custom.value.trim() : mode.value === 'yuzuki' ? readYuzukiPrompt() : '',
        getApi() {
            if (!enabled.checked) return {};
            if (!validEndpoint(address.value) || !model.value.trim()) {
                throw new Error('独立 API 配置不完整，请在设置里填写有效的基础地址和模型。');
            }
            return { source: 'openai', apiurl: address.value.trim(), model: model.value.trim(), key: secret.value.trim() };
        },
    };
}

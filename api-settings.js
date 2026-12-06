const storageKey = 'story_sidecar_connections_v1';
const officialGemini = 'https://generativelanguage.googleapis.com/v1beta/';
const defaultProfile = { name: '连接 1', source: 'openai', apiurl: '', model: '', key: '', safety: '', maxTokens: '' };

function select(options) {
    const node = document.createElement('select');
    node.className = 'story-sidecar__select';
    node.append(...options.map(([text, value]) => new Option(text, value)));
    return node;
}

export function createApiSettings(saved, operations, { create, field, group }) {
    let stored;
    try { stored = JSON.parse(window.localStorage.getItem(storageKey)); } catch { /* Use the old settings below. */ }
    const profiles = Array.isArray(stored?.profiles) && stored.profiles.length ? stored.profiles.map(profile => ({
        ...defaultProfile, ...Object.fromEntries(Object.keys(defaultProfile)
            .filter(key => typeof profile?.[key] === 'string').map(key => [key, profile[key]])),
    })) : [{ ...defaultProfile, apiurl: saved?.apiAddress ?? '', model: saved?.apiModel ?? '' }];
    let active = profiles[stored?.active] ? stored.active : 0;
    let isIndependent = typeof stored?.enabled === 'boolean' ? stored.enabled : saved?.independentApi === true;
    let followLimit = typeof stored?.followLimit === 'string' ? stored.followLimit : '';

    const connection = group('API 连接');
    const enabled = create('input');
    enabled.type = 'checkbox';
    enabled.checked = isIndependent;
    connection.open = isIndependent;
    const toggle = field('启用独立 API', enabled);
    toggle.className = 'story-sidecar__setting-toggle';
    const provider = select([['OpenAI 兼容 · 酒馆转发', 'openai'], ['OpenAI 兼容 · 直连', 'direct'], ['Gemini 原生', 'gemini']]);
    const chosen = select([]);
    const name = create('input');
    name.maxLength = 45;
    const address = create('input');
    address.inputMode = 'url';
    address.placeholder = 'https://api.example.com/v1';
    const addressField = field('API 基础地址', address);
    const model = create('input');
    model.placeholder = '模型 ID';
    const secret = create('input');
    secret.type = 'password';
    secret.autocomplete = 'off';
    const modelList = select([]);
    const modelListField = field('模型列表', modelList);
    modelListField.hidden = true;
    const safety = select([['服务商默认', ''], ['仅拦截高概率', 'BLOCK_ONLY_HIGH'], ['不按概率拦截', 'BLOCK_NONE']]);
    const safetyField = field('Gemini 过滤阈值', safety);
    const limit = create('input');
    limit.inputMode = 'numeric';
    limit.placeholder = '留空用默认值';
    const fields = create('div');
    fields.className = 'story-sidecar__setting-api-fields';
    const buttons = create('div');
    buttons.className = 'story-sidecar__api-actions';
    const action = (label, parent, callback) => {
        const button = create('button', label);
        button.type = 'button';
        button.className = 'story-sidecar__button';
        button.addEventListener('click', callback);
        parent.append(button);
        return button;
    };
    const manage = create('div');
    manage.className = 'story-sidecar__api-actions';
    action('新增配置', manage, () => {
        profiles.push({ ...defaultProfile, name: `连接 ${profiles.length + 1}` });
        active = profiles.length - 1;
        load();
        save();
        name.focus();
    });
    const remove = action('移除配置', manage, () => {
        if (profiles.length < 2) return;
        profiles.splice(active, 1);
        active = Math.min(active, profiles.length - 1);
        load();
        save();
    });
    const list = action('拉取模型列表', buttons, () => void check('list'));
    const test = action('测试连接', buttons, () => void check('test'));
    const scene = action('用本轮草稿测试', buttons, () => void check('scene'));
    const status = create('p');
    status.className = 'story-sidecar__api-status';
    status.setAttribute('role', 'status');
    const details = group('查看本次返回');
    details.hidden = true;
    const output = create('pre');
    output.className = 'story-sidecar__source';
    details.append(output);
    fields.append(field('当前配置', chosen), manage, field('配置名称', name), field('连接类型', provider),
        addressField, field('API 密钥', secret), field('模型', model), safetyField, modelListField,
        create('p', '密钥随配置保存在当前浏览器，重进酒馆会自动恢复。清空密钥会移除保存的值。Gemini 原生连接使用 Google 官方地址。'));
    connection.append(toggle, fields, field('最大输出 tokens', limit), buttons, status, details);

    let working = '';
    let revision = 0;
    function save() {
        try { window.localStorage.setItem(storageKey, JSON.stringify({ profiles, active, enabled: isIndependent, followLimit })); }
        catch { status.textContent = '浏览器未能保存 API 配置，当前页面仍可使用。'; }
    }
    function refreshOptions() {
        chosen.replaceChildren(...profiles.map((profile, i) => new Option(profile.name || `连接 ${i + 1}`, i)));
        chosen.value = String(active);
        remove.disabled = profiles.length < 2;
    }
    function sync() {
        fields.hidden = !enabled.checked;
        addressField.hidden = provider.value === 'gemini';
        safetyField.hidden = provider.value !== 'gemini';
        list.disabled = !enabled.checked || Boolean(working);
        test.disabled = scene.disabled = Boolean(working);
        limit.title = enabled.checked ? '独立连接留空时使用 3000 tokens' : '跟随 TT 时留空使用酒馆当前回复长度';
        modelList.value = model.value;
        if (modelList.selectedIndex < 0 && modelList.length) modelList.selectedIndex = 0;
    }
    function resetStatus() {
        revision++;
        status.textContent = '';
        details.hidden = true;
        details.open = false;
        output.textContent = '';
        modelListField.hidden = true;
        modelList.replaceChildren();
        sync();
    }
    function load() {
        const p = profiles[active];
        enabled.checked = isIndependent;
        name.value = p.name;
        provider.value = p.source;
        address.value = p.apiurl;
        model.value = p.model;
        secret.value = p.key;
        safety.value = p.safety;
        limit.value = isIndependent ? p.maxTokens : followLimit;
        refreshOptions();
        resetStatus();
    }
    function getApi(needModel = true) {
        const p = profiles[active];
        const rawLimit = (isIndependent ? p.maxTokens : followLimit).trim();
        const maxTokens = Number(rawLimit);
        if (rawLimit && (!/^\d+$/.test(rawLimit) || maxTokens < 64 || maxTokens > 65536)) {
            throw new Error('最大输出 tokens 请填 64–65536 之间的整数，或留空。');
        }
        if (!isIndependent) return { maxTokens };
        let apiurl = officialGemini;
        if (p.source !== 'gemini') {
            try {
                const url = new URL(p.apiurl);
                if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error();
                apiurl = p.apiurl;
            } catch { throw new Error('请填写有效的 HTTP 或 HTTPS API 基础地址。'); }
        }
        if (needModel && !p.model) throw new Error('请填写模型 ID。');
        if (p.source === 'gemini' && !p.key) throw new Error('请填写 Gemini API 密钥。');
        return { ...p, apiurl, maxTokens };
    }
    function showOutput(text) {
        output.textContent = String(text ?? '').slice(0, 10000);
        details.hidden = !output.textContent;
    }
    async function check(kind) {
        if (working) return;
        const version = revision;
        let config;
        try {
            config = getApi(kind !== 'list');
            working = kind;
            status.textContent = { list: '正在拉取模型列表…', test: '正在测试连接…', scene: '正在用本轮场景测试…' }[kind];
            details.hidden = true;
            sync();
            if (kind === 'list') {
                const raw = await operations.listModels(config);
                if (version !== revision) return;
                const models = [...new Set((raw ?? []).filter(value => typeof value === 'string' && value.trim()))];
                modelList.replaceChildren(new Option('选择模型…', ''), ...models.map(id => new Option(id, id)));
                modelListField.hidden = !models.length;
                status.textContent = models.length ? `已获取 ${models.length} 个模型。` : '接口未返回模型，可手动填写模型 ID。';
            } else if (kind === 'test') {
                const confirmed = await operations.testApi(config);
                if (version === revision) status.textContent = confirmed ? '连接成功，模型已返回测试标记。' : '连接成功，模型返回了文本。';
            } else {
                const result = await operations.testScene(config);
                if (version !== revision) return;
                status.textContent = result.reason ? `${result.message} 接口结束原因：${String(result.reason).slice(0, 140)}` : result.message;
                showOutput(config.key ? String(result.output ?? '').split(config.key).join('［密钥］') : result.output);
            }
        } catch (error) {
            if (version !== revision) return;
            const redact = value => config?.key ? String(value ?? '').split(config.key).join('［密钥］') : String(value ?? '');
            const reason = error?.reason ? ` 接口原因：${String(error.reason).slice(0, 140)}` : '';
            status.textContent = redact((error?.message || error) + reason);
            showOutput(redact(error?.output));
        } finally {
            working = '';
            sync();
        }
    }
    for (const [input, key] of [[name, 'name'], [provider, 'source'], [address, 'apiurl'], [model, 'model'],
        [secret, 'key'], [safety, 'safety']]) {
        input.addEventListener(input.tagName === 'SELECT' ? 'change' : 'input', () => {
            profiles[active][key] = input.value.trim();
            refreshOptions();
            resetStatus();
            save();
        });
    }
    chosen.addEventListener('change', () => { active = Number(chosen.value); load(); save(); });
    enabled.addEventListener('change', () => { isIndependent = enabled.checked; load(); save(); });
    limit.addEventListener('input', () => {
        if (isIndependent) profiles[active].maxTokens = limit.value;
        else followLimit = limit.value;
        resetStatus();
        save();
    });
    modelList.addEventListener('change', () => {
        if (!modelList.value) return;
        profiles[active].model = modelList.value;
        model.value = modelList.value;
        save();
    });
    load();
    if (!stored && (isIndependent || saved?.apiAddress || saved?.apiModel)) save();
    return { connection, sync, resetProviderStatus: load, getApi };
}

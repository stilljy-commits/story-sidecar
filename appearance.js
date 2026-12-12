import { createGenerationSettings } from './generation.js';

const storageKey = 'story_sidecar_appearance_v1';
const typography = [
    { key: 'excerpt', label: '前文摘录', color: '#25262a' },
    { key: 'action', label: '动作描写', color: '#3f4249' },
    { key: 'speaker', label: '人物姓名', color: '#353844' },
    { key: 'text', label: '对话与界面文字', color: '#171717' },
];
const layout = { min: 35, max: 95, initial: 80 };
const appearanceVersion = 3;
const fontSize = { min: 10, max: 28, initial: 14 };
const defaultBackground = '#ededed';
const isColor = value => typeof value === 'string' && /^#[\da-f]{6}$/i.test(value);

export function createAppearance(root, operations) {
    let saved;
    try {
        saved = JSON.parse(window.localStorage.getItem(storageKey));
    } catch {
        saved = null;
    }
    const numberIn = (value, min, max, fallback) => Number.isInteger(value) && value >= min && value <= max ? value : fallback;
    const previousHeight = saved?.version === 2 && saved?.height === 40 ? layout.initial : saved?.height;
    const height = numberIn(previousHeight, layout.min, layout.max, layout.initial);
    const dialog = document.createElement('dialog');
    dialog.className = 'story-sidecar__settings';
    dialog.setAttribute('aria-labelledby', 'story-sidecar-settings-title');
    const title = document.createElement('h2');
    title.id = 'story-sidecar-settings-title';
    title.textContent = '对话设置';
    const form = document.createElement('form');
    form.method = 'dialog';
    const fields = document.createElement('div');
    fields.className = 'story-sidecar__settings-fields';
    const tabs = document.createElement('div');
    tabs.className = 'story-sidecar__settings-tabs';
    tabs.setAttribute('role', 'group');
    tabs.setAttribute('aria-label', '设置分类');
    const pages = ['对话与 API', '外观', '助手'].map(label => {
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.textContent = label;
        toggle.className = 'story-sidecar__button';
        const panel = document.createElement('div');
        panel.className = 'story-sidecar__settings-panel';
        panel.setAttribute('aria-label', label);
        toggle.addEventListener('click', () => selectPanel(panel));
        tabs.append(toggle);
        fields.append(panel);
        return { toggle, panel };
    });
    function selectPanel(selected) {
        if (selected === assistantPage) assistantPage.dispatchEvent(new Event('prepare'));
        for (const { toggle, panel } of pages) {
            panel.hidden = panel !== selected;
            toggle.setAttribute('aria-pressed', String(panel === selected));
        }
    }
    const [conversationPage, displayPage, assistantPage] = pages.map(page => page.panel);
    const generation = createGenerationSettings(saved?.generation, operations);
    selectPanel(conversationPage);

    const expressionRow = document.createElement('div');
    expressionRow.className = 'story-sidecar__setting-expression';
    const expressionLabel = document.createElement('label');
    expressionLabel.className = 'story-sidecar__setting-row story-sidecar__setting-background';
    const expressionName = document.createElement('span');
    expressionName.textContent = '默认表达方式';
    const mode = document.createElement('select');
    mode.className = 'story-sidecar__select';
    mode.setAttribute('aria-describedby', 'story-sidecar-expression-help');
    mode.append(new Option('轻修原意', 'light', true), new Option('情境润色', 'polish'));
    mode.value = saved?.style === 'polish' ? 'polish' : 'light';
    expressionLabel.append(expressionName, mode);
    const help = document.createElement('p');
    help.id = 'story-sidecar-expression-help';
    help.textContent = '轻修原意基本保留台词的用词，情境润色会根据人设和现场调整措辞。两种都保留你写的动作，只输入台词时会视情境补一点动作或神态。用于新写的句子。';
    expressionRow.append(expressionLabel, help);
    conversationPage.append(expressionRow, ...generation.sections);

    const boundary = document.createElement('label');
    boundary.className = 'story-sidecar__setting-expression story-sidecar__assistant-field';
    const marker = document.createElement('input');
    marker.type = 'text';
    marker.maxLength = 120;
    marker.placeholder = '留空自动判断，例如【属性面板】';
    boundary.append('本卡正文结束标记（可选）', marker, '填写附录开头的固定文字，点击完成后从该处截断。只影响本插件。');
    conversationPage.append(boundary);
    let work;

    const rows = typography.map(({ key, label, color }) => {
        const row = document.createElement('div');
        row.className = 'story-sidecar__setting-row';
        const name = document.createElement('span');
        name.textContent = label;
        const sizeInput = document.createElement('input');
        sizeInput.type = 'number';
        sizeInput.min = String(fontSize.min);
        sizeInput.max = String(fontSize.max);
        sizeInput.step = '1';
        sizeInput.required = true;
        sizeInput.defaultValue = String(fontSize.initial);
        sizeInput.value = String(numberIn(saved?.[key]?.size, fontSize.min, fontSize.max, fontSize.initial));
        sizeInput.setAttribute('aria-label', `${label}字号（像素）`);
        const sizeField = document.createElement('label');
        sizeField.append(sizeInput, ' px');
        const colorInput = document.createElement('input');
        colorInput.type = 'color';
        colorInput.defaultValue = color;
        colorInput.value = isColor(saved?.[key]?.color) ? saved[key].color : color;
        colorInput.setAttribute('aria-label', `${label}颜色`);
        row.append(name, sizeField, colorInput);
        displayPage.append(row);
        return { key, sizeInput, colorInput };
    });

    const backgroundRow = document.createElement('label');
    backgroundRow.className = 'story-sidecar__setting-row story-sidecar__setting-background';
    const backgroundLabel = document.createElement('span');
    backgroundLabel.textContent = '聊天背景颜色';
    const background = document.createElement('input');
    background.type = 'color';
    background.defaultValue = defaultBackground;
    background.value = isColor(saved?.background) ? saved.background : defaultBackground;
    backgroundRow.append(backgroundLabel, background);
    displayPage.append(backgroundRow);

    const heightRow = document.createElement('label');
    heightRow.className = 'story-sidecar__setting-height';
    const heightLabel = document.createElement('span');
    heightLabel.textContent = '对话框高度';
    const slider = document.createElement('input');
    slider.type = 'range';
    slider.min = String(layout.min);
    slider.max = String(layout.max);
    slider.defaultValue = String(layout.initial);
    slider.value = String(height);
    slider.setAttribute('aria-label', '对话框高度占屏幕的百分比');
    const percentage = document.createElement('output');
    heightRow.append(heightLabel, slider, percentage);
    displayPage.append(heightRow);

    const assistantRow = document.createElement('div');
    assistantRow.className = 'story-sidecar__setting-row story-sidecar__setting-assistant';
    const assistantLabel = document.createElement('label');
    const assistantFloating = document.createElement('input');
    assistantFloating.type = 'checkbox';
    assistantFloating.defaultChecked = true;
    assistantFloating.checked = saved?.assistantFloating !== false;
    assistantLabel.append(assistantFloating, '显示助手悬浮窗');
    const resetAssistant = document.createElement('button');
    resetAssistant.type = 'button';
    resetAssistant.className = 'story-sidecar__button';
    resetAssistant.textContent = '重置位置';
    const assistantStatus = document.createElement('span');
    assistantStatus.className = 'story-sidecar__meta story-sidecar__setting-assistant-status';
    assistantStatus.setAttribute('role', 'status');
    resetAssistant.addEventListener('click', () => {
        operations.resetAssistantPosition();
        assistantStatus.textContent = '已恢复默认位置。';
    });
    assistantRow.append(assistantLabel, resetAssistant, assistantStatus);
    assistantPage.append(assistantRow);

    function apply() {
        percentage.textContent = `${slider.value}%`;
        root.style.setProperty('--sidecar-height', `${slider.value}dvh`);
        root.style.setProperty('--sidecar-chat', background.value);
        for (const { key, sizeInput, colorInput } of rows) {
            if (sizeInput.validity.valid) root.style.setProperty(`--sidecar-${key}-size`, `${sizeInput.value}px`);
            root.style.setProperty(`--sidecar-${key}-color`, colorInput.value);
        }
    }

    function persist() {
        if (form.querySelector(':invalid')) return;
        const value = Object.fromEntries(rows.map(({ key, sizeInput, colorInput }) => [
            key, { size: sizeInput.valueAsNumber, color: colorInput.value },
        ]));
        value.version = appearanceVersion;
        value.height = slider.valueAsNumber;
        value.background = background.value;
        value.style = mode.value;
        value.assistantFloating = assistantFloating.checked;
        value.generation = generation.preferences();
        try {
            window.localStorage.setItem(storageKey, JSON.stringify(value));
        } catch {
            // Preview still works when storage is unavailable.
        }
    }

    const footer = document.createElement('footer');
    const reset = document.createElement('button');
    reset.type = 'button';
    reset.className = 'story-sidecar__button';
    reset.textContent = '恢复默认';
    reset.addEventListener('click', () => {
        const controls = [...assistantPage.querySelectorAll('.story-sidecar__assistant-settings :is(input,select,textarea)')].map(field => [field, field.value]);
        const savedMarker = marker.value;
        form.reset();
        marker.value = savedMarker;
        for (const [field, value] of controls) field.value = value;
        generation.resetProviderStatus();
        apply();
        operations.refreshAssistant();
        persist();
    });
    const done = document.createElement('button');
    done.type = 'submit';
    done.className = 'story-sidecar__button story-sidecar__send';
    done.textContent = '完成';
    footer.append(reset, done);
    form.append(title, tabs, fields, footer);
    form.addEventListener('input', apply);
    assistantFloating.addEventListener('change', () => operations.refreshAssistant());
    dialog.addEventListener('close', () => { assistantStatus.textContent = ''; });
    form.addEventListener('change', () => {
        generation.sync();
        persist();
    });
    form.addEventListener('submit', event => {
        if (work && work === operations.workKey() && marker.value.trim() !== operations.endMarker()) {
            try {
                window.localStorage.setItem('story_sidecar_end:' + work, marker.value.trim());
                operations.reloadScene();
            } catch { /* Restricted storage. */ }
        }
        if (!assistantPage.dispatchEvent(new Event('commit', { cancelable: true }))) {
            event.preventDefault();
            selectPanel(assistantPage);
            return;
        }
        persist();
    });
    form.addEventListener('invalid', event => {
        const group = event.target.closest('details');
        if (group) group.open = true;
        if (conversationPage.contains(event.target)) selectPanel(conversationPage);
        else if (displayPage.contains(event.target)) selectPanel(displayPage);
        else if (assistantPage.contains(event.target)) selectPanel(assistantPage);
    }, true);
    dialog.append(form);
    const container = document.createElement('div');
    container.className = 'story-sidecar story-sidecar__settings-host';
    container.append(dialog);
    document.body.append(container);
    function openSettings(assistant = false) {
        work = operations.workKey();
        marker.disabled = !work;
        marker.value = operations.endMarker();
        selectPanel(assistant ? assistantPage : conversationPage);
        if (!dialog.open) dialog.showModal();
        dialog.scrollTop = 0;
    }
    dialog.addEventListener('close', () => {
        assistantPage.dispatchEvent(new Event('finish'));
        operations.refreshAssistant();
    });
    apply();
    return { dialog, assistantPage, openSettings, defaultStyle: () => mode.value, generation, showAssistantFloating: () => assistantFloating.checked };
}

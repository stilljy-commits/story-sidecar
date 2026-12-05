const storageKey = 'story_sidecar_appearance_v1';
const typography = [
    { key: 'excerpt', label: '前文摘录', size: 16, color: '#25262a' },
    { key: 'action', label: '动作描写', size: 15, color: '#3f4249' },
    { key: 'speaker', label: '人物姓名', size: 14, color: '#353844' },
    { key: 'text', label: '对话与界面文字', size: 16, color: '#171717' },
];
const layout = { min: 45, max: 95, initial: 80 };
const fontSize = { min: 10, max: 28 };

export function createAppearance(root) {
    let saved;
    try {
        saved = JSON.parse(window.localStorage.getItem(storageKey));
    } catch {
        saved = null;
    }
    const numberIn = (value, min, max, fallback) => Number.isInteger(value) && value >= min && value <= max ? value : fallback;
    const height = numberIn(saved?.height, layout.min, layout.max, layout.initial);
    const dialog = document.createElement('dialog');
    dialog.className = 'story-sidecar__settings';
    dialog.setAttribute('aria-labelledby', 'story-sidecar-settings-title');
    const title = document.createElement('h2');
    title.id = 'story-sidecar-settings-title';
    title.textContent = '显示设置';
    const form = document.createElement('form');
    form.method = 'dialog';
    const fields = document.createElement('div');
    fields.className = 'story-sidecar__settings-fields';

    const rows = typography.map(({ key, label, size, color }) => {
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
        sizeInput.defaultValue = String(size);
        sizeInput.value = String(numberIn(saved?.[key]?.size, fontSize.min, fontSize.max, size));
        sizeInput.setAttribute('aria-label', `${label}字号（像素）`);
        const sizeField = document.createElement('label');
        sizeField.append(sizeInput, ' px');
        const colorInput = document.createElement('input');
        colorInput.type = 'color';
        colorInput.defaultValue = color;
        colorInput.value = /^#[\da-f]{6}$/i.test(saved?.[key]?.color ?? '') ? saved[key].color : color;
        colorInput.setAttribute('aria-label', `${label}颜色`);
        row.append(name, sizeField, colorInput);
        fields.append(row);
        return { key, sizeInput, colorInput };
    });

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
    fields.append(heightRow);

    function apply() {
        percentage.textContent = `${slider.value}%`;
        root.style.setProperty('--sidecar-height', `${slider.value}dvh`);
        for (const { key, sizeInput, colorInput } of rows) {
            if (sizeInput.validity.valid) root.style.setProperty(`--sidecar-${key}-size`, `${sizeInput.value}px`);
            root.style.setProperty(`--sidecar-${key}-color`, colorInput.value);
        }
    }

    function persist() {
        if (!form.checkValidity()) return;
        const value = Object.fromEntries(rows.map(({ key, sizeInput, colorInput }) => [
            key, { size: sizeInput.valueAsNumber, color: colorInput.value },
        ]));
        value.height = slider.valueAsNumber;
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
        form.reset();
        apply();
        persist();
    });
    const done = document.createElement('button');
    done.type = 'submit';
    done.className = 'story-sidecar__button story-sidecar__send';
    done.textContent = '完成';
    footer.append(reset, done);
    form.append(title, fields, footer);
    form.addEventListener('input', apply);
    form.addEventListener('change', persist);
    form.addEventListener('submit', persist);
    dialog.append(form);
    root.append(dialog);
    apply();
    return dialog;
}

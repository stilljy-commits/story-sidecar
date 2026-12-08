const key = 'story_sidecar_assistant_layout_v1';
const clamp = (value, top) => Math.min(Math.max(8, top), Math.max(8, value));
const snap = value => {
    const scale = window.devicePixelRatio || 1;
    return Math.round(value * scale) / scale;
};

export function assistantLayout(root, trigger, panel) {
    let saved;
    try { saved = JSON.parse(window.localStorage.getItem(key)); } catch { /* Use the initial placement. */ }
    let position = saved?.position;
    let drag;
    let suppressClick = false;
    const size = { width: Number(saved?.width) || 448, height: Number(saved?.height) || 520 };

    function save() {
        try { window.localStorage.setItem(key, JSON.stringify({ ...size, position })); } catch { /* Keep the current view usable. */ }
    }

    function move(left, top) {
        root.style.left = `${snap(clamp(left, window.innerWidth - root.offsetWidth - 8))}px`;
        root.style.top = `${snap(clamp(top, window.innerHeight - root.offsetHeight - 8))}px`;
        root.style.right = 'auto';
        root.style.bottom = 'auto';
    }

    function place() {
        if (root.hidden) return;
        if (!drag?.moved && Number.isFinite(position?.x) && Number.isFinite(position?.y)) {
            move(position.x * window.innerWidth, position.y * window.innerHeight);
        }
        if (panel.hidden) return;
        const anchor = root.getBoundingClientRect();
        const box = panel.getBoundingClientRect();
        const above = anchor.top - 10;
        const below = window.innerHeight - anchor.bottom - 10;
        const boundLeft = clamp(anchor.right - box.width, window.innerWidth - box.width - 8);
        const preferredTop = above >= box.height || above >= below ? anchor.top - box.height - 10 : anchor.bottom + 10;
        panel.style.left = `${snap(boundLeft)}px`;
        panel.style.top = `${snap(clamp(preferredTop, window.innerHeight - box.height - 8))}px`;
    }

    function preview(width, height) {
        root.style.setProperty('--assistant-window-width', `${width}px`);
        root.style.setProperty('--assistant-window-height', `${height}px`);
        place();
    }

    function resetPosition() {
        position = undefined;
        drag = undefined;
        suppressClick = false;
        for (const side of ['top', 'right', 'bottom', 'left']) root.style.removeProperty(side);
        save();
        place();
    }

    trigger.addEventListener('pointerdown', event => {
        if (!event.isPrimary || event.button !== 0) return;
        suppressClick = false;
        const rect = trigger.getBoundingClientRect();
        drag = { id: event.pointerId, x: event.clientX, y: event.clientY, left: rect.left, top: rect.top, moved: false };
        try { trigger.setPointerCapture(event.pointerId); } catch { /* The pointer may already have ended. */ }
    });
    trigger.addEventListener('pointermove', event => {
        if (drag?.id !== event.pointerId) return;
        const dx = event.clientX - drag.x;
        const dy = event.clientY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) < 6) return;
        drag.moved = true;
        move(drag.left + dx, drag.top + dy);
        place();
    });
    function finishDrag(event) {
        if (drag?.id !== event.pointerId) return;
        if (drag.moved) {
            const rect = trigger.getBoundingClientRect();
            position = { x: rect.left / window.innerWidth, y: rect.top / window.innerHeight };
            suppressClick = true;
            save();
        }
        drag = undefined;
        place();
    }
    trigger.addEventListener('pointerup', finishDrag);
    trigger.addEventListener('pointercancel', finishDrag);
    trigger.addEventListener('click', event => {
        if (!suppressClick || event.detail === 0) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        suppressClick = false;
    }, true);
    window.addEventListener('resize', place);
    preview(size.width, size.height);
    return { size, place, preview, resetPosition, resize(width, height) { size.width = width; size.height = height; preview(width, height); save(); } };
}

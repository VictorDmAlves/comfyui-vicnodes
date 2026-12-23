import { SPECS, ALIASES } from './sampler_specs.js';

const state = new WeakMap();
const obj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const fields = name => own(SPECS, name) ? SPECS[name].fields : [];
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
function read(value) {
    try { const x = JSON.parse(value || '{}'); return obj(x) ? x : {}; }
    catch { return {}; }
}
function clean(field, value) {
    if (field.kind === 'combo') return field.values.includes(value) ? value : field.default;
    if (field.kind === 'bool') return typeof value === 'boolean' ? value : field.default;
    if (typeof value !== 'number' || !Number.isFinite(value)) return field.default;
    const n = Math.max(field.min, Math.min(field.max, value));
    return field.kind === 'int' ? Math.round(n) : n;
}
export function sizeFor(current, minimum) {
    // Width is deliberately untouched. Never shrink the height on sampler change.
    return [current[0], Math.max(current[1], minimum[1])];
}
function resize(node, before) {
    if (!before || !node.computeSize) return;
    const minimum = node.computeSize();
    const next = sizeFor(before, minimum);
    if (node.size[0] !== next[0] || node.size[1] !== next[1]) node.setSize(next);
    node.setDirtyCanvas?.(true, true);
    node.graph?.setDirtyCanvas?.(true, true);
}
function save(s) { s.storage.value = JSON.stringify(s.bank); }
function activeValues(s) {
    if (!s.active) return;
    const values = {};
    for (const [field, widget] of s.controls) {
        const value = clean(field, widget.value);
        if (widget.value !== value) widget.value = value;
        values[field.name] = value;
    }
    if (s.controls.length) s.bank[s.active] = values;
    save(s);
}
function add(node, s, kind, name, value, callback, options = {}) {
    // The frontend stores widget values by node + widget name. Names must be
    // unique across sampler families, even if their visible labels are identical.
    const key = `vic_sampler_${s.active}_${name}`;
    const w = node.addWidget(kind, key, value, callback, {...options, serialize: false});
    w.label = name;
    w.serialize = false;
    w.options.serialize = false;
    // Some frontends rehydrate a previous registered value on addWidget.
    w.value = value;
    s.dynamic.push(w);
    return w;
}
function normalize(s) {
    const name = s.selector.value;
    const allowed = s.selector.options?.values;
    const choices = Array.isArray(allowed) ? allowed : Object.keys(SPECS);
    if (choices.includes(name) && own(SPECS, name)) return;
    const alias = own(ALIASES, name) ? ALIASES[name] : null;
    if (alias && choices.includes(alias.name)) {
        const existing = obj(s.bank[alias.name]) ? s.bank[alias.name] : {};
        const legacy = obj(s.bank[name]) ? s.bank[name] : {};
        // Active legacy settings take precedence; retain other family settings.
        s.bank[alias.name] = {...alias.defaults, ...existing, ...legacy};
        s.selector.value = alias.name;
    } else {
        const replacement = choices.find(n => own(SPECS, n));
        if (!replacement) {
            console.warn('[VicNodes] No supported custom sampler available.');
            return;
        }
        s.selector.value = replacement;
        console.warn('[VicNodes] Unavailable sampler replaced:', name, replacement);
        s.node.graph?.setDirtyCanvas?.(true, true);
    }
}
// Canvas button styled to match the rectangular Persistent Save Image controls.
function styleReset(w) {
    w.computeSize = width => [Math.max(0, width ?? 0), 34];
    w.computeLayoutSize = () => ({minHeight: 34, maxHeight: 34, minWidth: 120});
    w.draw = function(ctx, node, width, y, height) {
        // LiteGraph passes NODE_WIDGET_HEIGHT, not this widget's layout height.
        const x = 10, top = y + 3, bw = Math.max(0, width - 20), bh = 28;
        if (bw < 1 || bh < 1) return;
        ctx.save();
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(x, top, bw, bh, 4);
        else ctx.rect(x, top, bw, bh);
        // The native button normally consumes clicked during its own draw.
        // Our custom draw replaces that path; never leave the flag latched.
        this.clicked = false;
        ctx.fillStyle = '#171d25';
        ctx.strokeStyle = '#39434d';
        ctx.lineWidth = 1;
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#e0e5ec';
        ctx.font = '13px Arial, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('Reset to Defaults', x + bw / 2, top + bh / 2, Math.max(1, bw - 10));
        ctx.restore();
    };
    return w;
}
function rebuild(node, s, before = [...node.size]) {
    // addWidget may itself resize the node; restore the original size afterwards.
    for (const widget of s.dynamic) {
        const idx = node.widgets.indexOf(widget);
        if (idx < 0) continue;
        // Modern LiteGraph also unregisters widget state here. Splicing alone
        // leaves stale values in the frontend store.
        if (typeof node.removeWidget === 'function') node.removeWidget(widget);
        else { node.widgets.splice(idx, 1); widget.onRemove?.(); }
    }
    s.dynamic = [];
    s.controls = [];
    normalize(s);
    s.active = s.selector.value;
    const previous = obj(s.bank[s.active]) ? s.bank[s.active] : {};
    for (const field of fields(s.active)) {
        const value = clean(field, own(previous, field.name) ? previous[field.name] : field.default);
        const kind = field.kind === 'combo' ? 'combo' : field.kind === 'bool' ? 'toggle' : 'number';
        const options = field.kind === 'combo' ? {values: [...field.values]} : field.kind === 'bool' ? {} : {
            min: field.min, max: field.max, step: field.step * 10, step2: field.step,
            precision: field.precision, round: false,
        };
        const owner = s.active;
        let w;
        w = add(node, s, kind, field.name, value, v => {
            if (s.active !== owner || !s.controls.some(([, control]) => control === w)) return;
            w.value = clean(field, v);
            activeValues(s);
            node.graph?.change?.();
        }, options);
        if (field.tooltip) w.tooltip = field.tooltip;
        s.controls.push([field, w]);
    }
    if (s.controls.length) {
        const owner = s.active;
        let button;
        button = styleReset(add(node, s, 'button', 'Reset to Defaults', null, () => {
            if (s.active !== owner || !s.dynamic.includes(button)) return;
            button.clicked = false;
            for (const [field, widget] of s.controls) widget.value = field.default;
            activeValues(s);
            node.graph?.change?.();
            node.setDirtyCanvas?.(true, true);
        }));
    }
    activeValues(s);
    resize(node, before);
}
export function setup(node) {
    if (state.has(node)) return state.get(node);
    const selector = node.widgets?.find(w => w.name === 'sampler_name');
    const storage = node.widgets?.find(w => w.name === 'settings_json');
    if (!selector || !storage) return;
    // Remain serializable in both Workflow and API; hidden only visually.
    storage.hidden = true;
    storage.computeSize = () => [0, -4];
    storage.computeLayoutSize = () => ({minHeight: 0, maxHeight: 0, minWidth: 0});
    storage.draw = () => {};
    const s = {node, selector, storage, bank: read(storage.value), dynamic: [], controls: [], active: null};
    state.set(node, s);
    const original = selector.callback;
    selector.callback = function(value, ...args) {
        const before = [...node.size];
        activeValues(s);
        const result = original?.call(this, value, ...args);
        selector.value = value;
        rebuild(node, s, before);
        node.graph?.change?.();
        return result;
    };
    storage.serializeValue = () => { activeValues(s); return storage.value; };
    rebuild(node, s);
    return s;
}
export function restore(node, info) {
    const s = state.get(node) ?? setup(node);
    if (!s) return;
    // LiteGraph already applied saved base widget values. Read them, not stale UI controls.
    const before = Array.isArray(info?.size) ? [...info.size] : [...node.size];
    // Prefer the serialized base values over any transient frontend cache.
    const saved = info?.widgets_values;
    if (Array.isArray(saved)) {
        if (typeof saved[0] === 'string') s.selector.value = saved[0];
        if (typeof saved[1] === 'string') s.storage.value = saved[1];
    }
    s.bank = read(s.storage.value);
    // Remove obsolete MODEL socket if an older Workflow restores it.
    const modelIndex = node.inputs?.findIndex(i => i.name === "model") ?? -1;
    if (modelIndex >= 0) node.removeInput?.(modelIndex);
    rebuild(node, s, before);
}
export function persist(node, data) {
    const s = state.get(node);
    if (!s) return;
    activeValues(s);
    // Keep only the stable backend widgets; older frontends may serialize UI widgets anyway.
    data.widgets_values = [s.selector.value, s.storage.value];
}

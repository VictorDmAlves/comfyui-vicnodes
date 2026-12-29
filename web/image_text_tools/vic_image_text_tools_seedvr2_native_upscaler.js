import { app } from "../../../scripts/app.js";

const CLASS = "VIC_ImageTextTools_SeedVR2NativeUpscaler";
const GROUPS = [
    { selector: "resolution_mode", names: ["upscale_factor"], active: value => value === "Multiplier" },
    { selector: "resolution_mode", names: ["target_resolution"], active: value => value === "Target Short Edge" || value === "Target Long Edge" },
    { selector: "vae_profile", names: [
        "encode_tiled", "encode_tile_size", "encode_tile_overlap",
        "decode_tiled", "decode_tile_size", "decode_tile_overlap",
    ], active: value => value === "Custom" },
    { selector: "show_advanced", names: [
        "steps", "cfg", "sampler_name", "scheduler", "denoise",
    ], active: value => value === true },
];

const layouts = new WeakMap();
function isNativeUpscaler(node) {
    return node?.comfyClass === CLASS || node?.type === CLASS ||
        node?.constructor?.comfyClass === CLASS;
}
function state(node) {
    if (!layouts.has(node)) layouts.set(node, { wrapped: new WeakSet(), initialized: false, configuring: false });
    return layouts.get(node);
}
function widget(node, name) {
    return node.widgets?.find(item => item.name === name);
}
function linked(node, name) {
    return node.inputs?.some(input =>
        (input.name === name || input.widget?.name === name) && input.link != null);
}
function converted(item) {
    return String(item?.type ?? "").startsWith("converted-widget");
}
function dimensions(size) {
    return size && Number.isFinite(size[0]) && Number.isFinite(size[1])
        ? [size[0], size[1]] : null;
}
function minimumHeight(node) {
    const size = node.computeSize?.();
    return Number.isFinite(size?.[1]) ? size[1] : null;
}
function geometry(node, size = node.size) {
    // Capture the actual size before computeSize or a native callback can change it.
    const current = dimensions(size);
    return current ? { size: current, height: minimumHeight(node) } : null;
}

function refresh(node, mode = "delta", baseline = null) {
    const s = state(node);
    const updates = [];
    for (const group of GROUPS) {
        const selector = widget(node, group.selector);
        // A linked selector is resolved at execution, so don't guess its value.
        const active = !selector || converted(selector) || linked(node, group.selector) ||
            group.active(selector.value);
        if (selector && !s.wrapped.has(selector)) {
            s.wrapped.add(selector);
            const previous = selector.callback;
            selector.callback = function (...args) {
                if (s.configuring) return previous?.apply(this, args);
                const before = geometry(node);
                const result = previous?.apply(this, args);
                refresh(node, "delta", before);
                return result;
            };
        }
        for (const name of group.names) {
            const item = widget(node, name);
            if (!item || converted(item)) continue;
            // Never remove or reorder widgets, change values, or disconnect sockets.
            const hidden = !active && !linked(node, name);
            if (Boolean(item.hidden) !== hidden) updates.push([item, hidden]);
        }
    }
    if (!updates.length && mode === "delta" && !baseline) return;
    const before = baseline ?? geometry(node);
    for (const [item, hidden] of updates) item.hidden = hidden;
    const after = minimumHeight(node);
    let resized = false;
    if (before && node.setSize) {
        const [width, currentHeight] = before.size;
        let height = currentHeight;
        if (after != null) {
            if (mode === "fit") height = after;
            else if (mode === "restore") height = Math.max(currentHeight, after);
            else if (before.height != null && after !== before.height) {
                // Change only the lower edge; retain any manual extra height.
                height = after + Math.max(0, currentHeight - before.height);
            } else if (updates.length) height = Math.max(currentHeight, after);
        }
        // computeSize returns a preferred width, not the user's chosen width.
        // This also reverses resizing done by a chained native widget callback.
        if (width !== node.size?.[0] || height !== node.size?.[1]) {
            node.setSize([width, height]);
            resized = true;
        }
    }
    if (updates.length || resized) node.setDirtyCanvas?.(true, true);
}

function initialize(node) {
    const s = state(node);
    refresh(node, s.initialized ? "delta" : "fit");
    s.initialized = true;
}

app.registerExtension({
    name: "VicNodes.ImageTextTools.SeedVR2NativeUpscaler",
    async beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== CLASS) return;
        const created = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function (...args) {
            const result = created?.apply(this, args);
            initialize(this);
            return result;
        };
        const configured = nodeType.prototype.onConfigure;
        nodeType.prototype.onConfigure = function (...args) {
            const s = state(this);
            s.configuring = true;
            s.pendingInput = null;
            const savedSize = dimensions(args[0]?.size);
            let result;
            try { result = configured?.apply(this, args); }
            finally { s.configuring = false; }
            refresh(this, "restore", geometry(this, savedSize ?? this.size));
            return result;
        };
        // Input connection validation happens before the actual link change.
        // Remember the geometry for this synchronous operation only, so any
        // resize before onConnectionsChange cannot replace a manual width.
        const connectInput = nodeType.prototype.onConnectInput;
        nodeType.prototype.onConnectInput = function (slot, ...args) {
            const s = state(this);
            if (s.configuring) return connectInput ? connectInput.call(this, slot, ...args) : true;
            const before = geometry(this);
            const result = connectInput ? connectInput.call(this, slot, ...args) : true;
            if (result !== false && before) {
                const pending = { slot, before };
                s.pendingInput = pending;
                Promise.resolve().then(() => {
                    if (s.pendingInput === pending) s.pendingInput = null;
                });
            }
            return result;
        };
        const disconnectInput = nodeType.prototype.disconnectInput;
        if (typeof disconnectInput === "function") {
            nodeType.prototype.disconnectInput = function (...args) {
                const s = state(this);
                if (s.configuring) return disconnectInput.apply(this, args);
                const before = geometry(this);
                const result = disconnectInput.apply(this, args);
                refresh(this, "delta", before);
                return result;
            };
        }
        const connected = nodeType.prototype.onConnectionsChange;
        nodeType.prototype.onConnectionsChange = function (...args) {
            const s = state(this);
            if (s.configuring) return connected?.apply(this, args);
            // LiteGraph's input connection event uses direction 1 and slot index.
            const pending = args[0] === 1 && args[1] === s.pendingInput?.slot
                ? s.pendingInput : null;
            if (pending) s.pendingInput = null;
            const before = pending?.before ?? geometry(this);
            const result = connected?.apply(this, args);
            refresh(this, "delta", before);
            return result;
        };
    },
    nodeCreated(node) {
        if (isNativeUpscaler(node)) initialize(node);
    },
    afterConfigureGraph() {
        const nodes = app.graph?._nodes ?? app.graph?.nodes ?? [];
        for (const node of (nodes instanceof Map ? nodes.values() : nodes)) {
            if (isNativeUpscaler(node)) refresh(node, "restore");
        }
    },
});

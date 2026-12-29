import { app } from "../../../scripts/app.js";

const CLASS = "VIC_ImageTextTools_SeedVR2NativeAdaptiveSettings";
const reports = new WeakMap();
const MAX_TEXT = 65000;

const CUSTOM_GROUPS = {
    preset: [
        "custom_upscale_factor", "custom_color_correction",
    ],
    vae_profile: [
        "encode_tiled", "encode_tile_size", "encode_tile_overlap",
        "decode_tiled", "decode_tile_size", "decode_tile_overlap",
    ],
};

const layoutState = new WeakMap();

function isAdaptiveNode(node) {
    return node?.comfyClass === CLASS || node?.type === CLASS ||
        node?.constructor?.comfyClass === CLASS;
}

function findWidget(node, name) {
    return node.widgets?.find(widget => widget.name === name);
}

function isConnected(node, name) {
    return node.inputs?.some(input =>
        (input.name === name || input.widget?.name === name) && input.link != null);
}

function isConverted(widget) {
    return String(widget?.type ?? "").startsWith("converted-widget");
}

function minimumSize(node) {
    if (!node.size || !node.setSize || !node.computeSize) return null;
    const size = node.computeSize();
    if (!size || !Number.isFinite(size[0]) || !Number.isFinite(size[1])) return null;
    return [Math.max(375, size[0]), Math.max(360, size[1])];
}

function getLayoutState(node) {
    if (!layoutState.has(node)) {
        layoutState.set(node, { wrapped: new WeakSet(), initialized: false, configuring: false });
    }
    return layoutState.get(node);
}

function refreshCustomWidgets(node, mode = "delta") {
    const state = getLayoutState(node);
    const updates = [];

    for (const [selector, names] of Object.entries(CUSTOM_GROUPS)) {
        const control = findWidget(node, selector);
        // A connected or converted selector may be determined only at execution.
        // Keep its controls accessible rather than guessing its effective value.
        const showGroup = !control || isConverted(control) ||
            isConnected(node, selector) || control.value === "Custom";

        if (control && !state.wrapped.has(control)) {
            state.wrapped.add(control);
            const previous = control.callback;
            control.callback = function (...args) {
                const result = previous?.apply(this, args);
                if (!state.configuring) refreshCustomWidgets(node);
                return result;
            };
        }

        for (const name of names) {
            const widget = findWidget(node, name);
            if (!widget || isConverted(widget)) continue;
            // Never remove widgets, modify their values or touch socket links.
            // Linked widgets are left to ComfyUI's native widget/input handling.
            const hidden = !showGroup && !isConnected(node, name);
            if (Boolean(widget.hidden) !== hidden) updates.push({ widget, hidden });
        }
    }

    if (!updates.length && mode === "delta") return;
    const before = minimumSize(node);
    const current = node.size ? Array.from(node.size) : null;

    for (const { widget, hidden } of updates) widget.hidden = hidden;

    const after = minimumSize(node);
    if (after && current) {
        let height = current[1];
        if (mode === "fit") {
            height = after[1];
        } else if (mode === "delta" && before) {
            // Preserve extra space allocated to the report while adding/removing rows.
            height += after[1] - before[1];
        } else if (mode === "restore") {
            // Older Workflows commonly saved the full, unfiltered automatic height.
            // Compact that default layout, but preserve other explicitly saved sizes.
            const hiddenWidgets = Object.values(CUSTOM_GROUPS).flat()
                .map(name => findWidget(node, name))
                .filter(widget => widget && widget.hidden && !isConverted(widget));
            if (hiddenWidgets.length) {
                for (const widget of hiddenWidgets) widget.hidden = false;
                let full;
                try { full = minimumSize(node); }
                finally {
                    for (const widget of hiddenWidgets) widget.hidden = true;
                    minimumSize(node); // Restore the compact layout after measuring.
                }
                if (full && full[1] > after[1] && Math.abs(height - full[1]) <= 4) {
                    height = after[1];
                }
            }
        }
        const width = Math.max(current[0], after[0]);
        height = Math.max(height, after[1]);
        if (width !== current[0] || height !== current[1]) node.setSize([width, height]);
    }
    if (updates.length) node.setDirtyCanvas?.(true, true);
}

function ensureReport(node) {
    if (reports.has(node)) return reports.get(node);
    const el = document.createElement("textarea");
    el.readOnly = true;
    el.spellcheck = false;
    el.placeholder = "Run the Workflow to analyze the image.";
    el.setAttribute("aria-label", "SeedVR2 analysis report, last execution");
    Object.assign(el.style, {
        width: "100%", height: "100%", minHeight: "120px",
        boxSizing: "border-box", resize: "none", padding: "7px",
        overflow: "auto", whiteSpace: "pre-wrap", overflowWrap: "anywhere",
        background: "var(--comfy-input-bg, #171c23)",
        color: "var(--input-text, #d9dde2)",
        border: "1px solid var(--border-color, #333)", borderRadius: "4px",
        fontFamily: "monospace", fontSize: "11px", userSelect: "text",
    });
    const widget = node.addDOMWidget("analysis_report", "vic_seedvr2_report", el, {
        serialize: false, hideOnZoom: true,
        getValue: () => el.value,
        setValue: () => {}, // Report is runtime-only, not a Workflow input.
        getMinHeight: () => 140,
    });
    reports.set(node, { el, widget });
    return reports.get(node);
}

function show(node, value) {
    const { el } = ensureReport(node);
    const raw = Array.isArray(value) ? value.filter(x => typeof x === "string").join("\n\n") : value;
    const text = typeof raw === "string" ? raw : "";
    el.value = text.length > MAX_TEXT ? text.slice(0, MAX_TEXT) + "\n[Report truncated]" : text;
    el.scrollTop = 0;
    node.setDirtyCanvas?.(true, true);
}

app.registerExtension({
    name: "VicNodes.ImageTextTools.SeedVR2AdaptiveSettings",
    async beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== CLASS) return;
        const created = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function (...args) {
            const result = created?.apply(this, args);
            ensureReport(this);
            const state = getLayoutState(this);
            refreshCustomWidgets(this, state.initialized ? "ensure" : "fit");
            state.initialized = true;
            return result;
        };
        const configured = nodeType.prototype.onConfigure;
        nodeType.prototype.onConfigure = function (...args) {
            const state = getLayoutState(this);
            state.configuring = true;
            let result;
            try { result = configured?.apply(this, args); }
            finally { state.configuring = false; }
            // A saved Workflow is not evidence that a previous analysis is still valid.
            show(this, "");
            refreshCustomWidgets(this, "restore");
            return result;
        };
        const connected = nodeType.prototype.onConnectionsChange;
        nodeType.prototype.onConnectionsChange = function (...args) {
            const result = connected?.apply(this, args);
            if (!getLayoutState(this).configuring) refreshCustomWidgets(this);
            return result;
        };
        const executed = nodeType.prototype.onExecuted;
        nodeType.prototype.onExecuted = function (message, ...args) {
            const result = executed?.call(this, message, ...args);
            show(this, message?.analysis);
            return result;
        };
    },
    nodeCreated(node) {
        if (!isAdaptiveNode(node)) return;
        ensureReport(node);
        const state = getLayoutState(node);
        refreshCustomWidgets(node, state.initialized ? "delta" : "fit");
        state.initialized = true;
    },
    afterConfigureGraph() {
        const nodes = app.graph?._nodes ?? app.graph?.nodes ?? [];
        for (const node of (nodes instanceof Map ? nodes.values() : nodes)) {
            if (isAdaptiveNode(node)) refreshCustomWidgets(node, "restore");
        }
    },
});

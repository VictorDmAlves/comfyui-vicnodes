import { app } from "../../../scripts/app.js";

const CLASS = "VIC_ImageTextTools_DisplayAny";
const KEY = "vic_display_text";
const widgets = new WeakMap();
const MAX_TEXT = 250000;

function ensureDisplay(node) {
    if (widgets.has(node)) return widgets.get(node);
    const element = document.createElement("textarea");
    element.readOnly = true;
    element.spellcheck = false;
    element.placeholder = "Run the Workflow to display a value.";
    element.setAttribute("aria-label", "Display Any output");
    Object.assign(element.style, {
        width: "100%", height: "100%", boxSizing: "border-box", resize: "none",
        padding: "6px", overflow: "auto", whiteSpace: "pre-wrap", overflowWrap: "anywhere",
        background: "var(--comfy-input-bg, #171c23)", color: "var(--input-text, #d9dde2)",
        border: "1px solid var(--border-color, #333)", borderRadius: "4px",
        fontFamily: "monospace", fontSize: "12px", userSelect: "text",
    });
    // The text is display-only, not a server input. Store it in node properties
    // so the last result can be restored from a saved classic Workflow.
    const widget = node.addDOMWidget("output", "vic_display_any", element, {
        serialize: false, hideOnZoom: true,
        getValue: () => element.value,
        setValue: value => { element.value = String(value ?? ""); },
    });
    widgets.set(node, { element, widget });
    return { element, widget };
}

function show(node, value) {
    const { element } = ensureDisplay(node);
    const text = String(value ?? "").slice(0, MAX_TEXT);
    element.value = text;
    element.scrollTop = 0;
    node.properties ??= {};
    node.properties[KEY] = text;
    node.setDirtyCanvas?.(true, true);
}

app.registerExtension({
    name: "VicNodes.ImageTextTools.DisplayAny",
    async beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== CLASS) return;
        const created = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function (...args) {
            const result = created?.apply(this, args);
            ensureDisplay(this);
            if (this.size && this.setSize) {
                this.setSize([Math.max(this.size[0], 300), Math.max(this.size[1], 190)]);
            }
            return result;
        };
        const configured = nodeType.prototype.onConfigure;
        nodeType.prototype.onConfigure = function (...args) {
            const result = configured?.apply(this, args);
            show(this, this.properties?.[KEY] ?? args[0]?.properties?.[KEY] ?? "");
            return result;
        };
        const executed = nodeType.prototype.onExecuted;
        nodeType.prototype.onExecuted = function (message, ...args) {
            const result = executed?.call(this, message, ...args);
            const data = message?.text;
            show(this, Array.isArray(data) ? data.flat(Infinity).join("\n\n") : data ?? "");
            return result;
        };
    },
});

import { app } from "../../../scripts/app.js";

const CLASS = "VIC_ImageTextTools_SeedVR2AdaptiveSettings";
const reports = new WeakMap();
const MAX_TEXT = 65000;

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
            if (this.size && this.setSize) {
                const minimum = this.computeSize?.() || this.size;
                this.setSize([Math.max(375, this.size[0], minimum[0]),
                    Math.max(360, this.size[1], minimum[1])]);
            }
            return result;
        };
        const configured = nodeType.prototype.onConfigure;
        nodeType.prototype.onConfigure = function (...args) {
            const result = configured?.apply(this, args);
            // A saved Workflow is not evidence that a previous analysis is still valid.
            show(this, "");
            return result;
        };
        const executed = nodeType.prototype.onExecuted;
        nodeType.prototype.onExecuted = function (message, ...args) {
            const result = executed?.call(this, message, ...args);
            show(this, message?.analysis);
            return result;
        };
    },
});

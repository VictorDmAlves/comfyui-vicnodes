import { app } from "../../../scripts/app.js";

const reference = { cfg: 1, sampler_name: "euler", scheduler: "simple", denoise: 1, mode: "Bravo Reference" };
const presets = {
    Fast: { ...reference, steps: 6 },
    Balanced: { ...reference, steps: 9 },
    Quality: { ...reference, steps: 10 },
    Refinement: { ...reference, steps: 8, denoise: 0.30, mode: "Adaptive Refinement" },
};
const installed = new WeakSet();
const hasPreset = value => Object.prototype.hasOwnProperty.call(presets, value);
const tracked = Object.keys(presets.Balanced);
app.registerExtension({
    name: "VicNodes.ZImageSmartSampler.Presets",
    async beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== "VicZImageSmartSampler") return;
        // v0.1.0 serialized widgets by position; restore the old slots after
        // LiteGraph configures them, inserting the new field after denoise.
        const previousConfigure = nodeType.prototype.onConfigure;
        nodeType.prototype.onConfigure = function (info, ...args) {
            const old = info?.widgets_values;
            if (Array.isArray(old)) {
                let values = [...old];
                if (old.length === 15 &&
                    ["Bravo Reference", "Native Reference", "Adaptive Refinement"].includes(old[8])) {
                    values.splice(8, 0, "full_size");
                }
                if (values.length === 16 &&
                    ["Bravo Reference", "Native Reference", "Adaptive Refinement", "Stage Weighted", "Smooth Warp"].includes(values[9]) &&
                    typeof values[15] === "boolean" &&
                    ["256px", "512px", "full_size"].includes(values[8])) {
                    values.push("off");
                }
                if (values.length !== old.length) {
                    info = { ...info, widgets_values: values };
                    if (this.widgets?.length === values.length) {
                        this.widgets.forEach((w, i) => { w.value = values[i]; });
                    }
                }
            }
            return previousConfigure?.call(this, info, ...args);
        };
        const previous = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function (...args) {
            const ret = previous?.apply(this, args);
            const node = this;
            const find = name => node.widgets?.find(w => w.name === name);
            const preset = find("preset");
            if (!preset || installed.has(node)) return ret;
            installed.add(node);
            let applying = false;
            const original = preset.callback;
            preset.callback = function (value, ...rest) {
                const result = original?.call(this, value, ...rest);
                if (!hasPreset(value) || applying) return result;
                applying = true;
                try {
                    for (const [name, val] of Object.entries(presets[value])) {
                        const w = find(name);
                        if (!w) continue;
                        w.value = val;
                        w.callback?.call(w, val);
                    }
                    node.setDirtyCanvas?.(true, true);
                } finally { applying = false; }
                return result;
            };
            for (const name of tracked) {
                const w = find(name);
                if (!w) continue;
                const prior = w.callback;
                w.callback = function (value, ...rest) {
                    const result = prior?.call(this, value, ...rest);
                    if (!applying && hasPreset(preset.value) && value !== presets[preset.value][name]) {
                        preset.value = "Custom";
                        node.setDirtyCanvas?.(true, true);
                    }
                    return result;
                };
            }
            return ret;
        };
    },
});

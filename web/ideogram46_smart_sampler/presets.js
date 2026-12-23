import { app } from "/scripts/app.js";

const ID = "VicIdeogram46SmartSampler";
const BASE = {cfg: 1, sampler_name: "euler", scheduler: "ideogram_4.6", mu: 1.25, std: 2.25, alpha: 0.25, mode: "Native", sigma_strength: 0.5};
const PRESETS = {"Native 12": 12, "Fast 8": 8, "Extended 16": 16};
// Legacy LiteGraph widgets are serialized positionally. Remove the retired
// debug slot before the frontend restores values, without shifting mode/strength.
// Drop the two retired reference widgets only for recognized legacy layouts.
function migrateLegacyWidgets(info) {
    if (!Array.isArray(info?.widgets_values)) return info;
    const values = [...info.widgets_values];
    const sigmaModes = ["Native", "Stage Weighted", "Smooth Warp", "Composition Focus", "Typography Focus"];
    const legacyModes = [...sigmaModes, "Adaptive Refinement"];
    const referenceModes = ["Native", "Attention Baseline", "Constant", "Early Focus", "Late Focus", "Balanced"];
    const toggle = v => v === "enable" || v === "disable";
    const strength = v => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1;
    // Only migrate complete, recognizable positional layouts. Converted
    // widgets may be null; leave ambiguous layouts untouched.
    const prefix = typeof values[2] === "string" && toggle(values[11]);
    if (!prefix) return info;
    if ((values.length === 15 || values.length === 17) && toggle(values[12]) &&
        legacyModes.includes(values[13]) && strength(values[14]) &&
        (values.length === 15 || (referenceModes.includes(values[15]) && strength(values[16])))) {
        values.splice(12, 1);
    }
    if (!((values.length === 14 || values.length === 16) && legacyModes.includes(values[12]) && strength(values[13]) &&
        (values.length === 14 || (referenceModes.includes(values[14]) && strength(values[15]))))) return info;
    const oldPresets = {"Fast 8 (Experimental)": "Fast 8", "Balanced 16 (Experimental)": "Extended 16", "Quality 20 (Experimental)": "Custom"};
    if (Object.hasOwn(oldPresets, values[2])) values[2] = oldPresets[values[2]];
    if (values[12] === "Adaptive Refinement") {
        values[12] = "Native";
        console.warn("[VicNodes] Ideogram 4.6: retired Adaptive Refinement migrated to Native.");
    }
    if (values.length === 16 && sigmaModes.includes(values[12]) &&
        typeof values[13] === "number" && referenceModes.includes(values[14]) &&
        typeof values[15] === "number") {
        if (values[14] !== "Native") console.warn("[VicNodes] Ideogram 4.6: retired Reference Scheduling migrated to native reference attention.");
        values.splice(14, 2);
    }
    return {...info, widgets_values: values};
}
app.registerExtension({
    name: "VicNodes.Ideogram46SmartSampler.Presets",
    async beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== ID) return;
        const configure = nodeType.prototype.configure;
        if (typeof configure === "function") {
            nodeType.prototype.configure = function (info, ...args) {
                return configure.call(this, migrateLegacyWidgets(info), ...args);
            };
        }
        const original = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function (...args) {
            const result = original?.apply(this, args);
            const find = name => this.widgets?.find(w => w.name === name);
            const preset = find("preset");
            if (!preset) return result;
            let applying = false;
            const setPreset = preset.callback;
            preset.callback = (value, ...rest) => {
                setPreset?.call(preset, value, ...rest);
                if (!Object.hasOwn(PRESETS, value)) return;
                applying = true;
                try {
                    for (const [key, v] of Object.entries({...BASE, steps: PRESETS[value]})) {
                        const w = find(key);
                        if (w) { w.value = v; w.callback?.(v); }
                    }
                } finally { applying = false; }
                this.setDirtyCanvas?.(true, true);
            };
            for (const key of [...Object.keys(BASE), "steps"]) {
                const w = find(key);
                if (!w) continue;
                const cb = w.callback;
                w.callback = (value, ...rest) => {
                    cb?.call(w, value, ...rest);
                    if (!applying && preset.value !== "Custom") {
                        const expected = key === "steps" ? PRESETS[preset.value] : BASE[key];
                        if (value !== expected) preset.value = "Custom";
                    }
                };
            }
            return result;
        };
    }
});

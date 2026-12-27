import { app } from "../../../scripts/app.js";

const CLASS = "VIC_ImageTextTools_SmartPhotoFinish";
// Synchronized with PRESETS in smart_photo_finish.py. No network request.
const PRESETS = {
    "Natural Photo": {
        "blur_type": "Lens Softness",
        "blur_strength": 0.35,
        "detail_preservation": 0.8,
        "motion_angle": 0.0,
        "noise_type": "Sensor Noise",
        "noise_strength": 0.015,
        "grain_size": 1.0,
        "shadow_noise": 0.65,
        "color_noise": 0.1
    },
    "Amateur Smartphone": {
        "blur_type": "Adaptive Softness",
        "blur_strength": 0.55,
        "detail_preservation": 0.72,
        "motion_angle": 0.0,
        "noise_type": "Sensor Noise",
        "noise_strength": 0.022,
        "grain_size": 1.0,
        "shadow_noise": 0.75,
        "color_noise": 0.2
    },
    "Compact Camera": {
        "blur_type": "Lens Softness",
        "blur_strength": 0.65,
        "detail_preservation": 0.7,
        "motion_angle": 0.0,
        "noise_type": "Mixed Noise",
        "noise_strength": 0.024,
        "grain_size": 1.3,
        "shadow_noise": 0.7,
        "color_noise": 0.2
    },
    "Low Light": {
        "blur_type": "Lens Softness",
        "blur_strength": 0.45,
        "detail_preservation": 0.82,
        "motion_angle": 0.0,
        "noise_type": "High ISO Noise",
        "noise_strength": 0.025,
        "grain_size": 1.4,
        "shadow_noise": 0.85,
        "color_noise": 0.18
    },
    "Analog Film": {
        "blur_type": "Lens Softness",
        "blur_strength": 0.5,
        "detail_preservation": 0.7,
        "motion_angle": 0.0,
        "noise_type": "Film Grain",
        "noise_strength": 0.026,
        "grain_size": 1.6,
        "shadow_noise": 0.4,
        "color_noise": 0.08
    },
    "Editorial Photo": {
        "blur_type": "Lens Softness",
        "blur_strength": 0.25,
        "detail_preservation": 0.92,
        "motion_angle": 0.0,
        "noise_type": "Film Grain",
        "noise_strength": 0.012,
        "grain_size": 1.2,
        "shadow_noise": 0.3,
        "color_noise": 0.04
    },
    "Subtle Realism": {
        "blur_type": "Adaptive Softness",
        "blur_strength": 0.25,
        "detail_preservation": 0.9,
        "motion_angle": 0.0,
        "noise_type": "Sensor Noise",
        "noise_strength": 0.008,
        "grain_size": 1.0,
        "shadow_noise": 0.5,
        "color_noise": 0.05
    },
    "Upscale Finish": {
        "blur_type": "Adaptive Softness",
        "blur_strength": 0.35,
        "detail_preservation": 0.86,
        "motion_angle": 0.0,
        "noise_type": "Film Grain",
        "noise_strength": 0.014,
        "grain_size": 1.15,
        "shadow_noise": 0.45,
        "color_noise": 0.07
    }
};
const EFFECT_KEYS = Object.keys(PRESETS["Natural Photo"]);
const installed = new WeakSet();

function isFinish(node) {
    return node?.comfyClass === CLASS || node?.type === CLASS ||
        node?.constructor?.comfyClass === CLASS;
}

function install(node) {
    if (!isFinish(node) || installed.has(node)) return;
    const get = name => node.widgets?.find(w => w.name === name);
    const preset = get("preset");
    if (!preset) return; // Widgets may not yet exist; nodeCreated retries.
    installed.add(node);
    let updating = false;
    let configuring = false;
    const configure = node.onConfigure;
    node.onConfigure = function (...args) {
        configuring = true;
        try { return configure?.apply(this, args); }
        finally { configuring = false; }
    };
    const notify = () => node.setDirtyCanvas?.(true, true);

    // Apply only on user selection, never when a Workflow is loaded.
    // Stored Custom values must round-trip without being replaced.
    const onPreset = preset.callback;
    preset.callback = function (value, ...args) {
        const result = onPreset?.call(this, value, ...args);
        if (configuring || updating || !Object.hasOwn(PRESETS, value)) return result;
        updating = true;
        try {
            for (const key of EFFECT_KEYS) {
                const w = get(key);
                if (w) w.value = PRESETS[value][key];
            }
            notify();
        } finally { updating = false; }
        return result;
    };

    for (const key of EFFECT_KEYS) {
        const w = get(key);
        if (!w) continue;
        const previous = w.callback;
        w.callback = function (...args) {
            const result = previous?.apply(this, args);
            const current = args.length ? args[0] : w.value;
            if (!updating && !configuring && Object.hasOwn(PRESETS, preset.value) &&
                current !== PRESETS[preset.value][key]) {
                preset.value = "Custom";
                notify();
            }
            return result;
        };
    }
}

app.registerExtension({
    name: "VicNodes.ImageTextTools.SmartPhotoFinish",
    async beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== CLASS) return;
        const old = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function (...args) {
            const result = old?.apply(this, args);
            install(this);
            return result;
        };
    },
    nodeCreated(node) { install(node); },
    afterConfigureGraph() {
        const nodes = app.graph?._nodes ?? app.graph?.nodes ?? [];
        for (const node of (nodes instanceof Map ? nodes.values() : nodes)) install(node);
    },
});

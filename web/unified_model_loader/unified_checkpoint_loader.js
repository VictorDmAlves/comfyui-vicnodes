import { app } from "../../../scripts/app.js";
import { installLoRAStrengthPairs, migrateLegacyLoRAStrengths } from "./lora_strength_row.js";

// A separate extension keeps the original Diffusion loader's UI untouched.
const NODE_ID = "VicUnifiedCheckpointLoader";

function widget(node, name) {
    return node.widgets?.find((w) => w.name === name);
}

function setWidgetHidden(node, name, hidden) {
    const w = widget(node, name);
    if (!w) return;
    if (!w._unifiedCheckpointOriginal) {
        w._unifiedCheckpointOriginal = {
            hidden: !!w.hidden,
            optionsHidden: !!w.options?.hidden,
            computeSize: w.computeSize,
        };
    }
    const original = w._unifiedCheckpointOriginal;
    w.hidden = hidden || original.hidden;
    w.options ??= {};
    w.options.hidden = hidden || original.optionsHidden;
    w.computeSize = hidden ? () => [0, -4] : original.computeSize;
}

function refresh(node) {
    const mode = widget(node, "clip_mode")?.value ?? "Checkpoint";
    const isSingle = mode === "Single";
    const isDual = mode === "Dual";
    const externalVae = widget(node, "vae_mode")?.value === "External";

    setWidgetHidden(node, "clip_name_1", !(isSingle || isDual));
    setWidgetHidden(node, "clip_name_2", !isDual);
    setWidgetHidden(node, "clip_type_single", !isSingle);
    setWidgetHidden(node, "clip_type_dual", !isDual);
    setWidgetHidden(node, "clip_device", !(isSingle || isDual));
    setWidgetHidden(node, "vae_name", !externalVae);

    // Do not resize the node automatically. Manual dimensions are serialized
    // by ComfyUI, and changing them during onConfigure breaks that behavior.
    node.setDirtyCanvas?.(true, true);
}

app.registerExtension({
    name: "VicNodes.UnifiedCheckpointLoader",
    nodeCreated(node) {
        if (node.comfyClass !== NODE_ID && node.type !== NODE_ID) return;
        for (const name of ["clip_mode", "vae_mode"]) {
            const w = widget(node, name);
            if (!w || w._unifiedCheckpointWrapped) continue;
            w._unifiedCheckpointWrapped = true;
            const previous = w.callback;
            w.callback = function (...args) {
                const result = previous?.apply(this, args);
                refresh(node);
                return result;
            };
        }
        installLoRAStrengthPairs(node);
        const oldConfigure = node.onConfigure;
        node.onConfigure = function (...args) {
            const result = oldConfigure?.apply(this, args);
            installLoRAStrengthPairs(this);
            migrateLegacyLoRAStrengths(this, args[0]);
            queueMicrotask(() => refresh(this));
            return result;
        };
        refresh(node);
    },
});

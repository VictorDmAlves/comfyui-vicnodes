import { app } from "../../../scripts/app.js";

// Native FLOAT widgets remain the source of truth for prompt execution and
// Workflow serialization. This Canvas-only row is a display/editor for them.
// `strength_XX` keeps the historical MODEL value and position; the four new
// `strength_clip_XX` inputs are appended at the end of the Python schema.

const ROW_HEIGHT = 24;
const MARGIN = 15;
const GAP = 7;

function getWidget(node, name) {
    return node.widgets?.find((w) => w.name === name);
}

function hideNativeValue(w) {
    if (!w || w._vicStrengthPairHidden) return;
    w._vicStrengthPairHidden = true;
    w.hidden = true;
    w.options ??= {};
    w.options.hidden = true;
    // Do not set w.serialize or w.options.serialize: it must continue to be
    // saved to Workflows and sent to the backend, even while hidden in Canvas.
    w.computeSize = () => [0, -4];
}

function readNumber(w) {
    const value = Number(w?.value);
    return Number.isFinite(value) ? value : 1;
}

function clampToNativeLimits(w, value) {
    if (!Number.isFinite(value)) return null;
    const opts = w.options ?? {};
    const min = Number.isFinite(Number(opts.min)) && opts.min != null
        ? Number(opts.min) : -Infinity;
    const max = Number.isFinite(Number(opts.max)) && opts.max != null
        ? Number(opts.max) : Infinity;
    return Math.max(min, Math.min(max, value));
}

function updateValue(w, value, node) {
    const next = clampToNativeLimits(w, value);
    if (next === null) return;
    w.value = Math.round(next * 10000) / 10000;
    w.callback?.(w.value, app.canvas, node);
    node.setDirtyCanvas?.(true, true);
    app.graph?.change?.();
}

function drawControl(ctx, x, y, width, height, label, amount) {
    ctx.beginPath();
    if (typeof ctx.roundRect === "function") {
        ctx.roundRect(x, y + 1, width, height - 2, 9);
    } else {
        ctx.rect(x, y + 1, width, height - 2);
    }
    ctx.fillStyle = "#171c23";
    ctx.fill();
    ctx.strokeStyle = "#48525d";
    ctx.lineWidth = 1;
    ctx.stroke();

    // Subtle arrow affordances like native ComfyUI numeric widgets.
    ctx.fillStyle = "#98a5b3";
    ctx.beginPath();
    ctx.moveTo(x + 7, y + height / 2);
    ctx.lineTo(x + 12, y + height / 2 - 4);
    ctx.lineTo(x + 12, y + height / 2 + 4);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x + width - 7, y + height / 2);
    ctx.lineTo(x + width - 12, y + height / 2 - 4);
    ctx.lineTo(x + width - 12, y + height / 2 + 4);
    ctx.closePath();
    ctx.fill();

    const compact = width < 95;
    ctx.font = "11px Arial";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#9ca5af";
    ctx.textAlign = "left";
    ctx.fillText(compact ? (label === "model" ? "m" : "c") : label,
        x + 17, y + height / 2);
    ctx.fillStyle = "#e1e5ea";
    ctx.textAlign = "right";
    ctx.fillText(amount.toFixed(2), x + width - 17, y + height / 2);
}

function createPairRow(node, suffix, modelWidget, clipWidget) {
    const row = {
        type: "custom",
        name: `vic_strength_pair_${suffix}`,
        value: null,
        serialize: false, // Workflow: no extra positional widgets_values slot.
        options: { serialize: false, hideInPanel: true }, // API: no extra input.
        computeSize(width) { return [width, ROW_HEIGHT]; },
        draw(ctx, _node, width, y, height) {
            const innerWidth = Math.max(0, width - MARGIN * 2);
            const half = (innerWidth - GAP) / 2;
            if (half <= 0) return;
            ctx.save();
            drawControl(ctx, MARGIN, y, half, height, "model", readNumber(modelWidget));
            drawControl(ctx, MARGIN + half + GAP, y, half, height,
                "clip", readNumber(clipWidget));
            ctx.restore();
        },
        mouse(event, pos, sourceNode) {
            if (event.type !== "pointerdown" && event.type !== "mousedown") return false;
            if (event.button !== undefined && event.button !== 0) return false;
            const nodeWidth = sourceNode.size?.[0] ?? 240;
            const innerWidth = nodeWidth - MARGIN * 2;
            const half = (innerWidth - GAP) / 2;
            if (half <= 0) return false;
            const isModel = pos[0] < nodeWidth / 2;
            const target = isModel ? modelWidget : clipWidget;
            const left = isModel ? MARGIN : MARGIN + half + GAP;
            const relativeX = pos[0] - left;
            if (relativeX < 0 || relativeX > half) return false;

            // Left/right arrow regions offer quick changes, while the centre
            // opens the familiar ComfyUI numeric editor for precise values.
            if (relativeX < 15 || relativeX > half - 15) {
                const step = Number(target.options?.step) || 0.05;
                updateValue(target, readNumber(target) + (relativeX < 15 ? -step : step), sourceNode);
            } else {
                app.canvas?.prompt?.(
                    `${isModel ? "MODEL" : "CLIP"} strength (LoRA ${suffix})`,
                    String(readNumber(target)),
                    (raw) => {
                        const amount = Number.parseFloat(String(raw).replace(",", "."));
                        if (Number.isFinite(amount)) updateValue(target, amount, sourceNode);
                    },
                    event
                );
            }
            return true;
        },
    };
    return row;
}

export function installLoRAStrengthPairs(node) {
    if (node._vicLoRAStrengthPairsInstalled) return;
    if (!node.widgets) return;
    let count = 0;
    for (let i = 1; i <= 4; i++) {
        const suffix = String(i).padStart(2, "0");
        const selector = getWidget(node, `lora_${suffix}`);
        const model = getWidget(node, `strength_${suffix}`);
        const clip = getWidget(node, `strength_clip_${suffix}`);
        if (!selector || !model || !clip) continue;
        hideNativeValue(model);
        hideNativeValue(clip);
        const row = createPairRow(node, suffix, model, clip);
        const selectorIndex = node.widgets.indexOf(selector);
        node.widgets.splice(selectorIndex + 1, 0, row);
        count++;
    }
    if (count === 4) node._vicLoRAStrengthPairsInstalled = true;
}

// v1.1.0 stored 17 positional widget values. On loading an old Workflow,
// copy each old single-strength value to its new CLIP strength so that the
// pre-update effective patch strength is preserved. This never runs on new
// Workflows that already save all four separate CLIP values.
export function migrateLegacyLoRAStrengths(node, saved) {
    const values = saved?.widgets_values;
    const isOldArray = Array.isArray(values) && values.length <= 17;
    const isOldMap = values && !Array.isArray(values) && typeof values === "object" &&
        !Object.keys(values).some((key) => key.startsWith("strength_clip_"));
    if (!isOldArray && !isOldMap) return;
    for (let i = 1; i <= 4; i++) {
        const suffix = String(i).padStart(2, "0");
        const model = getWidget(node, `strength_${suffix}`);
        const clip = getWidget(node, `strength_clip_${suffix}`);
        if (model && clip) clip.value = model.value;
    }
    node.setDirtyCanvas?.(true, true);
}

/**
 * Load Multi Image Encoded v1.2.1
 * Same compact controls, upload, mask editor and preview as Load Multi Image,
 * with an independent per-slot IMAGE, MASK, LATENT output triple.
 */
import { app, ComfyApp } from "../../../scripts/app.js";
import { api } from "../../../scripts/api.js";

const CLASS_NAME = "MultiImageLoaderVAEV1";
const EMPTY = "(none)";
const BASE_TITLE = "Load Multi Image Encoded";
const PREVIEW_MARGIN = 12;
const PREVIEW_MIN_HEIGHT = 220; // 192 px of preview plus 28 px footer
const PREVIEW_FOOTER_HEIGHT = 28;
const IMAGE_FILE_EXTENSIONS = /\.(?:png|jpe?g|webp|bmp|gif|tiff?)$/i;
const IMAGE_MIME_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/bmp", "image/gif", "image/tiff"]);


function selected(value) {
    return typeof value === "string" && value.trim() !== "" && value !== EMPTY;
}

function uiState(node) {
    return node.__mimg;
}

function isSupportedImageFile(file) {
    if (!file) return false;
    return IMAGE_FILE_EXTENSIONS.test(String(file.name ?? "")) ||
        IMAGE_MIME_TYPES.has(String(file.type ?? "").toLowerCase());
}

// The ComfyUI frontend delegates canvas drops to a node ONLY when its
// onDragOver returns true. Use the native per-node hooks instead of global
// document listeners, so workflow drops elsewhere keep their normal behavior.
function containsDraggedImage(event) {
    const data = event?.dataTransfer;
    if (!data) return false;
    if (Array.from(data.files ?? []).some(isSupportedImageFile)) return true;
    return Array.from(data.items ?? []).some((item) =>
        item.kind === "file" && IMAGE_MIME_TYPES.has(String(item.type ?? "").toLowerCase()));
}

function markChanged(node) {
    node.setDirtyCanvas?.(true, true);
    node.graph?.setDirtyCanvas?.(true, true);
}

function getWidget(node, index) {
    return uiState(node)?.images?.[index] ?? null;
}

function setWidgetVisibility(widget, visible) {
    if (!widget) return;
    widget.hidden = !visible;
    widget.options ??= {};
    widget.options.hidden = !visible;
    // The computeSize override keeps older ComfyUI canvas renderers compact.
    // The hidden property covers current frontend widgets as well.
    widget.computeSize = visible ? widget.__mimgComputeSize : () => [0, -4];
    if (widget.element) widget.element.style.display = visible ? "" : "none";
    if (widget.inputEl) widget.inputEl.style.display = visible ? "" : "none";
}

function syncOutputs(node) {
    const state = uiState(node);
    if (!state) return;
    const types = ["IMAGE", "MASK", "LATENT"];
    const target = state.count * types.length;
    // Only remove trailing output triples: positions and connections of all
    // preceding ports remain stable within this new VAE node type.
    while ((node.outputs?.length ?? 0) > target) {
        node.removeOutput(node.outputs.length - 1);
    }
    while ((node.outputs?.length ?? 0) < target) {
        const position = node.outputs?.length ?? 0;
        const label = types[position % types.length];
        const number = Math.floor(position / types.length) + 1;
        node.addOutput(`${label} ${number}`, label);
    }
    (node.outputs ?? []).forEach((out, index) => {
        const label = types[index % types.length];
        out.name = `${label} ${Math.floor(index / types.length) + 1}`;
        out.type = label;
    });
}

// The full source is used for Open / Save / Copy (no webp preview conversion).
function imageViewPath(value, preview = false) {
    let path = value.replace(/\s+\[(?:input|output|temp)\]\s*$/i, "");
    const annotation = /\[(input|output|temp)\]\s*$/i.exec(value);
    const type = annotation ? annotation[1].toLowerCase() : "input";
    path = path.replace(/\\/g, "/");
    const slash = path.lastIndexOf("/");
    const filename = slash < 0 ? path : path.substring(slash + 1);
    const subfolder = slash < 0 ? "" : path.substring(0, slash);
    const params = new URLSearchParams({ filename, type, subfolder });
    if (preview) params.set("preview", "webp;80");
    return `/view?${params.toString()}`;
}

function previewUrl(value) {
    return api.apiURL(imageViewPath(value, true));
}

function isOverPreview(node, canvas) {
    const state = uiState(node);
    if (!state || node.flags?.collapsed) return false;
    const point = canvas?.graph_mouse;
    // Older frontends may not provide mouse coordinates to this menu hook.
    // In that case leave the image actions available on the node as a fallback.
    if (!point || !Number.isFinite(point[0]) || !Number.isFinite(point[1])) return true;
    const x = point[0] - node.pos[0];
    const y = point[1] - node.pos[1];
    return x >= PREVIEW_MARGIN && x <= node.size[0] - PREVIEW_MARGIN &&
        y >= state.previewTop && y < node.size[1] - PREVIEW_MARGIN - PREVIEW_FOOTER_HEIGHT;
}

function imageBasename(value) {
    const name = value.replace(/\s+\[(?:input|output|temp)\]\s*$/i, "").replace(/\\/g, "/");
    return name.split("/").pop() || "image.png";
}

function openSourceImage(filename) {
    window.open(api.apiURL(imageViewPath(filename)), "_blank", "noopener,noreferrer");
}

function saveSourceImage(filename) {
    const link = document.createElement("a");
    link.href = api.apiURL(imageViewPath(filename));
    link.download = imageBasename(filename);
    link.style.display = "none";
    document.body.appendChild(link);
    try { link.click(); } finally { link.remove(); }
}

async function copySourceImage(filename) {
    try {
        if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") {
            throw new Error("Browser clipboard image support is unavailable.");
        }
        // Convert the original source to PNG: ClipboardItem accepts image/png
        // on Chromium/Edge even when the uploaded file is JPEG or WEBP.
        const response = await api.fetchApi(imageViewPath(filename));
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const bitmap = await createImageBitmap(await response.blob());
        let png;
        try {
            const canvas = document.createElement("canvas");
            canvas.width = bitmap.width;
            canvas.height = bitmap.height;
            const ctx = canvas.getContext("2d");
            if (!ctx) throw new Error("Canvas 2D context unavailable.");
            ctx.drawImage(bitmap, 0, 0);
            png = await new Promise((resolve, reject) => canvas.toBlob(
                (blob) => blob ? resolve(blob) : reject(new Error("Cannot encode PNG.")), "image/png"));
        } finally {
            bitmap.close?.();
        }
        await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
    } catch (error) {
        console.error("[MIMG] Could not copy image", error);
        window.alert(`Load Multi Image Encoded: could not copy image. ${error?.message ?? error}`);
    }
}

/**
 * Open the *native* ComfyUI Mask Editor on a lightweight image-node adapter.
 *
 * The built-in editor requires a single `image` widget, a preview and a
 * writable source node. This loader has `image_1`...`image_N` instead. Never
 * attach `node.imgs` or an `image` widget to the visible multi-image node:
 * doing so would reintroduce the lost context menu from v1.0.0 and could send
 * edits to the wrong slot.
 *
 * A private adapter exposes only the selected slot. On Save, the native editor
 * uploads a painted/masked PNG and writes the image widget. Our setter stores
 * that filename in exactly the captured source slot. The existing Python
 * LoadImage implementation reads PNG alpha as the MASK output, just as on
 * ComfyUI's standard Load Image node. No separate in-memory masks are needed.
 *
 * The public Mask Editor command targets a selected real canvas node, not this
 * slot-specific adapter. Retain the currently working, deprecated clipspace
 * compatibility entry point until a public targeted-node API is available.
 */
function makeMaskEditorAdapter(node, index, originalFilename) {
    const record = imageViewPath(originalFilename);
    const params = new URLSearchParams(record.split("?")[1] || "");
    const baseFilename = params.get("filename") || imageBasename(originalFilename);
    const subfolder = params.get("subfolder") || "";
    const type = params.get("type") || "input";
    const adapter = {
        id: `mimg-mask-editor-${node.id}-${index + 1}`,
        type: "LoadImage",
        title: `Load Multi Image Encoded - Mask ${index + 1}`,
        graph: node.graph,
        properties: { image: originalFilename },
        images: [{ filename: baseFilename, subfolder, type }],
        // Required by native editor validation. This private object is never
        // a real LiteGraph node or part of the canvas rendering pipeline.
        imgs: [{ src: api.apiURL(record) }],
        previewMediaType: "image",
        setDirtyCanvas: (...args) => node.setDirtyCanvas?.(...args),
        onWidgetChanged: () => markChanged(node),
    };
    let editorValue = originalFilename;
    const imageWidget = {
        name: "image",
        type: "combo",
        options: {},
        get value() { return editorValue; },
        set value(value) {
            if (!selected(value)) return;
            editorValue = value;
            adapter.properties.image = value;
            // Saving must never reassign a mask to another slot, even if the
            // visible selected preview has changed while the editor was open.
            if (!uiState(node) || index >= uiState(node).count) return;
            const currentValue = getWidget(node, index)?.value;
            if (currentValue !== originalFilename && currentValue !== value) {
                console.warn("[MIMG] Mask edit target changed; not overwriting slot", index + 1);
                window.alert(`Load Multi Image Encoded: slot ${index + 1} changed while editing. Mask was saved to disk but not assigned to the slot.`);
                return;
            }
            updateFile(node, index, value);
        },
    };
    adapter.widgets = [imageWidget];
    adapter.getWidgetByName = (name) => name === "image" ? imageWidget : null;
    return adapter;
}

function openSlotMaskEditor(node, index, filename) {
    const state = uiState(node);
    if (!state || index < 0 || index >= state.count || !selected(filename)) return;
    // Menus can outlive the selected slot. Never target whichever slot happens
    // to be active when this callback is eventually executed.
    if (getWidget(node, index)?.value !== filename) {
        window.alert(`${BASE_TITLE}: the image changed after the menu opened. Open the menu again to edit its mask.`);
        return;
    }
    if (typeof ComfyApp?.open_maskeditor !== "function") {
        window.alert("Load Multi Image Encoded: the native Mask Editor is unavailable in this ComfyUI frontend.");
        return;
    }
    const adapter = makeMaskEditorAdapter(node, index, filename);
    const previous = ComfyApp.clipspace_return_node;
    try {
        // The frontend resolves the clipspace node synchronously when opening
        // the editor, then its own loader/saver retains the adapter directly.
        ComfyApp.clipspace_return_node = adapter;
        ComfyApp.open_maskeditor();
    } catch (error) {
        console.error("[MIMG] Could not open native Mask Editor", error);
        window.alert(`Load Multi Image Encoded: could not open Mask Editor. ${error?.message ?? error}`);
    } finally {
        // Do not leave an invisible adapter in the user's global clipspace.
        if (ComfyApp.clipspace_return_node === adapter) {
            ComfyApp.clipspace_return_node = previous ?? null;
        }
    }
}

// Return menu entries through ComfyUI's extension hook, not a prototype patch.
// Keep `node.imgs` unset: it previously broke the empty node's context menu.
function imageContextMenuItems(node, canvas) {
    const state = uiState(node);
    if (!state || !isOverPreview(node, canvas)) return [];
    const index = state.current;
    // Capture both the slot index and filename while the menu is created.
    const filename = getWidget(node, index)?.value;
    if (!selected(filename)) return [];
    return [
        { content: "Open Image", callback: () => openSourceImage(filename) },
        { content: "Save Image", callback: () => saveSourceImage(filename) },
        { content: "Copy Image", callback: () => { void copySourceImage(filename); } },
        { content: "Open in Mask Editor", callback: () => openSlotMaskEditor(node, index, filename) },
    ];
}

/**
 * Draw the selected input image inside this node, independently of the global
 * ComfyUI `node.imgs` preview mechanism. That global mechanism is also used by
 * unrelated extensions when constructing node context menus; advertising an
 * input-only thumbnail as `node.imgs` can cause those menu hooks to fail.
 * A purely drawn preview leaves LiteGraph's native right-click menu untouched.
 */
function drawPreview(node, ctx) {
    const state = uiState(node);
    if (!state || node.flags?.collapsed || !ctx) return;
    const x = PREVIEW_MARGIN;
    const y = state.previewTop;
    const width = Math.max(1, node.size[0] - PREVIEW_MARGIN * 2);
    const height = Math.max(1, node.size[1] - y - PREVIEW_MARGIN);
    const pictureHeight = Math.max(1, height - PREVIEW_FOOTER_HEIGHT);
    const footerTop = y + pictureHeight;
    const name = getWidget(node, state.current)?.value;
    const dimensions = state.dimensions[state.current];
    const hasDimensions = dimensions?.filename === name &&
        dimensions.width > 0 && dimensions.height > 0;

    ctx.save();
    try {
        ctx.beginPath();
        ctx.rect(x, y, width, height);
        ctx.clip();
        ctx.fillStyle = "#171717";
        ctx.fillRect(x, y, width, height);

        const img = state.previewImage;
        if (img?.complete && img.naturalWidth > 0 && img.naturalHeight > 0) {
            const scale = Math.min(width / img.naturalWidth, pictureHeight / img.naturalHeight);
            const drawWidth = img.naturalWidth * scale;
            const drawHeight = img.naturalHeight * scale;
            ctx.drawImage(img, x + (width - drawWidth) / 2,
                y + (pictureHeight - drawHeight) / 2, drawWidth, drawHeight);
        } else {
            ctx.font = "13px sans-serif";
            ctx.fillStyle = "#aaaaaa";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(selected(name) ? "Loading preview..." : "Drop an image here",
                x + width / 2, y + pictureHeight / 2, Math.max(1, width - 16));
        }

        // The dimensions are from the image itself (not the on-canvas zoom).
        // Every slot keeps its own filename/dimensions to avoid stale readouts.
        ctx.fillStyle = "#282828";
        ctx.fillRect(x, footerTop, width, PREVIEW_FOOTER_HEIGHT);
        ctx.font = "12px sans-serif";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "#dddddd";
        ctx.textAlign = "left";
        ctx.fillText(`Image ${state.current + 1}/${state.count}`,
            x + 8, footerTop + PREVIEW_FOOTER_HEIGHT / 2, Math.max(1, width * 0.38));
        ctx.textAlign = "right";
        ctx.fillText(hasDimensions
            ? `${dimensions.width} × ${dimensions.height} px`
            : selected(name) ? "Reading size..." : "No image",
            x + width - 8, footerTop + PREVIEW_FOOTER_HEIGHT / 2,
            Math.max(1, width * 0.57));
    } finally {
        ctx.restore();
    }
}

function updatePreview(node) {
    const state = uiState(node);
    if (!state) return;
    const index = state.current;
    const name = getWidget(node, index)?.value;
    const nonce = ++state.previewRequest;

    state.previewImage = null;
    if (state.dimensions[index]?.filename !== name) state.dimensions[index] = null;
    markChanged(node);
    if (!selected(name)) return;

    const img = new Image();
    img.onload = () => {
        if (!uiState(node) || state.previewRequest !== nonce) return;
        state.previewImage = img;
        state.dimensions[index] = {
            filename: name, width: img.naturalWidth, height: img.naturalHeight,
        };
        markChanged(node);
    };
    img.onerror = () => {
        if (state.previewRequest !== nonce) return;
        state.previewImage = null;
        state.dimensions[index] = null;
        markChanged(node);
        console.warn("[MIMG] Could not preview image:", name);
    };
    img.src = previewUrl(name);
}

// Each paired row is one LiteGraph custom widget, so the two independent
// actions occupy only one widget height. We use native widget hit-testing and
// do not intercept node/global mouse events (right-click still opens the menu).
const PAIR_MARGIN = 12;
const PAIR_GAP = 6;
const PAIR_HEIGHT = 20;

function pairRects(width, y, height = PAIR_HEIGHT) {
    const innerWidth = Math.max(0, width - PAIR_MARGIN * 2 - PAIR_GAP);
    const half = innerWidth / 2;
    return [
        [PAIR_MARGIN, y, half, height],
        [PAIR_MARGIN + half + PAIR_GAP, y, half, height],
    ];
}

function addPairedButtons(node, name, left, right) {
    const widget = {
        type: "custom", name, value: "", y: 0,
        serialize: false, options: { serialize: false },
        // Report the minimum required width, not a stale widget layout width.
        // The actual controls always expand/shrink to the current node size.
        computeSize: () => [180, PAIR_HEIGHT],
        draw(ctx, currentNode, width, y, H) {
            // The renderer can pass a cached/preferred widget width that is
            // larger than the manually resized node. Match mouse hit-testing
            // and the node boundary using its current actual width instead.
            const actualWidth = currentNode.size?.[0] || width || 350;
            const rectangles = pairRects(actualWidth, y, Number.isFinite(H) ? H : PAIR_HEIGHT);
            const controls = [left, right];
            const state = uiState(currentNode);
            if (!state) return;
            ctx.save();
            try {
                ctx.font = "12px Arial, sans-serif";
                ctx.textAlign = "center";
                ctx.textBaseline = "middle";
                rectangles.forEach(([x, top, w, h], i) => {
                    const enabled = controls[i].enabled(state);
                    ctx.fillStyle = "#131820";
                    ctx.fillRect(x, top, w, h);
                    ctx.strokeStyle = enabled ? "#343b45" : "#272c33";
                    ctx.strokeRect(x + 0.5, top + 0.5, w - 1, h - 1);
                    ctx.fillStyle = enabled ? "#cbd0d9" : "#70747c";
                    ctx.fillText(controls[i].text(state), x + w / 2,
                        top + h / 2, Math.max(10, w - 8));
                });
            } finally {
                ctx.restore();
            }
        },
        mouse(event, localPos, currentNode) {
            // Only act on the left mouse button being pressed. Ignore releases,
            // movements and right-clicks, preserving native context menus.
            if (event?.type !== "pointerdown" && event?.type !== "mousedown") return false;
            if (event?.button != null && event.button !== 0) return false;
            const state = uiState(currentNode);
            if (!state) return false;
            const rects = pairRects(currentNode.size?.[0] || 350,
                Number.isFinite(widget.y) ? widget.y : 0);
            const [x, y] = localPos || [];
            const i = rects.findIndex(([rx, ry, rw, rh]) =>
                x >= rx && x <= rx + rw && y >= ry && y <= ry + rh);
            if (i < 0) return false;
            const control = i === 0 ? left : right;
            if (control.enabled(state)) control.action(currentNode);
            markChanged(currentNode);
            return true;
        },
    };
    node.addCustomWidget(widget);
    return widget;
}

// Use the *rendered* position of the last control to place the preview.
// node.computeSize() can count hidden backend image widgets on some ComfyUI
// frontend releases and leave a large blank band above an empty preview.
function lastControlBottom(node) {
    const control = uiState(node)?.upload; // Last widget in this version.
    if (!control) return null;
    const y = [control.y, control.last_y].find((value) =>
        Number.isFinite(value) && value > 0);
    if (!Number.isFinite(y)) return null;
    const measuredHeight = control.computedHeight;
    const height = Number.isFinite(measuredHeight) && measuredHeight >= 16 && measuredHeight <= 64
        ? measuredHeight : 20;
    return Math.ceil(y + height);
}

function previewPosition(node, computedMinHeight) {
    const bottom = lastControlBottom(node);
    if (bottom != null) return Math.max(80, bottom + 8);
    // Until the canvas lays out widgets the first time, keep the old safe
    // position. Once widget.y is available, the preview snaps to the controls.
    return Math.max(210, Math.ceil((computedMinHeight ?? 245) + 8));
}

// Layout positions are finalized by LiteGraph only after the node widgets are
// attached. Adjust on render when that final position first becomes available.
// Respect the saved/manual height exactly as in v1.0.5-v1.0.7.
function alignPreviewToControls(node) {
    const state = uiState(node);
    if (!state || node.flags?.collapsed) return;
    const bottom = lastControlBottom(node);
    if (bottom == null) return;
    const top = Math.max(80, bottom + 8);
    if (Math.abs(top - state.previewTop) <= 1) return;

    // Keep the preview anchored below the controls, but do not force any
    // node resize during normal interaction. This preserves the user's size
    // choice while navigating images, uploading files or adding/removing slots.
    state.previewTop = top;
    state.autoHeight = top + PREVIEW_MIN_HEIGHT + PREVIEW_MARGIN;
    markChanged(node);
}

function refreshUI(node, layoutMode = "update") {
    const state = uiState(node);
    if (!state) return;
    state.count = Math.min(state.max, Math.max(1, state.count));
    state.current = Math.min(state.count - 1, Math.max(0, state.current));
    node.properties ??= {};
    node.properties.mimg_count = state.count;
    node.properties.mimg_current = state.current;

    state.images.forEach((widget, i) => setWidgetVisibility(widget, i === state.current));
    const chosen = getWidget(node, state.current)?.value;
    const fileLabel = selected(chosen) ? String(chosen).split(/[\\/]/).pop() : "empty";
    node.title = `${BASE_TITLE}  [${state.current + 1}/${state.count}]`;
    node.__mimgTooltip = fileLabel;
    const minimum = node.computeSize?.() ?? [350, 245];
    // Place the preview immediately below the last visible control.
    state.previewTop = previewPosition(node, minimum[1]);
    const neededHeight = state.previewTop + PREVIEW_MIN_HEIGHT + PREVIEW_MARGIN;

    // Keep automatic sizing only for a fresh node or a restored workflow that
    // was previously saved at the compact auto-fit size. Normal UI actions must
    // not keep resizing the node.
    if (layoutMode === "initial") {
        const targetWidth = Math.max(node.size[0], 350);
        if (Math.abs(node.size[1] - neededHeight) > 1 ||
            Math.abs(node.size[0] - targetWidth) > 1) {
            node.setSize?.([targetWidth, neededHeight]);
        }
        state.autoSize = true;
    } else if (layoutMode === "restore") {
        state.autoSize = Math.abs(node.size[1] - neededHeight) <= 1;
    }
    state.autoHeight = neededHeight;
    markChanged(node);
    updatePreview(node);
}

function selectSlot(node, next) {
    const state = uiState(node);
    if (!state || next < 0 || next >= state.count) return;
    state.current = next;
    refreshUI(node);
}

function addSlot(node, focus = true) {
    const state = uiState(node);
    if (!state || state.count >= state.max) return false;
    state.count++;
    syncOutputs(node);
    if (focus) state.current = state.count - 1;
    refreshUI(node);
    return true;
}

function removeLast(node) {
    const state = uiState(node);
    if (!state) return;
    if (state.count === 1) {
        updateFile(node, 0, EMPTY);
        return;
    }
    const end = state.count * 3;
    const outputs = (node.outputs ?? []).slice(end - 3, end);
    if (outputs.some((out) => (out.links?.length ?? 0) > 0)) {
        if (!window.confirm("Remove the last image slot and disconnect its IMAGE/MASK/LATENT wires?")) return;
    }
    updateFile(node, state.count - 1, EMPTY, false);
    state.count--;
    state.current = Math.min(state.current, state.count - 1);
    syncOutputs(node);
    refreshUI(node);
}

function updateFile(node, index, value, refresh = true) {
    const widget = getWidget(node, index);
    if (!widget) return;
    const available = widget.options?.values;
    if (Array.isArray(available) && !available.includes(value)) available.push(value);
    const previous = widget.value;
    if (previous !== value) uiState(node).dimensions[index] = null;
    widget.value = value;
    widget.callback?.(value);
    node.onWidgetChanged?.(widget.name, value, previous, widget);
    if (refresh) refreshUI(node);
}

function pickFiles(node) {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/png,image/jpeg,image/webp,image/bmp,image/gif,image/tiff";
    input.multiple = true;
    input.style.display = "none";
    document.body.appendChild(input);
    input.addEventListener("cancel", () => input.remove(), { once: true });
    input.addEventListener("change", () => {
        const files = [...(input.files ?? [])];
        input.remove();
        if (files.length) void uploadImages(node, files);
    }, { once: true });
    input.click();
}

async function uploadImages(node, files) {
    const state = uiState(node);
    if (!state || state.uploading) return;
    state.uploading = true;
    if (state.upload) state.upload.label = "Uploading images...";
    const originalSlot = state.current;
    let uploaded = 0;
    try {
        const available = [originalSlot];
        for (let i = originalSlot + 1; i < state.count; i++) {
            if (!selected(getWidget(node, i)?.value)) available.push(i);
        }
        for (let index = 0; index < files.length; index++) {
            // Do not add a blank slot before the upload succeeds. A network
            // error should leave the existing slot count and wiring unchanged.
            const needsSlot = available.length === 0;
            if (needsSlot && state.count >= state.max) break;
            const target = needsSlot ? state.count : available.shift();
            const form = new FormData();
            form.append("image", files[index]);
            form.append("type", "input");
            const response = await api.fetchApi("/upload/image", { method: "POST", body: form });
            if (!response.ok) throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            const record = await response.json();
            if (typeof record?.name !== "string" || !record.name) {
                throw new Error("The image upload did not return a filename.");
            }
            const path = record.subfolder ? `${record.subfolder}/${record.name}` : record.name;
            if (target >= state.count && !addSlot(node, false)) break;
            updateFile(node, target, path, false);
            state.current = target;
            uploaded++;
        }
        if (uploaded < files.length) {
            window.alert(`Uploaded ${uploaded} of ${files.length} images (configured maximum: ${state.max}).`);
        }
    } catch (err) {
        console.error("[MIMG] Image upload failed", err);
        window.alert(`Load Multi Image Encoded: upload failed. ${err.message ?? err}`);
    } finally {
        state.uploading = false;
        if (state.upload) state.upload.label = "Upload / Replace";
        refreshUI(node);
    }
}

function attachUI(node, maximum) {
    if (node.__mimg) return;
    const max = Math.max(1, maximum);
    node.properties ??= {};
    const images = Array.from({ length: max }, (_, i) =>
        node.widgets?.find((w) => w.name === `image_${i + 1}`)
    );
    if (images.some((w) => !w)) {
        console.warn("[MIMG] Image widgets not available; UI extension not attached.");
        return;
    }
    const state = node.__mimg = {
        max,
        count: 1,
        current: 0,
        images,
        previewRequest: 0,
        previewImage: null,
        previewTop: 210,
        dimensions: Array(max).fill(null),
        uploading: false,
        autoSize: true,
        autoHeight: null,
    };
    // Native image previews and their context-menu extensions must not be
    // attached to this custom input thumbnail. Keep previews in private state.
    node.imgs = undefined;
    node.imageIndex = undefined;
    const originalDragOver = node.onDragOver;
    node.onDragOver = function (event) {
        if (containsDraggedImage(event)) {
            event.preventDefault?.();
            if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
            return true;
        }
        return originalDragOver?.call(this, event) ?? false;
    };
    const originalDragDrop = node.onDragDrop;
    node.onDragDrop = function (event) {
        const files = Array.from(event?.dataTransfer?.files ?? []).filter(isSupportedImageFile);
        if (files.length) {
            // Return true immediately. ComfyUI's own document drop handler
            // awaits this result and must NOT interpret a PNG as a workflow.
            void uploadImages(this, files);
            return true;
        }
        return originalDragDrop?.call(this, event) ?? false;
    };
    const originalDrawForeground = node.onDrawForeground;
    node.onDrawForeground = function (...args) {
        originalDrawForeground?.apply(this, args);
        alignPreviewToControls(this);
        drawPreview(this, args[0]);
    };

    images.forEach((widget) => {
        widget.__mimgComputeSize = widget.computeSize;
        const original = widget.callback;
        widget.callback = function (...args) {
            original?.apply(this, args);
            // Switching a native combo changes only that slot's output file.
            // The image displayed is always the active combo's value.
            updatePreview(node);
        };
    });
    const options = { serialize: false };
    state.navigation = addPairedButtons(node, "Image navigation",
        { text: () => "◀ Previous", enabled: (s) => s.current > 0,
          action: (n) => selectSlot(n, uiState(n).current - 1) },
        { text: () => "Next ▶", enabled: (s) => s.current < s.count - 1,
          action: (n) => selectSlot(n, uiState(n).current + 1) });
    state.slotActions = addPairedButtons(node, "Image slot actions",
        { text: () => "+ Add", enabled: (s) => s.count < s.max,
          action: (n) => addSlot(n) },
        { text: (s) => s.count > 1 ? "− Remove" : "− Clear",
          enabled: () => true, action: (n) => removeLast(n) });
    state.upload = node.addWidget("button", "Upload / Replace", "Upload", () => pickFiles(node), options);
    // Trim the backend's full set of ports BEFORE computing the initial
    // preview position. Otherwise the first one-image node reserves vertical
    // space for five image/mask pairs until a second slot is added.
    syncOutputs(node);
    refreshUI(node, "initial");
}

app.registerExtension({
    name: "VicNodes.LoadMultiImageVAE.V1",
    getNodeMenuItems(node) {
        if (node?.comfyClass !== CLASS_NAME && node?.type !== CLASS_NAME) return [];
        const items = imageContextMenuItems(node, app.canvas);
        return items.length ? [...items, null] : [];
    },
    beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== CLASS_NAME) return;
        // Each output triple is independently typed in the backend. JS just
        // chooses how many of the available triples appear on the canvas.
        const max = Math.floor((nodeData.output?.length ?? 3) / 3);
        const originalCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function (...args) {
            const result = originalCreated?.apply(this, args);
            attachUI(this, max);
            syncOutputs(this);
            return result;
        };
        const originalConfigure = nodeType.prototype.onConfigure;
        nodeType.prototype.onConfigure = function (...args) {
            // The workflow's `size` is authoritative. onNodeCreated runs first
            // and temporarily auto-fits a fresh node; never let that temporary
            // size replace the one serialized in an existing workflow.
            const incomingSize = args[0]?.size;
            const savedSize = incomingSize && Number.isFinite(Number(incomingSize[0])) &&
                Number.isFinite(Number(incomingSize[1])) &&
                Number(incomingSize[0]) > 0 && Number(incomingSize[1]) > 0
                ? [Number(incomingSize[0]), Number(incomingSize[1])]
                : null;
            const result = originalConfigure?.apply(this, args);
            if (!uiState(this)) attachUI(this, max);
            const state = uiState(this);
            if (state) {
                const persisted = Number(this.properties?.mimg_count);
                const outputCount = Math.floor((this.outputs?.length ?? 3) / 3);
                state.count = Number.isFinite(persisted) && persisted >= 1
                    ? Math.max(1, Math.min(max, Math.floor(persisted)))
                    : Math.max(1, Math.min(max, outputCount));
                const current = Number(this.properties?.mimg_current ?? 0);
                state.current = Number.isFinite(current) ? Math.floor(current) : 0;
                syncOutputs(this);
                if (savedSize && (Math.abs(this.size[0] - savedSize[0]) > 1 ||
                    Math.abs(this.size[1] - savedSize[1]) > 1)) {
                    this.setSize?.(savedSize);
                }
                refreshUI(this, savedSize ? "restore" : "update");
                // Rebuild canvas preview after the graph finishes configuring,
                // without resetting the dimensions to a hardcoded default.
                requestAnimationFrame(() => {
                    if (!uiState(this)) return;
                    if (savedSize && (Math.abs(this.size[0] - savedSize[0]) > 1 ||
                        Math.abs(this.size[1] - savedSize[1]) > 1)) {
                        this.setSize?.(savedSize);
                    }
                    refreshUI(this, savedSize ? "restore" : "update");
                });
            }
            return result;
        };
        const originalSerialize = nodeType.prototype.onSerialize;
        nodeType.prototype.onSerialize = function (data, ...args) {
            const result = originalSerialize?.call(this, data, ...args);
            const state = uiState(this);
            if (state) {
                data.properties ??= {};
                data.properties.mimg_count = state.count;
                data.properties.mimg_current = state.current;
            }
            return result;
        };
    },
});

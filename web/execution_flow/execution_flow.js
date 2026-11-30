import { app } from "../../../scripts/app.js";
import { api } from "../../../scripts/api.js";

const PREFIX = "VicNodes.ExecutionFlow.";
const defaults = { Enabled: true, Mode: "Direct Connections", Style: "Neon", Speed: "Normal", FPS: "30", Intensity: 50, Width: 140, Glow: 50, Colors: true, Accent: "Purple", Slots: true, Nodes: false };
const options = { ...defaults };
const id = v => v == null ? null : String(v);
const get = (table, key) => table?.get?.(key) ?? table?.get?.(Number(key)) ?? table?.get?.(String(key)) ?? table?.[key];
const nodeAt = (g, key) => g?.getNodeById?.(key) ?? g?.getNodeById?.(Number(key)) ?? get(g?._nodes_by_id, key);
const linkAt = (g, key) => g?.getLink?.(key) ?? get(g?.links, key) ?? get(g?._links, key);
const rerouteAt = (g, key) => g?.getReroute?.(key) ?? get(g?.reroutes, key) ?? get(g?._reroutes, key);
const isRelay = n => !!n && /^(?:reroute(?:\s*\([^)]*\))?|rgthree[ /]reroute)$/i.test(String(n.type ?? n.comfyClass ?? n.constructor?.type ?? "")) && (n.inputs?.length ?? 0) === 1;
// LiteGraph execution modes: NEVER (mute) = 2, BYPASS = 4.
const isMuted = n => Number(n?.mode) === 2;
const isBypass = n => Number(n?.mode) === 4;
const transparent = n => !isMuted(n) && (isRelay(n) || isBypass(n));
const inputType = (graph, link) => nodeAt(graph, link.target_id)?.inputs?.[link.target_slot]?.type ?? link.type;
function compatible(a, b) {
    const native = globalThis.LiteGraph?.isValidConnection;
    if (typeof native === "function") return native.call(globalThis.LiteGraph, a, b);
    if (a == null || b == null || a === "*" || b === "*" || a === "" || b === "" || a === 0 || b === 0 || a === b) return true;
    const left = String(a).toLowerCase().split(","), right = String(b).toLowerCase().split(",");
    return left.some(t => right.includes(t) || t === "*") || right.includes("*");
}
// Match the frontend's ExecutableNodeDTO bypass selection. Do not substitute
// another connected input when the selected slot is unconnected.
export function bypassSlot(node, outputSlot, wantedType) {
    const inputs = node.inputs ?? [], output = node.outputs?.[outputSlot];
    if (!output || !inputs.length) return -1;
    if (wantedType === "*" || wantedType === "") return outputSlot < inputs.length ? outputSlot : 0;
    const matches = input => compatible(input.type, output.type) && compatible(input.type, wantedType);
    if (inputs[outputSlot] && matches(inputs[outputSlot])) return outputSlot;
    const exact = inputs.findIndex(input => input.type === wantedType);
    return exact !== -1 ? exact : inputs.findIndex(matches);
}
const inputIds = n => (n?.inputs ?? []).map(s => s?.link).filter(x => x != null);
const outputIds = n => (n?.outputs ?? []).flatMap(s => s?.links ?? []).filter(x => x != null);
const linkKey = l => `l:${id(l.id)}`;
const routeKey = r => `r:${id(r.id)}`;
const safeNum = (v, d) => Number.isFinite(Number(v)) ? Number(v) : d;

// Topology is independent from drawing, including old node-based and native reroutes.
export function buildPlan(graph, activeId, mode = defaults.Mode, previousId = null) {
    const links = new Map(), segments = new Map(), nodes = new Set(), slots = new Map();
    const active = activeId == null ? null : nodeAt(graph, activeId);
    const visit = new Set(), firstSegments = new Map(), bridges = new Map();
    function add(link, kind) {
        if (!link || link.id == null) return false;
        const k = linkKey(link), old = links.get(k);
        if (old && (old.kind === kind || old.kind === "active")) return false;
        links.set(k, { link, kind });
        const chain = [], seen = new Set();
        let parent = link.parentId;
        while (parent != null && !seen.has(id(parent))) {
            seen.add(id(parent));
            const r = rerouteAt(graph, parent);
            if (!r) break;
            chain.unshift(r); parent = r.parentId;
        }
        let preceding = null;
        for (const r of chain) {
            const rk = routeKey(r), existing = segments.get(rk);
            if (!existing || kind === "active") segments.set(rk, { kind, link, previous: preceding });
            preceding = rk;
        }
        segments.set(k, { kind, link, previous: preceding });
        firstSegments.set(k, chain.length ? routeKey(chain[0]) : k);
        for (const [nid, out, slot] of [[link.origin_id, true, link.origin_slot], [link.target_id, false, link.target_slot]]) {
            const n = nodeAt(graph, nid);
            if (!n) continue;
            nodes.add(id(nid));
            const sk = `${id(nid)}:${out ? 1 : 0}:${slot}`;
            if (!slots.has(sk) || kind === "active") slots.set(sk, { node: n, out, slot, link, kind });
        }
        return true;
    }
    // Trace backwards through transparent nodes using the destination input type.
    // A bypass with no valid upstream connection carries no data.
    function trace(seed) {
        const path = [], seen = new Set();
        let l = linkAt(graph, seed), wanted = l && inputType(graph, l), bypass = false;
        while (l && !seen.has(linkKey(l))) {
            seen.add(linkKey(l)); path.push(l);
            const n = nodeAt(graph, l.origin_id);
            if (!n || isMuted(n)) return { path: [], source: null };
            if (!transparent(n)) return { path, source: n };
            const slot = isBypass(n) ? bypassSlot(n, l.origin_slot, wanted) : 0;
            if (isBypass(n)) { bypass = true; wanted = n.inputs?.[slot]?.type; }
            const incoming = slot < 0 ? null : n.inputs?.[slot]?.link;
            l = incoming == null ? null : linkAt(graph, incoming);
        }
        // Preserve legacy Reroute-only handling for incomplete/cyclic graphs.
        return { path: bypass ? [] : path, source: null };
    }
    function addPath(path, kind) {
        for (const l of path) add(l, kind);
        for (let i = 0; i + 1 < path.length; i++) {
            const out = linkKey(path[i]), incoming = linkKey(path[i+1]);
            const old = bridges.get(out);
            if (!old || (old.kind !== "active" && kind === "active")) bridges.set(out, { incoming, kind });
        }
    }
    function upstream(seed, recursive, kind) {
        const stack = [...seed];
        while (stack.length) {
            const key = `${kind}:up:${id(stack[stack.length-1])}`;
            const next = stack.pop();
            if (visit.has(key)) continue;
            visit.add(key);
            const { path, source } = trace(next);
            addPath(path, kind);
            if (recursive && source) stack.push(...inputIds(source));
        }
    }
    function downstream(node, kind) {
        const seeds = outputIds(node), seedKeys = new Set(seeds.map(id));
        const stack = [...seeds], seen = new Set();
        while (stack.length) {
            const next = stack.pop(), key = id(next);
            if (seen.has(key)) continue;
            seen.add(key);
            const l = linkAt(graph, next);
            if (!l) continue;
            const target = nodeAt(graph, l.target_id);
            if (!target || isMuted(target)) continue;
            if (transparent(target)) {
                const more = outputIds(target);
                if (more.length || isBypass(target)) { stack.push(...more); continue; }
            }
            // Resolve each terminal branch backwards, so a multi-input bypass
            // never forwards a different input merely because it is connected.
            const { path, source } = trace(next);
            if (source && id(source.id) === id(node.id) && seedKeys.has(id(path.at(-1)?.id))) addPath(path, kind);
        }
    }
    if (active && !isMuted(active) && !isBypass(active)) {
        nodes.add(id(activeId));
        upstream(inputIds(active), mode === "Execution Path", "active");
        if (mode === "Direct Connections") downstream(active, "active");
    }
    if (previousId != null && id(previousId) !== id(activeId)) {
        const previous = nodeAt(graph, previousId);
        if (previous && !isMuted(previous) && !isBypass(previous)) downstream(previous, "complete");
    }
    // Maintain phase through the selected input/output pair, even when the
    // outgoing link itself starts with native Reroute segments.
    for (const [out, { incoming }] of bridges) {
        const first = firstSegments.get(out), entry = segments.get(first);
        if (entry && incoming !== first && segments.has(incoming) && !entry.previous) entry.previous = incoming;
    }
    return { links, segments, nodes, slots };
}

const tooltips = {
    Enabled: "Animate existing Workflow connections only during execution. Disable to restore the original canvas.",
    Mode: "Direct Connections: inputs and outputs through Reroutes and bypassed nodes. Input Only: upstream connections. Execution Path: all upstream dependencies, including cached nodes.",
    Style: "Pulse: classic dashes. Wave: long waves. Dots: small points. Neon: luminous pulses. Comet: bright head with a tail. Double Pulse: paired beats. Stream: lit cable with moving pulses.",
    Speed: "Controls how quickly pulses travel along the actual output-to-input direction.",
    FPS: "Maximum requested animation redraw rate. Lower values reduce canvas overhead; 60 FPS may cost more CPU time.",
    Intensity: "Opacity of the animated overlay. Higher values make the pulse brighter.",
    Width: "Scales the animated stroke thickness relative to the original effect. 100% keeps the original width.",
    Glow: "Adds a soft halo using a translucent stroke. 0 disables extra glow; Neon retains its built-in halo.",
    Colors: "Use the native data-type colors. Turn off to use the selected accent color.",
    Accent: "Color of active connections when Preserve Original Link Colors is disabled. Completion transitions remain green.",
    Slots: "Highlight input and output connector rings on the traced connections.",
    Nodes: "Outline the active node and connected nodes along the selected flow path."
};
const setting = (key, name, type, extra = {}) => ({
    id: PREFIX + key, name, category: ["VicNodes", "Execution Flow", name], type,
    defaultValue: defaults[key], tooltip: tooltips[key], ...extra,
    onChange(value) { options[key] = value ?? defaults[key]; invalidate(); wake(); }
});
const combo = (key, name, values) => setting(key, name, "combo", { options: values });
const settings = [setting("Enabled", "Enable Execution Flow", "boolean"),
    combo("Mode", "Flow Mode", ["Direct Connections", "Input Only", "Execution Path"]),
    combo("Style", "Animation Style", ["Pulse", "Wave", "Dots", "Neon", "Comet", "Double Pulse", "Stream"]),
    combo("Speed", "Animation Speed", ["Slow", "Normal", "Fast"]),
    combo("FPS", "Animation FPS", ["15", "24", "30", "60"]),
    setting("Intensity", "Pulse Intensity", "slider", { attrs: { min: 10, max: 100, step: 5 } }),
    setting("Width", "Pulse Width (%)", "slider", { attrs: { min: 50, max: 250, step: 10 } }),
    setting("Glow", "Glow Intensity", "slider", { attrs: { min: 0, max: 100, step: 5 } }),
    setting("Colors", "Preserve Original Link Colors", "boolean"),
    combo("Accent", "Accent Color", ["Green", "Cyan", "Blue", "Purple", "Pink", "Orange", "White"]),
    setting("Slots", "Highlight Connected Slots", "boolean"),
    setting("Nodes", "Highlight Connected Nodes", "boolean")];

let installed = false, activeId = null, promptId = null, owner = null, previousId = null, previousUntil = 0;
let raf = 0, lastFrame = 0, animationTime = 0, graphEpoch = 0, cache = null, warned = false;
const jobs = new Map(), finished = new Set();
const canvases = new WeakSet();
const warn = e => { if (!warned) { warned = true; console.warn("[Execution Flow] Visual overlay unavailable:", e); } };
function workflowIdentity() {
    const wf = app.extensionManager?.workflow?.activeWorkflow ?? app.workflowManager?.activeWorkflow;
    const root = app.rootGraph ?? app.graph ?? app.canvas?.graph;
    const token = wf?.instanceId ?? wf?.path ?? wf?.id;
    return { token: token == null ? null : String(token), graphId: id(root?.id), epoch: graphEpoch, root };
}
function matchesOwner() {
    if (!owner) return false;
    const now = workflowIdentity();
    if (owner.token != null && now.token != null) return owner.token === now.token && owner.graphId === now.graphId;
    if (owner.graphId != null && now.graphId != null) return owner.graphId === now.graphId && (owner.epoch === now.epoch || owner.root !== now.root);
    return owner.root === now.root && owner.epoch === now.epoch;
}
function currentGraph(canvas) { return canvas?.graph; }
function visibleExecution(canvas) { return options.Enabled && activeId != null && matchesOwner() && currentGraph(canvas) === (app.rootGraph ?? app.graph ?? canvas.graph); }
function invalidate() { cache = null; }
function dirty(canvas = app.canvas) { canvas?.setDirty?.(true, true); }
function getPlan(canvas) {
    const g = currentGraph(canvas), now = performance.now();
    if (!visibleExecution(canvas)) return null;
    const previous = now < previousUntil ? previousId : null;
    const version = g?._version ?? g?.version;
    if (!cache || cache.graph !== g || cache.version !== version || cache.previous !== previous || now - cache.at > 750) {
        cache = { graph: g, version, previous, at: now, plan: buildPlan(g, activeId, options.Mode, previous) };
    }
    return cache.plan;
}
function tick(now) {
    raf = 0;
    if (!options.Enabled || activeId == null || document.hidden) return;
    const canvas = app.canvas;
    if (canvas) {
        installCanvas(canvas);
        const fps = Math.max(1, Math.min(60, safeNum(options.FPS, 30)));
        if (now - lastFrame >= 1000 / fps - 1) {
            lastFrame = now; animationTime = now;
            if (visibleExecution(canvas)) dirty(canvas);
        }
    }
    raf = requestAnimationFrame(tick);
}
function wake() {
    if (!options.Enabled || activeId == null || document.hidden) {
        if (raf) cancelAnimationFrame(raf);
        raf = 0; dirty(); return;
    }
    if (!raf) raf = requestAnimationFrame(tick);
    dirty();
}
function reset() {
    activeId = null; previousId = null; previousUntil = 0; owner = null; promptId = null;
    invalidate(); wake();
}
function detailOf(e) { return e?.detail; }
function jobOf(d) { return d && typeof d === "object" ? id(d.prompt_id ?? d.promptId) : null; }
function rememberFinished(key) { if (key == null) return; finished.add(key); jobs.delete(key); while (finished.size > 256) finished.delete(finished.values().next().value); }
function onStart(e) {
    const job = jobOf(detailOf(e));
    reset(); promptId = job; owner = jobs.get(job) ?? null;
}
function onExecuting(e) {
    const d = detailOf(e), job = jobOf(d);
    const next = id(d && typeof d === "object" ? (d.display_node ?? d.node) : d);
    if (next == null) { if (!job || !promptId || job === promptId) { rememberFinished(job ?? promptId); reset(); } return; }
    if (job && job !== promptId) { reset(); promptId = job; owner = jobs.get(job) ?? null; }
    if (finished.has(promptId)) return;
    // Acknowledged local submissions only; external jobs are intentionally not guessed.
    owner ??= jobs.get(promptId) ?? null;
    if (activeId !== next) {
        previousId = activeId; previousUntil = performance.now() + 450;
        activeId = next; invalidate();
    }
    wake();
}
function onEnd(e) {
    const job = jobOf(detailOf(e));
    rememberFinished(job ?? promptId);
    if (!job || !promptId || job === promptId) reset();
}
function patchQueue() {
    if (typeof api.queuePrompt !== "function") return;
    const original = api.queuePrompt;
    api.queuePrompt = function (...args) {
        const identity = workflowIdentity();
        const result = original.apply(this, args);
        return Promise.resolve(result).then(response => {
            try {
                const key = jobOf(response);
                if (key && !finished.has(key)) {
                    jobs.set(key, identity);
                    while (jobs.size > 256) jobs.delete(jobs.keys().next().value);
                    if (promptId === key) { owner = identity; invalidate(); wake(); }
                }
            } catch (e) { warn(e); }
            return response;
        });
    };
}

function point(p) { return p && Number.isFinite(p[0]) && Number.isFinite(p[1]); }
function distance(a, b) { return Math.hypot(b[0] - a[0], b[1] - a[1]); }
function directionVector(dir, fallback) {
    const v = ({ 1: [0,-1], 2: [0,1], 3: [-1,0], 4: [1,0], 5: [0,0] })[dir];
    return v ?? fallback;
}
// Compatibility for older canvas versions without saved Path2D geometry.
function geometry(canvas, a, b, startDir, endDir, meta, native) {
    const path = native ?? new Path2D(), d = distance(a, b), mode = canvas.links_render_mode;
    if (!native) path.moveTo(a[0], a[1]);
    if (mode === 0 || mode === 1) {
        if (mode === 1) {
            const x = (a[0] + b[0]) / 2;
            if (!native) { path.lineTo(x, a[1]); path.lineTo(x, b[1]); path.lineTo(b[0], b[1]); }
            return { path, length: Math.abs(b[0]-a[0])+Math.abs(b[1]-a[1]) };
        }
        if (!native) path.lineTo(b[0], b[1]); return { path, length: d };
    }
    const start = meta?.startControl ?? directionVector(startDir, [1,0]).map(v => v*d*.25);
    const end = meta?.endControl ?? directionVector(endDir, [-1,0]).map(v => v*d*.25);
    const c = [a[0]+start[0], a[1]+start[1]], e = [b[0]+end[0], b[1]+end[1]];
    if (!native) path.bezierCurveTo(c[0], c[1], e[0], e[1], b[0], b[1]);
    let length = 0, last = a;
    for (let i = 1; i <= 8; i++) {
        const t = i/8, u = 1-t;
        const p = [0,1].map(j => u*u*u*a[j]+3*u*u*t*c[j]+3*u*t*t*e[j]+t*t*t*b[j]);
        length += distance(last,p); last = p;
    }
    return { path, length };
}
function linkColor(canvas, link) {
    if (!options.Colors) return ({ Green: "#7de9ac", Cyan: "#58e8f7", Blue: "#68a8ff", Purple: "#b591ff", Pink: "#ff83cb", Orange: "#ffb56c", White: "#ffffff" })[options.Accent] ?? "#b591ff";
    const table = canvas.constructor?.link_type_colors;
    return link?.color || table?.[link?.type] || canvas.default_link_color || "#94c8ed";
}
function inView(canvas, a, b = a) {
    const v = canvas.visible_area;
    if (!v || v.length < 4) return true;
    const pad = 80;
    return Math.max(a[0],b[0]) >= v[0]-pad && Math.min(a[0],b[0]) <= v[0]+v[2]+pad && Math.max(a[1],b[1]) >= v[1]-pad && Math.min(a[1],b[1]) <= v[1]+v[3]+pad;
}
// All moving layers share a period and phase, including through reroutes.
// Halos are cheap translucent strokes, not per-link shadowBlur or filters.
export function styleLayers(style, base, scale, width = 100, glow = 0) {
    const w = Math.max(.5, Math.min(2.5, safeNum(width, 100)/100));
    const g = Math.max(0, Math.min(1, safeNum(glow, 0)/100));
    const outer = Math.max(base+1.5, 2/scale)*w;
    const inner = Math.max(base*.7, 1/scale)*w;
    const dash = ({ Dots: [2,23], Wave: [34,30], Neon: [24,38], Comet: [5,64], "Double Pulse": [8,9,14,43], Stream: [23,27] })[style] ?? [13,38];
    const period = dash.reduce((a,b)=>a+b,0);
    const layers = [];
    const halo = style === "Neon" ? Math.max(.45,g) : g;
    if (style === "Stream") layers.push({ dash: [], width: outer, alpha: .48, color: "link", shift: 0 });
    if (halo > 0) layers.push({ dash: style === "Comet" ? [30,39] : dash, width: outer*(1.5+halo*2), alpha: .35*halo, color: "link", shift: style === "Comet" ? 25 : 0 });
    if (style === "Comet") {
        // A longer dash trails the head. Round caps smooth the stepped taper.
        layers.push({ dash: [30,39], width: outer*.65, alpha: .34, color: "link", shift: 25 });
        layers.push({ dash: [15,54], width: outer, alpha: .72, color: "link", shift: 10 });
    } else {
        layers.push({ dash, width: outer, alpha: .72, color: "link", shift: 0 });
    }
    layers.push({ dash, width: inner, alpha: .75, color: "white", shift: 0 });
    return { period, layers };
}
function drawSegments(canvas, ctx, plan, captured) {
    const offsets = new Map(), seen = new Set();
    function offset(k) {
        if (offsets.has(k)) return offsets.get(k);
        if (seen.has(k)) return 0;
        seen.add(k);
        const prev = plan.segments.get(k)?.previous;
        const v = prev ? offset(prev) + (captured.get(prev)?.length ?? 0) : 0;
        seen.delete(k); offsets.set(k, v); return v;
    }
    const scale = Math.max(.1, canvas.ds?.scale ?? 1);
    const intensity = Math.max(.1, Math.min(1, safeNum(options.Intensity, defaults.Intensity)/100));
    const speed = ({ Slow: 65, Normal: 120, Fast: 220 })[options.Speed] ?? 120;
    const time = (animationTime || performance.now()) / 1000;
    const { period, layers } = styleLayers(options.Style, safeNum(canvas.connections_width, 3), scale, options.Width, options.Glow);
    ctx.save();
    try {
        ctx.lineCap = "round"; ctx.lineJoin = "round";
        for (const [k, data] of captured) {
            if (!data.visible) continue;
            const entry = plan.segments.get(k);
            if (!entry) continue;
            const complete = entry.kind === "complete";
            const fade = complete ? Math.max(0, (previousUntil-performance.now())/450) : 1;
            if (!fade) continue;
            const color = complete ? "#7de9ac" : linkColor(canvas, data.link);
            const phase = (offset(k) - time*speed) % period;
            for (const layer of layers) {
                ctx.strokeStyle = layer.color === "white" ? "#ffffff" : color;
                ctx.lineWidth = layer.width;
                ctx.globalAlpha = intensity * fade * layer.alpha;
                ctx.setLineDash(layer.dash);
                ctx.lineDashOffset = layer.dash.length ? phase + layer.shift : 0;
                ctx.stroke(data.path);
            }
        }
    } finally { ctx.restore(); }
}
function drawSlots(canvas, ctx, plan) {
    const scale = Math.max(.1, canvas.ds?.scale ?? 1);
    ctx.save();
    try {
        ctx.setLineDash([]);
        ctx.lineWidth = Math.max(1, 1/scale);
        if (options.Nodes) for (const nid of plan.nodes) {
            const n = nodeAt(canvas.graph, nid);
            if (!point(n?.pos) || !point(n?.size)) continue;
            const x = n.pos[0], y = n.pos[1], w = n.size[0], h = n.flags?.collapsed ? 0 : n.size[1];
            if (!inView(canvas, [x,y-24],[x+w,y+h])) continue;
            ctx.strokeStyle = nid === activeId ? "#7de9ac" : "#9baaa4";
            ctx.globalAlpha = nid === activeId ? .85 : .45;
            ctx.strokeRect(x-2,y-26,w+4,h+28);
        }
        if (options.Slots) for (const s of plan.slots.values()) {
            const pos = s.node.getConnectionPos?.(!s.out, s.slot) ?? (s.out ? s.node.getOutputPos?.(s.slot) : s.node.getInputPos?.(s.slot));
            if (!point(pos) || !inView(canvas,pos)) continue;
            ctx.strokeStyle = s.kind === "complete" ? "#7de9ac" : linkColor(canvas,s.link);
            ctx.globalAlpha = .65; ctx.beginPath(); ctx.arc(pos[0],pos[1],5,0,Math.PI*2); ctx.stroke();
        }
    } finally { ctx.restore(); }
}
function installCanvas(canvas) {
    if (!canvas || canvases.has(canvas)) return;
    if (typeof canvas.drawConnections !== "function" || typeof canvas.renderLink !== "function") { warn("Unsupported canvas renderer"); return; }
    canvases.add(canvas);
    const draw = canvas.drawConnections, render = canvas.renderLink;
    let capture = null, plan = null;
    canvas.renderLink = function (...args) {
        const result = render.apply(this,args);
        if (!capture || !plan) return result;
        try {
            const [,a,b,link,skip,flow,,start,end,meta] = args;
            if (!link || skip || flow || meta?.disabled || !point(a) || !point(b)) return result;
            const key = meta?.reroute ? routeKey(meta.reroute) : linkKey(link);
            if (!plan.segments.has(key) || capture.has(key)) return result;
            const native = meta?.reroute?.path ?? (!meta?.reroute ? link.path : null);
            const g = geometry(this,a,b,start,end,meta,native instanceof Path2D ? native : null);
            capture.set(key,{ path: g.path, length: g.length, link, visible: inView(this,a,b) });
        } catch (e) { warn(e); }
        return result;
    };
    canvas.drawConnections = function (ctx,...args) {
        try { plan = getPlan(this); capture = plan ? new Map() : null; } catch (e) { warn(e); plan = null; capture = null; }
        let result;
        try { result = draw.call(this,ctx,...args); }
        catch (e) { capture = null; plan = null; throw e; }
        try { if (capture?.size && plan) drawSegments(this,ctx,plan,capture); } catch (e) { warn(e); }
        finally { capture = null; plan = null; }
        return result;
    };
    const fg = canvas.onDrawForeground;
    canvas.onDrawForeground = function (ctx,...args) {
        const result = fg?.call(this,ctx,...args);
        try { if (options.Nodes || options.Slots) { const p = getPlan(canvas); if (p) drawSlots(canvas,ctx,p); } } catch (e) { warn(e); }
        return result;
    };
}
function readSettings() {
    for (const key of Object.keys(defaults)) {
        try { options[key] = app.extensionManager?.setting?.get(PREFIX+key) ?? defaults[key]; } catch { options[key] = defaults[key]; }
    }
}
app.registerExtension({
    name: "VicNodes.ExecutionFlow", settings,
    commands: [{ id: "VicNodes.ExecutionFlow.ResetDefaults", label: "Execution Flow: Reset to Defaults", function: () => {
        for (const [key, value] of Object.entries(defaults)) {
            options[key] = value;
            app.extensionManager?.setting?.set(PREFIX+key, value);
        }
        invalidate(); wake();
    } }],
    setup() {
        if (installed) return;
        installed = true; readSettings(); installCanvas(app.canvas); patchQueue();
        api.addEventListener("execution_start",onStart);
        api.addEventListener("executing",onExecuting);
        for (const e of ["execution_success","execution_error","execution_interrupted"]) api.addEventListener(e,onEnd);
        api.addEventListener("reconnecting",reset);
        document.addEventListener("visibilitychange",wake);
    },
    afterConfigureGraph() { graphEpoch++; invalidate(); installCanvas(app.canvas); dirty(); }
});

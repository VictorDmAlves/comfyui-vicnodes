import { app } from "../../../scripts/app.js";

// Standard LiteGraph sockets; Python accepts the dynamic any_NN names.
const CLASS = "VIC_ImageTextTools_AnySwitch";
const TIP = "Priority input: first available value from top to bottom is forwarded unchanged.";
const pending = new WeakSet();
const installed = new WeakSet();
const pendingGraphs = new WeakSet();
const isSwitch = n => n?.comfyClass === CLASS || n?.type === CLASS || n?.constructor?.comfyClass === CLASS;
const isPassThrough = n => isSwitch(n) || n?.type === "Reroute" || n?.comfyClass === "Reroute";
const connected = s => s?.link != null;
const concrete = t => typeof t === "string" && t !== "*" && t !== "" || Array.isArray(t) && t.length > 0;
const linkOf = (g, id) => (typeof id === "object" ? id : null) ?? g?.getLink?.(id) ?? g?.links?.get?.(id) ?? g?.links?.[id] ?? g?._links?.get?.(id) ?? g?._links?.[id];
const nodeOf = (g, id) => g?.getNodeById?.(id) ?? g?._nodes_by_id?.[id];

// Resolve concrete types through chained switches/reroutes, ignoring their stale labels.
function upstream(node, seen = new Set()) {
    if (!node || seen.has(node)) return null;
    seen.add(node);
    for (const input of node.inputs ?? []) {
        if (!connected(input)) continue;
        const link = linkOf(node.graph ?? app.graph, input.link);
        if (!link) continue;
        const source = nodeOf(node.graph, link.origin_id);
        if (isPassThrough(source)) {
            const t = upstream(source, seen);
            if (concrete(t)) return t;
        } else {
            const t = source?.outputs?.[link.origin_slot]?.type ?? link.type;
            if (concrete(t)) return t;
        }
    }
    return null;
}
function downstream(node, seen = new Set()) {
    if (!node || seen.has(node)) return null;
    seen.add(node);
    for (const output of node.outputs ?? []) {
        for (const id of output.links ?? []) {
            const link = linkOf(node.graph ?? app.graph, id);
            if (!link) continue;
            const target = nodeOf(node.graph, link.target_id);
            if (isPassThrough(target)) {
                const t = upstream(target) ?? downstream(target, seen);
                if (concrete(t)) return t;
            } else {
                const t = target?.inputs?.[link.target_slot]?.type ?? link.type;
                if (concrete(t)) return t;
            }
        }
    }
    return null;
}

function refresh(node) {
    if (!node.inputs || !node.outputs?.length) return;
    const previous = node.inputs.length;
    let last = -1;
    node.inputs.forEach((input, i) => { if (connected(input)) last = i; });
    const desired = Math.max(2, last + 2); // At least two, always one free at the bottom.
    while (node.inputs.length > desired && !connected(node.inputs.at(-1))) {
        node.removeInput(node.inputs.length - 1);
    }
    while (node.inputs.length < desired) {
        const name = `any_${String(node.inputs.length + 1).padStart(2, "0")}`;
        node.addInput(name, "*", { tooltip: TIP });
    }
    const type = upstream(node) ?? downstream(node) ?? "*";
    for (const input of node.inputs) {
        input.type = type;
        input.tooltip = TIP;
    }
    const output = node.outputs[0];
    output.type = type;
    output.label = Array.isArray(type) ? type.join(",") : type;
    output.name = output.label;
    output.tooltip = "First available input; no data conversion.";
    if (previous !== node.inputs.length && node.computeSize && node.setSize) {
        const min = node.computeSize();
        node.setSize([Math.max(node.size?.[0] ?? 0, min[0]), min[1]]);
    }
    node.setDirtyCanvas?.(true, true);
}
function schedule(node) {
    if (!node || pending.has(node)) return;
    pending.add(node);
    // Allow link creation/deserialization to finish before examining the graph.
    setTimeout(() => {
        try { refresh(node); }
        finally { pending.delete(node); }
    }, 0);
}
function scheduleGraph(graph, node) {
    if (node) schedule(node);
    if (!graph || pendingGraphs.has(graph)) return;
    pendingGraphs.add(graph);
    setTimeout(() => {
        pendingGraphs.delete(graph);
        const nodes = graph._nodes ?? graph.nodes ?? [];
        for (const n of (nodes instanceof Map ? nodes.values() : nodes)) if (isSwitch(n)) schedule(n);
    }, 0);
}
function install(node) {
    if (!isSwitch(node) || installed.has(node)) return;
    installed.add(node);
    for (const event of ["onConfigure", "onConnectionsChange", "onConnectionsChainChange", "onAdded"]) {
        const original = node[event];
        node[event] = function (...args) {
            try { return original?.apply(this, args); }
            finally { scheduleGraph(this.graph ?? app.graph, this); }
        };
    }
    scheduleGraph(node.graph ?? app.graph, node);
}
app.registerExtension({
    name: "VicNodes.ImageTextTools.AnySwitch",
    async beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== CLASS) return;
        const original = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function (...args) {
            const result = original?.apply(this, args);
            install(this);
            return result;
        };
    },
    nodeCreated(node) { install(node); },
    afterConfigureGraph() {
        const nodes = app.graph?._nodes ?? app.graph?.nodes ?? [];
        for (const n of (nodes instanceof Map ? nodes.values() : nodes)) install(n);
        scheduleGraph(app.graph);
    },
});

// Smart Reroute v1.0.2 - topology helpers, independent of ComfyUI globals.
export const NODE_TYPE = "VicSmartReroute";
export const isSmart = node => !!node && (node.isVicSmartReroute === true || node.type === NODE_TYPE);
export const concrete = t => t != null && t !== "" && t !== "*" && t !== 0;
export const findLink = (graph, id) => id == null ? null : (graph?.getLink?.(id) ?? graph?.links?.get?.(id) ?? graph?.links?.[id] ?? null);
export const getNode = (graph, id) => id == null ? null : graph?.getNodeById?.(id);
function allLinks(graph) {
    const links = graph?.links;
    return typeof links?.values === "function" ? links.values() : Object.values(links ?? {});
}
export function inputLink(node, slot) {
    const direct = node.getInputLink?.(slot) ?? findLink(node.graph, node.inputs?.[slot]?.link);
    if (direct) return direct;
    for (const link of allLinks(node.graph)) if (link?.target_id === node.id && link.target_slot === slot) return link;
    return null;
}
export function outputLinks(node, slot) {
    const direct = Array.from(node.outputs?.[slot]?.links ?? [], id => findLink(node.graph, id)).filter(Boolean);
    if (direct.length) return direct;
    return Array.from(allLinks(node.graph)).filter(link => link?.origin_id === node.id && link.origin_slot === slot);
}
export function pairedInput(node, slot) {
    return Number.isInteger(slot) && slot >= 0 && slot < (node.inputs?.length ?? 0) && slot < (node.outputs?.length ?? 0) ? slot : null;
}
export function occupied(node, slot) {
    return !!inputLink(node, slot) || outputLinks(node, slot).length > 0 || node.inputs?.[slot]?.link != null || !!node.outputs?.[slot]?.links?.length;
}
// A component contains only matching input/output indices. Other channels are never visited.
export function component(start, index) {
    const pending = [[start, index]], seen = new Map(), channels = [], sources = [], sinks = [];
    for (let cursor = 0; cursor < pending.length; cursor++) {
        const [node, slot] = pending[cursor];
        if (!isSmart(node) || pairedInput(node, slot) === null) continue;
        if (!seen.has(node)) seen.set(node, new Set());
        if (seen.get(node).has(slot)) continue;
        seen.get(node).add(slot);
        channels.push([node, slot]);
        const upstream = inputLink(node, slot);
        if (upstream) {
            const origin = getNode(node.graph, upstream.origin_id);
            if (isSmart(origin)) pending.push([origin, upstream.origin_slot]);
            else if (origin) {
                const type = origin.outputs?.[upstream.origin_slot]?.type;
                if (concrete(type)) sources.push(type);
                else if (type == null && concrete(upstream.type)) sources.push(upstream.type);
            }
        }
        for (const link of outputLinks(node, slot)) {
            const target = getNode(node.graph, link.target_id);
            if (isSmart(target)) pending.push([target, link.target_slot]);
            else if (target) {
                const type = target.inputs?.[link.target_slot]?.type;
                if (concrete(type)) sinks.push(type);
                else if (type == null && concrete(link.type)) sinks.push(link.type);
            }
        }
    }
    return {channels, sources, sinks};
}
export function inferredType(c) {
    return c.sources[0] ?? c.sinks[0] ?? "*";
}
export function acceptsSource(c, type, valid) {
    return !concrete(type) || c.sinks.every(sink => valid(type, sink));
}
export function acceptsSink(c, type, valid) {
    return !concrete(type) || (c.sources.length ? c.sources.every(source => valid(source, type)) : commonSinkType([...c.sinks, type], valid));
}
// Detect a cycle involving only smart channels before adding an edge.
export function reachesUpstream(start, slot, target, targetSlot) {
    const seen = new Map();
    let node = start, index = slot;
    while (isSmart(node) && pairedInput(node, index) !== null) {
        if (node === target && index === targetSlot) return true;
        if (!seen.has(node)) seen.set(node, new Set());
        if (seen.get(node).has(index)) return false;
        seen.get(node).add(index);
        const link = inputLink(node, index);
        if (!link) break;
        node = getNode(node.graph, link.origin_id);
        index = link.origin_slot;
    }
    return false;
}
export function refreshTypes(nodes) {
    const seen = new Map();
    for (const node of nodes) {
        if (!isSmart(node)) continue;
        for (let i = 0; i < node.inputs.length; i++) {
            if (seen.get(node)?.has(i)) continue;
            const c = component(node, i), type = inferredType(c);
            for (const [peer, slot] of c.channels) {
                if (!seen.has(peer)) seen.set(peer, new Set());
                seen.get(peer).add(slot);
                peer.inputs[slot].type = type;
                peer.outputs[slot].type = type;
            }
        }
    }
}

// Concrete socket types must never become interchangeable via a permissive frontend hook.
export function compatible(a, b, nativeValid) {
    if (!concrete(a) || !concrete(b)) return true;
    if (typeof a === "string" && typeof b === "string") {
        const aa = a.split(",").map(t => t.trim());
        const bb = b.split(",").map(t => t.trim());
        if (aa.some(t => bb.includes(t))) return true;
        if (!aa.includes("*") && !bb.includes("*")) return false;
    }
    return nativeValid?.(a, b) ?? a === b;
}
function commonSinkType(sinks, valid) {
    if (!sinks.length) return true;
    const candidates = sinks.flatMap(t => typeof t === "string" ? t.split(",").map(x => x.trim()).filter(concrete) : [t]);
    return candidates.some(candidate => sinks.every(sink => valid(candidate, sink)));
}
export function componentsCompatible(a, b, valid) {
    const sources = [...a.sources, ...b.sources];
    const sinks = [...a.sinks, ...b.sinks];
    return sources.length ? sources.every(source => sinks.every(sink => valid(source, sink)))
        : commonSinkType(sinks, valid);
}
export function linkCompatible(node, index, link, valid) {
    if (!link) return true;
    const c = component(node, index);
    return componentsCompatible(c, {sources: [], sinks: []}, valid);
}

export function linkCreatesCycle(graph, link) {
    const origin = getNode(graph, link.origin_id), target = getNode(graph, link.target_id);
    return isSmart(origin) && isSmart(target) && reachesUpstream(origin, link.origin_slot, target, link.target_slot);
}

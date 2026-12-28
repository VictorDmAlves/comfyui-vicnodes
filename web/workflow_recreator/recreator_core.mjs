// Workflow Recreator v1.1.0 — VicNodes
// No server requests, no graph mutations during preflight.
// The only persisted payload is a ComfyUI UI-format workflow snapshot.

const own = (obj, key) => Object.prototype.hasOwnProperty.call(obj ?? {}, key);
const plain = value => value !== null && typeof value === "object" && !Array.isArray(value);
const keyOf = value => String(value);
const findNode = (graph, id) => graph.getNodeById(id) ??
    graph.getNodeById(String(id)) ??
    (Number.isSafeInteger(Number(id)) ? graph.getNodeById(Number(id)) : null);
const badKeys = new Set(["__proto__", "prototype", "constructor"]);
const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const nameOf = n => `${n.title || n.type} (#${n.id})`;

export function snapshot(graph) {
    const data = clone(graph.serialize());
    if (!plain(data) || !Array.isArray(data.nodes) || !Array.isArray(data.links)) {
        throw new Error("Unsupported Workflow format. No nodes were changed.");
    }
    if (data.nodes.some(n => !plain(n) || n.id == null || typeof n.type !== "string")) {
        throw new Error("Invalid or missing node definition in the Workflow.");
    }
    if (new Set(data.nodes.map(n => keyOf(n.id))).size !== data.nodes.length) {
        throw new Error("Duplicate node IDs in the original Workflow.");
    }
    return data;
}

function linkParts(link) {
    if (Array.isArray(link) && link.length >= 6) {
        return [link[0], link[1], link[2], link[3], link[4], link[5]];
    }
    if (plain(link) && own(link, "id") && own(link, "origin_id") && own(link, "target_id")) {
        return [link.id, link.origin_id, link.origin_slot, link.target_id, link.target_slot, link.type];
    }
    throw new Error("Unsupported link format.");
}

function remapLink(link, ids) {
    const [, origin, , target] = linkParts(link);
    if (!ids.has(keyOf(origin)) || !ids.has(keyOf(target))) {
        throw new Error("A link references a node outside the active Workflow.");
    }
    const result = clone(link);
    if (Array.isArray(result)) {
        result[1] = ids.get(keyOf(origin));
        result[3] = ids.get(keyOf(target));
    } else {
        result.origin_id = ids.get(keyOf(origin));
        result.target_id = ids.get(keyOf(target));
    }
    return result;
}

function newIds(data) {
    // Use unused numeric IDs, preserving each original ID's number/string representation.
    // This avoids reusing identity-keyed preview/history caches.
    let last = Math.max(0, Number(data.last_node_id) || 0, Number(data.state?.lastNodeId) || 0);
    const occupied = new Set();
    for (const n of data.nodes) {
        occupied.add(keyOf(n.id));
        const numeric = Number(n.id);
        if (Number.isSafeInteger(numeric) && numeric > last) last = numeric;
    }
    const ids = new Map();
    for (const n of data.nodes) {
        do {
            if (last >= Number.MAX_SAFE_INTEGER - 1) throw new Error("Node ID range exhausted.");
            last++;
        } while (occupied.has(String(last)));
        const id = typeof n.id === "string" ? String(last) : last;
        occupied.add(keyOf(id));
        ids.set(keyOf(n.id), id);
    }
    return { ids, last };
}

const VISUAL_FIELDS = [
    "pos", "size", "flags", "mode", "order", "title", "color", "bgcolor",
    "boxcolor", "shape", "type", "horizontal", "showAdvanced", "title_mode"
];
const SLOT_FIELDS = [
    "name", "type", "label", "localized_name", "shape", "dir", "pos",
    "locked", "removable", "nameLocked", "color_on", "color_off", "optional",
    "slot_index", "link", "links"
];
const LAYOUT_PROPERTIES = new Set([
    "showAdvanced", "show_advanced", "horizontal", "collapsed", "pinned",
    "widget_ue_connectable", "showOutputText", "show_output_text"
]);
// Node Follow Path attaches a persistent path to any node type. Keep it
// only in the keep-values command; reset removes the path configuration.
// Its saved origin is still preserved as the node's canvas position.
const FOLLOW_PATH_PROPERTY = "vic_follow_path";
const FOLLOW_PATH_FIELDS = [
    "version", "enabled", "mode", "origin", "distanceX", "distanceY",
    "directionX", "directionY", "showPath"
];
function followPathConfig(value) {
    if (!plain(value)) return undefined;
    const result = {};
    for (const key of FOLLOW_PATH_FIELDS) {
        if (own(value, key)) result[key] = clone(value[key]);
    }
    return result;
}

const REROUTE_PROPERTIES = new Set([
    "channels", "channel_count", "channelCount", "num_channels", "numChannels",
    "input_count", "output_count", "inputCount", "outputCount", "port_count",
    "channel_types", "channelTypes", "input_types", "output_types"
]);
// Smart Reroute v1.0.2 computes its size from these geometry and routing
// preferences in onConfigure/vicLayout. They are structural, not cache data.
// Preserve them in both modes, while keeping the fresh version and internal state.
const VIC_REROUTE_LAYOUT_PROPERTIES = new Set([
    "vic_display", "vic_orientation", "vic_manual_width", "vic_extra_height",
    "vic_orientation_sizes", "vic_labels", "vic_body_color", "vic_auto_add"
]);
const ANY_SWITCH_TYPE = "VIC_ImageTextTools_AnySwitch";
const NATIVE_MATCH_SWITCH_TYPES = new Set(["ComfySwitchNode", "ComfySoftSwitchNode"]);
const UNIFIED_SAMPLER_TYPE = "VicUnifiedSamplerSelector";

// The selector's real onSerialize/onConfigure contract is the two backend
// widget values [sampler_name, settings_json]. Visible controls and the
// WeakMap bank are rebuilt from that payload; assigning widgets individually
// leaves the bank stale, and its onSerialize then overwrites settings_json.
function unifiedSamplerValues(node) {
    const values = node.widgets_values;
    if (!Array.isArray(values) || values.length !== 2 ||
        typeof values[0] !== "string" || !values[0] ||
        typeof values[1] !== "string" || values[1].length > 65536) {
        throw new Error(`Invalid Unified Sampler Selector values: ${nameOf(node)}.`);
    }
    let bank;
    try { bank = JSON.parse(values[1]); }
    catch { throw new Error(`Invalid Unified Sampler Selector settings: ${nameOf(node)}.`); }
    if (!plain(bank)) throw new Error(`Invalid Unified Sampler Selector settings: ${nameOf(node)}.`);
    return { values, bank };
}
function canonicalJson(value) {
    if (Array.isArray(value)) return value.map(canonicalJson);
    if (plain(value)) return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalJson(value[key])]));
    return value;
}
function sameUnifiedSamplerValues(expected, actual) {
    const a = unifiedSamplerValues(expected);
    const b = unifiedSamplerValues(actual);
    return a.values[0] === b.values[0] && same(canonicalJson(a.bank), canonicalJson(b.bank));
}
// Fast Groups Control stores editable panel preferences in properties.fgc,
// not in LiteGraph widgets. Only these known settings and group locators belong
// to the value-preserving mode; unknown runtime metadata is not copied.
const FGC_TYPES = new Set([
    "Fast Groups Control - Bypasser", "Fast Groups Control - Muter",
    "Vic Fast Groups Bypasser", "Vic Fast Groups Muter"
]);
// rgthree's group rows are derived from the actual modes of group members.
// They all share one widget name, are created by the group service after
// configuration, and are deliberately not serialized as independent values.
const RGTHREE_GROUP_TYPES = new Set([
    "Fast Groups Bypasser (rgthree)", "Fast Groups Muter (rgthree)",
    "Fast Groups Bypasser", "Fast Groups Muter"
]);
const RGTHREE_GROUP_ROW = /^RGTHREE_TOGGLE_AND_NAV(?:#\d+)*$/;
const isRgthreeGroupController = node =>
    [node.type, node.comfyClass, node.constructor?.type].some(type => RGTHREE_GROUP_TYPES.has(type)) ||
    // Fallback for a registered alias: these are non-persisted virtual rows
    // from the group controller, not editable values to restore.
    (node.serialize_widgets === false && typeof node.refreshWidgets === "function" &&
        Array.from(node.widgets ?? []).some(w =>
            RGTHREE_GROUP_ROW.test(w?.name ?? "") && typeof w?.doModeChange === "function"));
const RGTHREE_GROUP_SETTINGS = new Map([
    ["sort", "string"], ["customSortAlphabet", "string"],
    ["matchTitle", "string"], ["matchColors", "string"],
    ["showNav", "boolean"], ["showAllGraphs", "boolean"],
    ["toggleRestriction", "string"]
]);
const FGC_SETTINGS = [
    "sort", "customAlphabet", "matchTitle", "matchColors", "showNav",
    "showAllGraphs", "compact"
];
const FGC_GROUP_FIELDS = [
    "key", "visible", "pinned", "locked", "alias", "order",
    "path", "title", "x", "y", "nativeKey"
];

function copyFastGroupsSettings(previous, defaults, keepValues) {
    const result = plain(defaults) ? clone(defaults) : {};
    if (!plain(previous)) return result;
    // Manual sizing is a layout preference; both commands preserve it.
    if (typeof previous.userSized === "boolean") result.userSized = previous.userSized;
    if (!keepValues) return result;
    for (const key of FGC_SETTINGS) {
        const value = previous[key];
        if (typeof value === "string" || typeof value === "boolean") result[key] = value;
    }
    if (Array.isArray(previous.groups)) {
        result.groups = previous.groups.filter(plain).map(group => {
            const record = {};
            for (const key of FGC_GROUP_FIELDS) {
                if (!own(group, key)) continue;
                const value = group[key];
                if (value === null || typeof value === "string" ||
                    typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))) {
                    record[key] = value;
                }
            }
            return record;
        });
    }
    return result;
}
const META_NAME = /^(?:_.*|(?:node[_ -]?)?(?:metadata|cache|gallery|preview|history|session[_ -]?id|instance[_ -]?id|uuid)(?:[_ -].*)?)$/i;
const NOTE_TYPES = /^(?:note|markdownnote|markdown note)$/i;

function mergeSlots(original, defaults) {
    if (!Array.isArray(original)) return clone(defaults ?? []);
    const available = (defaults ?? []).map(slot => ({slot, used: false}));
    return original.map(old => {
        if (!plain(old)) throw new Error("Invalid input/output definition.");
        const match = available.find(x => !x.used && x.slot?.name === old.name && same(x.slot?.type, old.type))
            ?? available.find(x => !x.used && x.slot?.name === old.name);
        if (match) match.used = true;
        const next = match ? clone(match.slot) : {};
        // Keep original port layout; don't copy arbitrary old slot metadata.
        for (const field of SLOT_FIELDS) {
            if (own(old, field)) next[field] = clone(old[field]);
        }
        if (own(old, "widget")) {
            const widget = old.widget;
            if (plain(widget) && typeof widget.name === "string") {
                next.widget = { name: widget.name };
            }
        }
        return next;
    });
}

// Native seed controls are persisted in Workflow JSON even though the
// control combo is intentionally omitted from the execution/API prompt.
// Recognize them across node packs without allowing unrelated UI/cache widgets.
function nativeWidgetKind(widget) {
    const name = widget?.name;
    if (typeof name !== "string") return null;
    if (/(?:^|[_. -])control[_ -](?:after|before)[_ -]generate$/i.test(name)) return "control";
    if (/(?:^|[_ -])seed(?:[_ -]?\d+)?$/i.test(name)) return "seed";
    return null;
}

function validNativeValue(kind, value) {
    if (kind === "control") return typeof value === "string" &&
        /^(fixed|randomize|increment|decrement)$/i.test(value);
    if (kind === "seed") return (typeof value === "number" && Number.isInteger(value) && value >= 0) ||
        (typeof value === "string" && /^\d+$/.test(value));
    return false;
}

function userWidget(widget, value) {
    if (!widget || typeof widget.name !== "string" || !widget.name || META_NAME.test(widget.name)) return false;
    const t = String(widget.type ?? "").toLowerCase();
    if (["button", "image", "imageupload", "preview"].includes(t)) return false;
    // The direct flag excludes the widget from Workflow serialization; honor it.
    if (widget.serialize === false || widget.options?.readOnly === true ||
        widget.options?.readonly === true || widget.readOnly === true) return false;
    const kind = nativeWidgetKind(widget);
    if (kind && validNativeValue(kind, value)) {
        // Seed fallbacks can be hidden/converted, and native control combos
        // set options.serialize=false only to exclude themselves from prompts.
        return true;
    }
    if (t === "hidden" || widget.options?.serialize === false) return false;
    return value !== undefined && typeof value !== "function";
}

function widgetEntries(node) {
    const counts = new Map();
    const rgthreeGroups = isRgthreeGroupController(node);
    return Array.from(node.widgets ?? []).flatMap((widget, index) => {
        if (!widget || typeof widget.name !== "string") return [];
        // Frontend versions may disambiguate duplicate widget names with #1, #2, ...
        if (rgthreeGroups && RGTHREE_GROUP_ROW.test(widget.name)) return [];
        const count = counts.get(widget.name) ?? 0;
        counts.set(widget.name, count + 1);
        return [{widget, index, key: `${widget.name}\u0000${count}`}];
    });
}

// Match a live widget to its serialized Workflow value, not its execution/API
// input. Classic full-index arrays, older compacted arrays, and named records
// are supported; ambiguous layouts fall back to the live widget value.
function serializedWidgetSlot(data, node, entry) {
    const values = data?.widgets_values;
    const widgets = Array.from(node.widgets ?? []);
    if (Array.isArray(values)) {
        if (values.length === widgets.length) return { values, key: entry.index };
        const persisted = widgets.map((widget, index) => ({widget, index}))
            .filter(({widget}) => widget && widget.serialize !== false);
        if (values.length === persisted.length) {
            const key = persisted.findIndex(item => item.index === entry.index);
            if (key >= 0) return { values, key };
        }
    } else if (plain(values) && own(values, entry.widget.name) &&
        widgets.filter(w => w?.name === entry.widget.name).length === 1) {
        return { values, key: entry.widget.name };
    }
    return null;
}

function sourceWidgetValue(data, node, entry) {
    const kind = nativeWidgetKind(entry.widget);
    const slot = kind ? serializedWidgetSlot(data, node, entry) : null;
    const named = data?.widgets_values_named;
    const unique = Array.from(node.widgets ?? []).filter(w => w?.name === entry.widget.name).length === 1;
    const saved = kind && unique && plain(named) && own(named, entry.widget.name) ? named[entry.widget.name] : slot?.values[slot.key];
    // A converted seed connected to another node can deliberately serialize as
    // null. Do not turn that omitted widget value into an independent seed.
    if (kind === "seed" && (String(entry.widget.type).toLowerCase() === "hidden" ||
        String(entry.widget.type).toLowerCase().startsWith("converted-widget")) &&
        !validNativeValue(kind, saved) && (slot || entry.widget.options?.serialize === false)) {
        return undefined;
    }
    return validNativeValue(kind, saved) ? saved : entry.widget.value;
}

function orderedWidgetValues(values) {
    // Restore linked generation controls before numeric seeds. A control setter
    // or custom control implementation may alter its target seed.
    const priority = item => item.kind === "control" ? 1 : item.kind === "seed" ? 2 : 0;
    return [...values].sort((a, b) => priority(a) - priority(b));
}

function sameWidgetValue(a, b, kind) {
    if (kind === "seed" && validNativeValue(kind, a) && validNativeValue(kind, b)) {
        return String(a) === String(b); // equivalent numeric/string representation
    }
    return same(a, b);
}

function patchNativeSerializedValues(data, node, expected) {
    const entries = new Map(widgetEntries(node).map(entry => [entry.key, entry]));
    for (const item of expected) {
        if (!item.kind) continue;
        const entry = entries.get(item.key);
        if (!entry || !userWidget(entry.widget, item.value)) continue;
        const slot = serializedWidgetSlot(data, node, entry);
        if (slot) slot.values[slot.key] = clone(item.value);
        if (plain(data.widgets_values_named) && own(data.widgets_values_named, entry.widget.name) &&
            Array.from(node.widgets ?? []).filter(w => w?.name === entry.widget.name).length === 1) {
            data.widgets_values_named[entry.widget.name] = clone(item.value);
        }
    }
}

function valueCopy(value, context) {
    try {
        const result = clone(value);
        if (result === undefined) throw new Error("No JSON value");
        return result;
    } catch {
        throw new Error(`Cannot safely preserve a widget value in ${context}.`);
    }
}

function copyEditableProperties(original, defaults, live, fresh, keepValues) {
    const result = clone(defaults ?? {});
    const declared = new Set([
        ...(Array.isArray(live.properties_info) ? live.properties_info : []),
        ...(Array.isArray(fresh.properties_info) ? fresh.properties_info : [])
    ].map(x => x?.name).filter(x => typeof x === "string"));
    const smartReroute = live.isVicSmartReroute === true || /smart.?reroute/i.test(live.type ?? "");
    const rgthreeGroups = isRgthreeGroupController(live);
    for (const [key, value] of Object.entries(original ?? {})) {
        if (badKeys.has(key)) continue;
        if (key === FOLLOW_PATH_PROPERTY) {
            if (keepValues) {
                const config = followPathConfig(value);
                if (config) result[key] = config;
            } else {
                // A fresh node has no assigned follow trajectory. Remove all
                // path settings, not just the enabled flag or its preview.
                delete result[key];
            }
            continue;
        }
        if (key === "fgc" && FGC_TYPES.has(live.type)) {
            result.fgc = copyFastGroupsSettings(value, result.fgc, keepValues);
            continue;
        }
        if (rgthreeGroups && RGTHREE_GROUP_SETTINGS.has(key)) {
            // rgthree declares these via static @property definitions rather
            // than necessarily exposing them in properties_info.
            if (keepValues && typeof value === RGTHREE_GROUP_SETTINGS.get(key)) result[key] = clone(value);
            continue;
        }
        const structural = LAYOUT_PROPERTIES.has(key) ||
          (smartReroute && (REROUTE_PROPERTIES.has(key) || VIC_REROUTE_LAYOUT_PROPERTIES.has(key)));
        const editable = keepValues && !META_NAME.test(key) &&
          (declared.has(key) || (NOTE_TYPES.test(live.type ?? "") && ["text", "value"].includes(key)));
        if (structural || editable) result[key] = clone(value);
    }
    return result;
}

function planNode(old, live, fresh, id, keepValues) {
    if (!fresh || typeof fresh.serialize !== "function") {
        throw new Error(`Cannot recreate ${nameOf(old)}. Its node type is not available.`);
    }
    // Set values only on a newly instantiated, detached node. Never reuse the old object.
    const expected = [];
    const unifiedSampler = old.type === UNIFIED_SAMPLER_TYPE;
    if (keepValues && !unifiedSampler) {
        const byKey = new Map(widgetEntries(fresh).map(entry => [entry.key, entry]));
        for (const entry of widgetEntries(live)) {
            const source = sourceWidgetValue(old, live, entry);
            if (!userWidget(entry.widget, source)) continue;
            const kind = validNativeValue(nativeWidgetKind(entry.widget), source)
                ? nativeWidgetKind(entry.widget) : null;
            expected.push({ key: entry.key, name: entry.widget.name,
                value: valueCopy(source, nameOf(old)), kind });
        }
        for (const item of orderedWidgetValues(expected)) {
            const match = byKey.get(item.key);
            if (match && userWidget(match.widget, item.value)) {
                match.widget.value = clone(item.value);
            }
            // Late-created widgets are checked/restored after graph configuration.
        }
    }
    const next = clone(fresh.serialize());
    if (!plain(next)) throw new Error(`Cannot serialize fresh ${nameOf(old)}.`);
    if (unifiedSampler) {
        // Preserve the complete serialized bank in keep-values mode, not just
        // the selected sampler's visible controls. Reset keeps the freshly
        // constructed node's own current defaults. No later widget replay.
        next.widgets_values = clone(unifiedSamplerValues(keepValues ? old : next).values);
    } else if (!keepValues) {
        for (const entry of widgetEntries(fresh)) {
            const source = sourceWidgetValue(next, fresh, entry);
            if (!userWidget(entry.widget, source)) continue;
            const kind = validNativeValue(nativeWidgetKind(entry.widget), source)
                ? nativeWidgetKind(entry.widget) : null;
            expected.push({ key: entry.key, name: entry.widget.name,
                value: valueCopy(source, nameOf(old)), kind });
        }
    }
    // Detached node widget values and serialized defaults can disagree in the
    // frontend's value store. Seed and control values must also be in the
    // candidate payload, before the node is configured under a new ID.
    patchNativeSerializedValues(next, fresh, expected);
    next.id = id;
    for (const field of VISUAL_FIELDS) {
        if (own(old, field)) next[field] = clone(old[field]);
    }
    next.inputs = mergeSlots(old.inputs, next.inputs);
    next.outputs = mergeSlots(old.outputs, next.outputs);
    next.properties = copyEditableProperties(old.properties, next.properties, live, fresh, keepValues);

    // PrimitiveNode's widgets are created on connection rather than in its constructor.
    if (keepValues && old.type === "PrimitiveNode" && Array.isArray(old.widgets_values)) {
        next.widgets_values = clone(old.widgets_values);
    }

    // A frontend-only extension can serialize additional defaults. Keep its new
    // defaults from fresh.serialize(), but never copy arbitrary old top-level data.
    return { next, expected };
}

export function buildCandidate(original, graph, createNode, keepValues) {
    if (original.definitions?.subgraphs?.length || original.subgraphs?.length ||
        (plain(original.definitions?.subgraphs) && Object.keys(original.definitions.subgraphs).length)) {
        throw new Error("Workflows containing subgraph definitions are not supported in v1.0.");
    }
    const { ids, last } = newIds(original);
    const candidate = clone(original);
    const expected = new Map();
    candidate.nodes = original.nodes.map(old => {
        const live = findNode(graph, old.id);
        if (!live || live.type !== old.type) throw new Error(`Cannot inspect ${nameOf(old)}.`);
        if (live.isSubgraphNode === true || live.subgraph) {
            throw new Error("Subgraph nodes are not supported in v1.0.");
        }
        let fresh;
        try { fresh = createNode(old.type); }
        catch (error) { throw new Error(`Cannot create ${nameOf(old)}: ${error?.message ?? error}`); }
        const id = ids.get(keyOf(old.id));
        const planned = planNode(old, live, fresh, id, keepValues);
        expected.set(keyOf(id), planned.expected);
        return planned.next;
    });
    candidate.links = original.links.map(link => remapLink(link, ids));
    if (own(candidate, "last_node_id")) candidate.last_node_id = last;
    if (plain(candidate.state) && own(candidate.state, "lastNodeId")) candidate.state.lastNodeId = last;
    // Native groups are spatial. Some extensions additionally store a list of members.
    for (const group of candidate.groups ?? []) {
        for (const name of ["nodes", "node_ids", "nodeIds"]) {
            if (Array.isArray(group[name]) && group[name].every(v => typeof v === "number" || typeof v === "string")) {
                group[name] = group[name].map(id => ids.get(keyOf(id)) ?? id);
            }
        }
    }
    validateTopology(candidate);
    return { candidate, ids, expected };
}

function idList(value) {
    return Array.isArray(value) ? value.map(keyOf).sort() : [];
}

export function validateTopology(data) {
    const nodes = new Map(data.nodes.map(n => [keyOf(n.id), n]));
    const links = new Map();
    const usedInput = new Set();
    for (const link of data.links) {
        const [id, origin, out, target, input] = linkParts(link);
        const src = nodes.get(keyOf(origin));
        const dst = nodes.get(keyOf(target));
        if (links.has(keyOf(id))) throw new Error(`Duplicate link #${id}.`);
        links.set(keyOf(id), { origin: keyOf(origin), out, target: keyOf(target), input });
        if (!Number.isInteger(out) || !Number.isInteger(input) || !src?.outputs?.[out] || !dst?.inputs?.[input]) {
            throw new Error(`Invalid endpoint in link #${id}.`);
        }
        const endpoint = `${keyOf(target)}:${input}`;
        if (usedInput.has(endpoint)) throw new Error(`Multiple links target the same input in link #${id}.`);
        usedInput.add(endpoint);
        if (keyOf(dst.inputs[input].link) !== keyOf(id) ||
            !idList(src.outputs[out].links).includes(keyOf(id))) {
            throw new Error(`Inconsistent slot references in link #${id}.`);
        }
    }
    // Avoid retaining dangling slot references when rebuilding.
    for (const node of data.nodes) {
        for (const [index, slot] of (node.inputs ?? []).entries()) {
            if (slot.link != null) {
                const edge = links.get(keyOf(slot.link));
                if (!edge || edge.target !== keyOf(node.id) || edge.input !== index) {
                    throw new Error(`Dangling or mismatched input link in ${nameOf(node)}.`);
                }
            }
        }
        for (const [index, slot] of (node.outputs ?? []).entries()) {
            const refs = slot.links ?? [];
            if (new Set(refs.map(keyOf)).size !== refs.length || refs.some(id => {
                const edge = links.get(keyOf(id));
                return !edge || edge.origin !== keyOf(node.id) || edge.out !== index;
            })) {
                throw new Error(`Dangling or mismatched output link in ${nameOf(node)}.`);
            }
        }
    }
}

function linkSignature(data) {
    return data.links.map(link => {
        const [id, a, as, b, bs, t] = linkParts(link);
        return JSON.stringify([keyOf(id), keyOf(a), as, keyOf(b), bs, t]);
    }).sort();
}

function slotSignature(slots, input) {
    return (slots ?? []).map(slot => [slot.name, slot.type,
        input ? (slot.link == null ? null : keyOf(slot.link)) : idList(slot.links)]);
}

function numericPair(value) {
    // LiteGraph uses arrays and Float32Arrays for live geometry.
    if (!value || typeof value !== "object") return [];
    const x = value[0], y = value[1];
    return typeof x === "number" && typeof y === "number" && Number.isFinite(x) && Number.isFinite(y)
        ? [x, y] : [];
}

function pairEqual(a, b) {
    const x = numericPair(a), y = numericPair(b);
    return x.length === 2 && y.length === 2 && x.every((v, i) => Math.abs(v - y[i]) <= 0.51);
}

// FGC schedules a refresh with requestAnimationFrame, later than the ordinary
// post-configure microtask. Refresh only these known controllers now so group
// records and automatic panel sizing settle before geometry validation.
function settleFastGroupsPanels(graph, expected, onFailure = null) {
    for (const saved of expected.nodes) {
        if (!FGC_TYPES.has(saved.type)) continue;
        const live = findNode(graph, saved.id);
        if (typeof live?.fgcRefresh !== "function") continue;
        // fgcRefresh reads node modes and rediscovers groups. It does not apply
        // a group action or change the bypass/mute mode of any member.
        try {
            live.fgcRefresh();
            const cfg = live.properties?.fgc;
            if (plain(cfg) && !cfg.userSized && !pairEqual(live.size, saved.size)) {
                // Resetting filters or compact mode may change the preferred height.
                // Retain the original dimensions even after later refreshes.
                cfg.userSized = true;
            }
        } catch (error) {
            if (!onFailure) throw error;
            onFailure(saved.id, error);
        }
    }
}

// Any Switch resolves dynamic input count and socket types in a zero-delay
// timer. Its graph-wide timer can enqueue a second wave of node refreshes.
// Await those waves (including a follow-up refresh from port changes) before
// comparing serialized ports, or restoring the original dimensions.
async function settleAnySwitchPorts(data) {
    if (!data.nodes.some(node => node.type === ANY_SWITCH_TYPE)) return;
    for (let i = 0; i < 3; i++) {
        await new Promise(resolve => setTimeout(resolve, 0));
    }
}

// ComfyUI V3 MatchType and Autogrow inputs can be initialized in a
// requestAnimationFrame callback. Promise microtasks and zero-delay timers
// alone do not allow those callbacks to resolve their connected socket types.
function hasNativeDynamicPorts(graph, data) {
    return data.nodes.some(saved => {
        const live = findNode(graph, saved.id);
        const dynamic = live?.comfyDynamic;
        return NATIVE_MATCH_SWITCH_TYPES.has(saved.type) ||
            (plain(dynamic?.matchType) && Object.keys(dynamic.matchType).length > 0) ||
            (plain(dynamic?.autogrow) && Object.keys(dynamic.autogrow).length > 0) ||
            (saved.inputs ?? []).some(slot =>
                slot.type === "COMFY_MATCHTYPE_V3" || slot.type === "COMFY_AUTOGROW_V3");
    });
}
function nextAnimationFrame() {
    // The timer is a bounded fallback for a hidden or throttled browser tab.
    if (typeof globalThis.requestAnimationFrame !== "function") {
        return new Promise(resolve => setTimeout(resolve, 0));
    }
    return new Promise(resolve => {
        let settled = false;
        let frame = null;
        const finish = () => {
            if (settled) return;
            settled = true;
            clearTimeout(timeout);
            if (frame != null) globalThis.cancelAnimationFrame?.(frame);
            resolve();
        };
        const timeout = setTimeout(finish, 120);
        frame = globalThis.requestAnimationFrame(finish);
    });
}
function samePortEndpoints(saved, live) {
    // Replaying a callback cannot be used to conceal changed names, order,
    // port counts or links. The ordinary topology validator remains strict.
    for (const [field, input] of [["inputs", true], ["outputs", false]]) {
        const before = slotSignature(saved[field], input).map(([name, , refs]) => [name, refs]);
        const after = slotSignature(live[field], input).map(([name, , refs]) => [name, refs]);
        if (!same(before, after)) return false;
    }
    return true;
}
function replayUnsettledMatchTypes(graph, data, onFailure = null) {
    // Fallback for a frontend that did not run its scheduled MatchType
    // callback after direct graph.configure(). Use only its actual runtime
    // MatchType groups, input slots and links. Do not forge types or links.
    const inputKind = globalThis.LiteGraph?.INPUT;
    if (inputKind == null) return false;
    let replayed = false;
    for (const saved of data.nodes) {
        const live = findNode(graph, saved.id);
        const groups = live?.comfyDynamic?.matchType;
        if (!plain(groups) || typeof live.getInputLink !== "function" ||
            typeof live.onConnectionsChange !== "function" ||
            !samePortEndpoints(saved, live)) continue;
        if (same(slotSignature(saved.inputs, true), slotSignature(live.inputs, true)) &&
            same(slotSignature(saved.outputs, false), slotSignature(live.outputs, false))) continue;
        const names = new Set(Object.values(groups).filter(plain).flatMap(group => Object.keys(group)));
        const connectedInputs = [];
        for (const [index, slot] of (live.inputs ?? []).entries()) {
            if (!names.has(slot.name)) continue;
            const link = live.getInputLink(index);
            if (link && keyOf(link.id) === keyOf(saved.inputs[index].link)) {
                connectedInputs.push({index, slot, link});
            }
        }
        try {
            for (const {index, slot, link} of connectedInputs) {
                live.onConnectionsChange(inputKind, index, true, link, slot);
                replayed = true;
            }
        } catch (error) {
            if (!onFailure) throw error;
            onFailure(saved.id, error);
        }
    }
    return replayed;
}
async function settleDynamicPorts(graph, data, replay = false, onFailure = null) {
    const nativeDynamic = hasNativeDynamicPorts(graph, data);
    const anySwitch = data.nodes.some(node => node.type === ANY_SWITCH_TYPE);
    if (anySwitch) await settleAnySwitchPorts(data);
    if (!nativeDynamic) return;
    // A second frame handles cascaded MatchType nodes and native port UI
    // updates queued by the first frame. Allow the existing callbacks to run.
    await nextAnimationFrame();
    await nextAnimationFrame();
    if (replay && replayUnsettledMatchTypes(graph, data, onFailure)) {
        await nextAnimationFrame();
    }
    // Native switch updates can trigger downstream Any Switch timer refreshes.
    if (anySwitch) await settleAnySwitchPorts(data);
}

/**
 * Some custom nodes recompute geometry in onConfigure or when a widget is
 * restored. Use their existing resize contract AFTER these callbacks instead
 * of assuming serialization alone will restore their manual size.
 * Never bypass an explicit custom resize handler.
 */
export function restoreGeometry(graph, expected) {
    for (const saved of expected.nodes) {
        const live = findNode(graph, saved.id);
        if (!live) throw new Error(`Cannot restore geometry of ${nameOf(saved)}.`);
        const pos = numericPair(saved.pos), size = numericPair(saved.size);
        if (pos.length !== 2 || size.length !== 2 || size.some(v => v < 0)) {
            throw new Error(`Invalid saved geometry: ${nameOf(saved)}.`);
        }
        if (!pairEqual(live.size, size)) {
            if (typeof live.setSize === "function") {
                live.setSize([...size]);
            } else {
                // Fallback for classic frontend nodes without setSize().
                live.size = [...size];
            }
        }
        if (!pairEqual(live.pos, pos)) live.pos = [...pos];
    }
}

function groupSignature(groups) {
    return (groups ?? []).map(g => JSON.stringify([
        g.id ?? null, g.title, g.bounding ?? g.pos, g.size ?? null, g.color ?? null,
        ...["nodes", "node_ids", "nodeIds"].map(key => Array.isArray(g[key]) ?
            g[key].map(keyOf).sort() : null)
    ])).sort();
}

function verifyGraphStructure(expected, actual) {
    validateTopology(actual);
    if (actual.nodes.length !== expected.nodes.length || !same(linkSignature(expected), linkSignature(actual))) {
        throw new Error("The reconstructed node/link topology differs from the original.");
    }
    if (!same(groupSignature(expected.groups), groupSignature(actual.groups))) {
        throw new Error("Group geometry or membership could not be preserved.");
    }
    // Native reroute chains are serialized at graph level. Verify no reroute was lost.
    const aReroutes = actual.reroutes ?? actual.extra?.reroutes ?? [];
    const eReroutes = expected.reroutes ?? expected.extra?.reroutes ?? [];
    if (!same(aReroutes, eReroutes)) throw new Error("A native reroute chain changed during recreation.");
}

function verifyNode(node, current) {
    if (!current || current.type !== node.type) {
        throw new Error(`Node or port layout changed: ${nameOf(node)} (node missing or type changed).`);
    }
    for (const [field, input] of [["inputs", true], ["outputs", false]]) {
        const before = slotSignature(node[field], input);
        const after = slotSignature(current[field], input);
        if (!same(before, after)) {
            throw new Error(`Node or port layout changed: ${nameOf(node)} (${field}: expected ${JSON.stringify(before)}, got ${JSON.stringify(after)}).`);
        }
    }
    if (node.type === UNIFIED_SAMPLER_TYPE && !sameUnifiedSamplerValues(node, current)) {
        throw new Error(`Unified Sampler Selector values changed: ${nameOf(node)}.`);
    }
    if (!same(followPathConfig(node.properties?.[FOLLOW_PATH_PROPERTY]),
              followPathConfig(current.properties?.[FOLLOW_PATH_PROPERTY]))) {
        throw new Error(`Follow Path configuration changed: ${nameOf(node)}.`);
    }
    for (const field of ["mode", "title", "color", "bgcolor", "boxcolor", "shape"]) {
        if (own(node, field) && !same(node[field], current[field])) {
            throw new Error(`Node ${field} changed: ${nameOf(node)}.`);
        }
    }
    for (const flag of ["pinned", "collapsed"]) {
        if (!!node.flags?.[flag] !== !!current.flags?.[flag]) {
            throw new Error(`Node ${flag} state changed: ${nameOf(node)}.`);
        }
    }
    if (!pairEqual(current.pos, node.pos)) {
        throw new Error(`Node position changed: ${nameOf(node)} (expected ${JSON.stringify(node.pos)}, got ${JSON.stringify(current.pos)}).`);
    }
    if (!pairEqual(current.size, node.size)) {
        throw new Error(`Node size changed: ${nameOf(node)} (expected ${JSON.stringify(node.size)}, got ${JSON.stringify(current.size)}).`);
    }
}

export function verifyReconstruction(expected, actual) {
    verifyGraphStructure(expected, actual);
    const byId = new Map(actual.nodes.map(n => [keyOf(n.id), n]));
    for (const node of expected.nodes) verifyNode(node, byId.get(keyOf(node.id)));
}

export function restoreWidgetValues(graph, expected) {
    for (const [id, values] of expected) {
        // All supported frontend variants accept the serialized ID from the graph.
        const node = findNode(graph, id);
        if (!node) throw new Error(`Recreated node #${id} could not be found.`);
        const getEntries = () => new Map(widgetEntries(node).map(e => [e.key, e]));
        for (const item of orderedWidgetValues(values)) {
            const itemEntry = getEntries().get(item.key);
            if (!itemEntry || !userWidget(itemEntry.widget, item.value)) {
                throw new Error(`Cannot restore "${item.name}" on ${nameOf(node)}.`);
            }
            if (!sameWidgetValue(itemEntry.widget.value, item.value, item.kind)) {
                itemEntry.widget.value = clone(item.value);
            }
            if (!sameWidgetValue(itemEntry.widget.value, item.value, item.kind)) {
                throw new Error(`Widget "${item.name}" rejected its original value on ${nameOf(node)}.`);
            }
        }
        // A later value assignment can affect an earlier widget in custom nodes.
        const final = getEntries();
        for (const item of values) {
            if (!sameWidgetValue(final.get(item.key)?.widget?.value, item.value, item.kind)) {
                throw new Error(`Widget "${item.name}" changed after restoration on ${nameOf(node)}.`);
            }
        }
    }
}

// Validate the persisted values as well as the live widget state after deferred
// node callbacks. A visually restored seed is not enough if saving the
// recreated Workflow would still write its constructor defaults.
function verifyNativeWidgetValues(graph, actual, expected) {
    const records = new Map(actual.nodes.map(n => [keyOf(n.id), n]));
    for (const [id, items] of expected) {
        const native = items.filter(item => item.kind);
        if (!native.length) continue;
        const node = findNode(graph, id);
        if (!node) throw new Error(`Recreated node #${id} could not be found.`);
        const entries = new Map(widgetEntries(node).map(entry => [entry.key, entry]));
        for (const item of native) {
            const entry = entries.get(item.key);
            if (!entry || !sameWidgetValue(entry.widget.value, item.value, item.kind)) {
                throw new Error(`Seed/control "${item.name}" changed after recreation on ${nameOf(node)}.`);
            }
            const slot = serializedWidgetSlot(records.get(keyOf(id)), node, entry);
            if (slot && !sameWidgetValue(slot.values[slot.key], item.value, item.kind)) {
                throw new Error(`Seed/control "${item.name}" could not be saved on ${nameOf(node)}.`);
            }
            const named = records.get(keyOf(id))?.widgets_values_named;
            if (plain(named) && own(named, item.name) &&
                Array.from(node.widgets ?? []).filter(w => w?.name === item.name).length === 1 &&
                !sameWidgetValue(named[item.name], item.value, item.kind)) {
                throw new Error(`Seed/control "${item.name}" could not be saved by name on ${nameOf(node)}.`);
            }
        }
    }
}

function verifyRollback(original, restored) {
    verifyReconstruction(original, restored);
    const byId = new Map(restored.nodes.map(n => [keyOf(n.id), n]));
    for (const old of original.nodes) {
        const current = byId.get(keyOf(old.id));
        // Unified Sampler Selector's bank was already compared semantically
        // by verifyReconstruction; JSON object key order is not a value change.
        if ((old.type !== UNIFIED_SAMPLER_TYPE && !same(old.widgets_values, current?.widgets_values)) ||
            !same(canonicalJson(old.widgets_values_named), canonicalJson(current?.widgets_values_named)) ||
            !same(canonicalJson(old.properties), canonicalJson(current?.properties))) {
            throw new Error(`Stored values or properties were not fully restored on ${nameOf(old)}.`);
        }
    }
}

export async function recreate(graph, createNode, keepValues, hooks = {}) {
    let original = snapshot(graph);
    // Take the recovery snapshot from the settled active graph, not a
    // transient port state left by a user's immediately preceding connection.
    if (original.nodes.some(node => node.type === ANY_SWITCH_TYPE) || hasNativeDynamicPorts(graph, original)) {
        await settleDynamicPorts(graph, original);
        original = snapshot(graph);
    }
    if (!original.nodes.length) return { count: 0, ids: new Map() };
    validateTopology(original);
    const { candidate, ids, expected } = buildCandidate(original, graph, createNode, keepValues);
    // Capture a complete, independent serialized backup before the transaction.
    let began = false;
    let mutated = false;
    let historyWarning = null;
    try {
        hooks.before?.();
        began = true;
        mutated = true;
        graph.configure(clone(candidate));
        // Smart Reroute schedules a microtask after configuration to infer
        // channel types, refresh labels, and recompute its geometry.
        await Promise.resolve();
        restoreWidgetValues(graph, expected);
        await Promise.resolve();
        await settleDynamicPorts(graph, candidate, true);
        settleFastGroupsPanels(graph, candidate);
        restoreGeometry(graph, candidate);
        await Promise.resolve();
        const reconstructed = snapshot(graph);
        verifyReconstruction(candidate, reconstructed);
        verifyNativeWidgetValues(graph, reconstructed, expected);
    } catch (error) {
        if (mutated) {
            try {
                graph.configure(clone(original));
                await Promise.resolve();
                await settleDynamicPorts(graph, original, true);
                restoreGeometry(graph, original);
                await Promise.resolve();
                verifyRollback(original, snapshot(graph));
            } catch (rollbackError) {
                // Retain the original data so the UI can offer a recovery download.
                const failure = new Error(`Recreation failed and automatic rollback failed: ${rollbackError?.message ?? rollbackError}. Original error: ${error?.message ?? error}`);
                failure.backup = original;
                failure.cause = error;
                throw failure;
            }
            throw new Error(`Recreation cancelled and original Workflow restored: ${error?.message ?? error}`);
        }
        throw error;
    } finally {
        if (began) {
            try { hooks.after?.(); }
            catch (error) {
                historyWarning = String(error?.message ?? error);
                console.warn("[VicNodes Workflow Recreator] Undo checkpoint failed", error);
            }
        }
    }
    return { count: candidate.nodes.length, ids, historyWarning, backup: historyWarning ? original : undefined };
}

// v1.1 — comparison and selective retry. A failed candidate node keeps its
// original serialized definition and ID; every retry remaps links and groups
// from the original snapshot, never from a partially reconstructed graph.
function reviewPlan(original, graph, createNode, keepValues) {
    if (original.definitions?.subgraphs?.length || original.subgraphs?.length ||
        (plain(original.definitions?.subgraphs) && Object.keys(original.definitions.subgraphs).length)) {
        throw new Error("Workflows containing subgraph definitions are not supported.");
    }
    const {ids, last} = newIds(original);
    const plans = new Map(), skipped = new Map();
    for (const old of original.nodes) {
        const live = findNode(graph, old.id);
        if (live?.isSubgraphNode === true || live?.subgraph) throw new Error("Subgraph nodes are not supported.");
        try {
            if (!live || live.type !== old.type) throw new Error("Original node could not be inspected.");
            plans.set(keyOf(old.id), planNode(old, live, createNode(old.type), ids.get(keyOf(old.id)), keepValues));
        } catch (error) {
            skipped.set(keyOf(old.id), String(error?.message ?? error));
        }
    }
    return {plans, skipped, ids, last};
}

function reviewCandidate(original, plan) {
    const ids = new Map(), expected = new Map();
    const candidate = clone(original);
    candidate.nodes = original.nodes.map(old => {
        const key = keyOf(old.id);
        if (plan.skipped.has(key)) {
            ids.set(key, old.id);
            return clone(old);
        }
        const {next, expected: widgets} = plan.plans.get(key);
        ids.set(key, next.id);
        expected.set(keyOf(next.id), widgets);
        return clone(next);
    });
    candidate.links = original.links.map(link => remapLink(link, ids));
    if (own(candidate, "last_node_id")) candidate.last_node_id = plan.last;
    if (plain(candidate.state) && own(candidate.state, "lastNodeId")) candidate.state.lastNodeId = plan.last;
    for (const group of candidate.groups ?? []) {
        for (const name of ["nodes", "node_ids", "nodeIds"]) {
            if (Array.isArray(group[name]) && group[name].every(v => typeof v === "number" || typeof v === "string")) {
                group[name] = group[name].map(id => ids.get(keyOf(id)) ?? id);
            }
        }
    }
    validateTopology(candidate);
    return {candidate, ids, expected};
}

// All serialized value data, excluding structural/visual fields which are
// independently verified. Include custom top-level persisted state, not only
// ordinary widgets. Values are compared semantically, independent of key order.
const NON_VALUE_FIELDS = new Set([
    ...VISUAL_FIELDS, "id", "inputs", "outputs", "widgets_values", "widgets_values_named", "properties"
]);
function valuePayload(node) {
    return Object.fromEntries(Object.entries(node ?? {}).filter(([key]) => !NON_VALUE_FIELDS.has(key)));
}
function verifySkipped(saved, current) {
    if (saved.type === UNIFIED_SAMPLER_TYPE ? !sameUnifiedSamplerValues(saved, current) :
        !same(canonicalJson(saved.widgets_values), canonicalJson(current.widgets_values))) {
        throw new Error("Original serialized widget values could not be retained.");
    }
    for (const key of ["widgets_values_named", "properties"]) {
        if (!same(canonicalJson(saved[key]), canonicalJson(current[key]))) {
            throw new Error(`Original ${key} could not be retained.`);
        }
    }
    if (!same(canonicalJson(valuePayload(saved)), canonicalJson(valuePayload(current)))) {
        throw new Error("Original custom serialized data could not be retained.");
    }
}

function displayValueFields(data, live) {
    const fields = new Map();
    // Live widget inspection is optional. A third-party getter must not
    // prevent the review from showing its original serialized data.
    let entries = [];
    try { if (live) entries = widgetEntries(live); } catch { /* use serialized data */ }
    const put = (key, label, value) => fields.set(key, {key, label, value: clone(value)});
    const named = plain(data.widgets_values_named) ? data.widgets_values_named : null;
    const values = data.widgets_values;
    if (data.type === UNIFIED_SAMPLER_TYPE) {
        try {
            const {values: pair, bank} = unifiedSamplerValues(data);
            put("widget:sampler", "Sampler", pair[0]);
            put("widget:bank", "Sampler settings", bank);
        } catch { put("widget:raw", "Widget values", values); }
    } else if (Array.isArray(values)) {
        const byIndex = new Map();
        for (const entry of entries) {
            try {
                const slot = serializedWidgetSlot(data, live, entry);
                if (slot?.values === values && Number.isInteger(slot.key)) byIndex.set(slot.key, entry);
            } catch { /* fall back to serialized index */ }
        }
        // V3 serializes a named record alongside the legacy array.
        // Associate it by name when available; do not guess positional names.
        const namedEntries = Object.entries(named ?? {});
        const orderedNames = namedEntries.length === values.length &&
            namedEntries.every(([, v], i) => same(canonicalJson(v), canonicalJson(values[i])));
        const represented = new Set();
        for (const [i, value] of values.entries()) {
            const entry = byIndex.get(i);
            const name = entry?.widget.name ?? (orderedNames ? namedEntries[i][0] : null);
            const key = entry ? `widget:${entry.key}` : name ? `widget:${name}\u00000` : `widget-index:${i}`;
            put(key, name ?? `Widget ${i + 1}`, value);
            if (name && own(named, name) && same(canonicalJson(named[name]), canonicalJson(value))) represented.add(name);
        }
        for (const [name, value] of namedEntries) {
            if (!represented.has(name)) put(`named:${name}`, name + " (named)", value);
        }
    } else {
        const legacy = plain(values) ? values : {};
        for (const [name, value] of Object.entries(legacy)) put(`widget:${name}\u00000`, name, value);
        for (const [name, value] of Object.entries(named ?? {})) {
            if (!own(legacy, name)) put(`widget:${name}\u00000`, name, value);
            else if (!same(canonicalJson(legacy[name]), canonicalJson(value))) put(`named:${name}`, name + " (named)", value);
        }
    }
    if (live && data.type !== UNIFIED_SAMPLER_TYPE) {
        for (const entry of entries) {
            try {
                const key = `widget:${entry.key}`;
                if (fields.has(key) || fields.has(`named:${entry.widget.name}`)) continue;
                const value = sourceWidgetValue(data, live, entry);
                if (userWidget(entry.widget, value)) put(key, entry.widget.name + " (live)", value);
            } catch { /* Non-JSON or inaccessible live state cannot be displayed safely. */ }
        }
    }
    for (const [name, value] of Object.entries(data.properties ?? {})) {
        put(`property:${name}`, `Property · ${name}`, value);
    }
    for (const [name, value] of Object.entries(valuePayload(data))) {
        put(`custom:${name}`, `Data · ${name}`, value);
    }
    return fields;
}

export function captureReviewValues(data, graph) {
    return new Map(data.nodes.map(node => [keyOf(node.id), displayValueFields(node, findNode(graph, node.id))]));
}

export function comparisonRows(original, actual, ids, skipped, before, after) {
    const records = new Map(actual.nodes.map(node => [keyOf(node.id), node]));
    return original.nodes.map(old => {
        const id = keyOf(old.id), nextId = ids.get(id) ?? old.id;
        const current = records.get(keyOf(nextId));
        const a = before.get(id) ?? new Map(), b = after.get(keyOf(nextId)) ?? new Map();
        const fields = [...new Set([...a.keys(), ...b.keys()])].map(key => {
            const x = a.get(key), y = b.get(key);
            return {key, label: x?.label ?? y?.label,
                before: x?.value, after: y?.value, hasBefore: !!x, hasAfter: !!y,
                changed: !x || !y || !same(canonicalJson(x.value), canonicalJson(y.value))};
        });
        const changes = fields.filter(field => field.changed).length;
        return {id: old.id, nextId, title: old.title || old.type, type: old.type,
            afterTitle: current?.title || current?.type || old.title || old.type,
            status: skipped.has(id) ? "skipped" : changes ? "changed" : "same",
            reason: skipped.get(id), changes, fields};
    }).sort((a, b) => String(a.id).localeCompare(String(b.id), undefined, {numeric: true}));
}

function checkExpectedWidgetValues(graph, actual, id, items) {
    const node = findNode(graph, id);
    const entries = new Map(widgetEntries(node).map(entry => [entry.key, entry]));
    for (const item of items) {
        const entry = entries.get(item.key);
        if (!entry || !sameWidgetValue(entry.widget.value, item.value, item.kind)) {
            throw new Error(`Widget "${item.name}" changed after recreation on ${nameOf(node)}.`);
        }
    }
    verifyNativeWidgetValues(graph, actual, new Map([[id, items]]));
}

async function restoreReviewBackup(graph, original) {
    graph.configure(clone(original));
    await Promise.resolve();
    await settleDynamicPorts(graph, original, true);
    restoreGeometry(graph, original);
    await Promise.resolve();
    const restored = snapshot(graph);
    verifyRollback(original, restored);
    const records = new Map(restored.nodes.map(n => [keyOf(n.id), n]));
    for (const old of original.nodes) verifySkipped(old, records.get(keyOf(old.id)));
}

// Review runs while a single history transaction is open. The UI must block
// canvas interaction until the decision. A rejected review restores the
// verified snapshot directly (rather than synthesize a keyboard shortcut).
export async function reviewRecreation(graph, createNode, keepValues, hooks = {}) {
    let original = snapshot(graph);
    if (original.nodes.some(node => node.type === ANY_SWITCH_TYPE) || hasNativeDynamicPorts(graph, original)) {
        await settleDynamicPorts(graph, original);
        original = snapshot(graph);
    }
    validateTopology(original);
    const before = captureReviewValues(original, graph);
    const plan = reviewPlan(original, graph, createNode, keepValues);
    let began = false, mutated = false, historyWarning = null, applied = false, restoreAttempted = false;
    let ids = new Map(original.nodes.map(n => [keyOf(n.id), n.id]));
    let actual = original, rows = [], candidate = original, expected = new Map();

    async function restore() {
        restoreAttempted = true;
        hooks.guard?.(); // Never overwrite a different, newly opened Workflow.
        await restoreReviewBackup(graph, original);
        mutated = false;
        actual = snapshot(graph);
    }
    try {
        while (plan.skipped.size < original.nodes.length) {
            hooks.guard?.();
            ({candidate, ids, expected} = reviewCandidate(original, plan));
            hooks.progress?.(plan.skipped.size, original.nodes.length);
            if (!began) { hooks.before?.(); began = true; }
            mutated = true;
            graph.configure(clone(candidate));
            await Promise.resolve();

            // Collect all attributable errors in this pass, then exclude them
            // together. Global configure errors are not guessed from strings.
            const failed = new Map();
            const originalsByCandidate = new Map([...ids].map(([old, next]) => [keyOf(next), old]));
            const recordFailure = (candidateId, error) => failed.set(
                originalsByCandidate.get(keyOf(candidateId)),
                String(error?.message ?? error)
            );
            for (const [id, items] of expected) {
                try { restoreWidgetValues(graph, new Map([[id, items]])); }
                catch (error) { recordFailure(id, error); }
            }
            await Promise.resolve();
            await settleDynamicPorts(graph, candidate, true, recordFailure);
            settleFastGroupsPanels(graph, candidate, recordFailure);
            for (const saved of candidate.nodes) {
                try { restoreGeometry(graph, {nodes: [saved]}); }
                catch (error) { recordFailure(saved.id, error); }
            }
            await Promise.resolve();
            actual = snapshot(graph);
            const byId = new Map(actual.nodes.map(n => [keyOf(n.id), n]));
            for (const saved of candidate.nodes) {
                const oldId = originalsByCandidate.get(keyOf(saved.id));
                try {
                    const current = byId.get(keyOf(saved.id));
                    verifyNode(saved, current);
                    if (plan.skipped.has(oldId)) verifySkipped(saved, current);
                    else checkExpectedWidgetValues(graph, actual, keyOf(saved.id), expected.get(keyOf(saved.id)) ?? []);
                } catch (error) { recordFailure(saved.id, error); }
            }
            const newFailures = [...failed].filter(([id]) => id != null && !plan.skipped.has(id));
            if (newFailures.length) {
                for (const [id, reason] of newFailures) plan.skipped.set(id, reason);
                continue;
            }
            if (failed.size) {
                throw new Error("An excluded node could not be restored safely: " + [...failed.values()].join("; "));
            }
            verifyGraphStructure(candidate, actual);
            break;
        }
        if (plan.skipped.size === original.nodes.length) {
            if (mutated) await restore();
            ids = new Map(original.nodes.map(n => [keyOf(n.id), n.id]));
            actual = original;
        }

        const after = plan.skipped.size === original.nodes.length ? before : captureReviewValues(actual, graph);
        rows = comparisonRows(original, actual, ids, plan.skipped, before, after);
        const approved = await hooks.review?.({rows, backup: original, count: original.nodes.length - plan.skipped.size,
            skipped: plan.skipped.size, keepValues});
        hooks.guard?.();
        if (approved && mutated) {
            // Revalidate the provisional Workflow at confirmation time. If
            // a late extension callback changed values, require a fresh run.
            const latest = snapshot(graph);
            verifyReconstruction(candidate, latest);
            const byId = new Map(latest.nodes.map(n => [keyOf(n.id), n]));
            const originalsByCandidate = new Map([...ids].map(([old, next]) => [keyOf(next), old]));
            for (const saved of candidate.nodes) {
                const current = byId.get(keyOf(saved.id));
                if (plan.skipped.has(originalsByCandidate.get(keyOf(saved.id)))) verifySkipped(saved, current);
                else checkExpectedWidgetValues(graph, latest, keyOf(saved.id), expected.get(keyOf(saved.id)) ?? []);
            }
            const now = captureReviewValues(latest, graph);
            if (comparisonRows(actual, latest, new Map(), new Map(), after, now).some(row => row.changes)) {
                throw new Error("Node values changed while the review was open. Please run the command again.");
            }
            applied = true;
        } else if (mutated) {
            await restore();
        }
    } catch (error) {
        if (mutated) {
            try {
                if (restoreAttempted) throw error;
                await restore();
            } catch (rollbackError) {
                const failure = new Error(`Recreation failed and automatic rollback failed: ${rollbackError?.message ?? rollbackError}. Original error: ${error?.message ?? error}`);
                failure.backup = original;
                failure.cause = error;
                throw failure;
            }
            throw new Error(`Recreation cancelled and original Workflow restored: ${error?.message ?? error}`);
        }
        throw error;
    } finally {
        if (began) {
            try { hooks.after?.(); }
            catch (error) { historyWarning = String(error?.message ?? error); }
        }
    }
    return {applied, count: applied ? original.nodes.length - plan.skipped.size : 0,
        skipped: plan.skipped.size, rows, ids: applied ? ids : new Map(), historyWarning,
        backup: historyWarning ? original : undefined};
}

/**
 * Fast Groups Control - group discovery, reconciliation and mode changes.
 * Original implementation; no imports from rgthree.
 *
 * All configuration is serialized in the controller node's properties.fgc.
 * Group membership is computed from LiteGraph's public recomputeInsideNodes when
 * available. Neither group state nor any model node is changed on Workflow load.
 */

export const CONTROL_TYPES = new Set([
  "Fast Groups Control - Bypasser",
  "Fast Groups Control - Muter",
  // v0.9 preview panels may still exist in unsaved Workflows.
  "Vic Fast Groups Bypasser",
  "Vic Fast Groups Muter",
]);


/**
 * Migrate only v0.9 controller types and their default titles in serialized
 * Workflows. Group states and all properties.fgc settings remain untouched.
 * This runs before LiteGraph creates the nodes on a Workflow load.
 */
export function migrateLegacyWorkflowNodes(graphData) {
  const rename = {
    "Vic Fast Groups Bypasser": "Fast Groups Control - Bypasser",
    "Vic Fast Groups Muter": "Fast Groups Control - Muter",
  };
  let migrated = 0;
  const seen = new Set();
  const scan = (graph) => {
    if (!graph || typeof graph !== "object" || seen.has(graph)) return;
    seen.add(graph);
    if (Array.isArray(graph.nodes)) {
      for (const node of graph.nodes) {
        if (!node || typeof node !== "object") continue;
        const oldType = node.type;
        const newType = Object.prototype.hasOwnProperty.call(rename, oldType) ? rename[oldType] : null;
        if (newType) {
          node.type = newType;
          if (node.title === oldType) node.title = newType;
          migrated++;
        }
        scan(node.subgraph);
        scan(node.graph);
      }
    }
    if (Array.isArray(graph?.definitions?.subgraphs)) {
      for (const subgraph of graph.definitions.subgraphs) scan(subgraph);
    }
  };
  scan(graphData);
  if (migrated) console.info(`[Fast Groups Control] Migrated ${migrated} preview panel(s) to 1.0`);
  return migrated;
}

export const MODE_ON = 0;
export const MODE_MUTE = 2;
export const MODE_BYPASS = 4;

export const DEFAULTS = Object.freeze({
  version: 1,
  sort: "position",
  customAlphabet: "",
  matchTitle: "",
  matchColors: "",
  showNav: true,
  showAllGraphs: true,
  compact: false,
  userSized: false,
  groups: [],
});

const own = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const number = (x, fallback = 0) => Number.isFinite(Number(x)) ? Number(x) : fallback;

export function settings(node) {
  if (!node.properties || typeof node.properties !== "object") node.properties = {};
  const current = node.properties.fgc;
  if (!current || typeof current !== "object" || Array.isArray(current)) {
    node.properties.fgc = structuredSettings();
  } else {
    for (const [key, value] of Object.entries(DEFAULTS)) {
      if (!own(current, key)) current[key] = Array.isArray(value) ? [] : value;
    }
    if (!Array.isArray(current.groups)) current.groups = [];
  }
  return node.properties.fgc;
}

export function structuredSettings() {
  return { ...DEFAULTS, groups: [] };
}

function stableGraphId(graph, parentPath) {
  return parentPath || "root";
}

/** Read group objects from root graph and optional nested subgraphs. */
export function discoverGroups(node) {
  const baseGraph = node.graph;
  if (!baseGraph) return [];
  const result = [];
  const visited = new Set();
  const showAll = settings(node).showAllGraphs !== false;
  const walk = (graph, graphPath) => {
    if (!graph || visited.has(graph)) return;
    visited.add(graph);
    // The frontend exposes `groups`/`nodes` getters; older LiteGraph builds
    // also expose the underlying arrays. Traverse instantiated subgraphs only.
    const groups = Array.isArray(graph.groups) ? graph.groups :
      (Array.isArray(graph._groups) ? graph._groups : []);
    for (const [index, group] of groups.entries()) {
      const pos = group.pos || group._pos || [0, 0];
      const id = group.id ?? group._id ?? null;
      const title = String(group.title ?? "Untitled Group");
      result.push({
        group, graph, graphPath: stableGraphId(graph, graphPath),
        nativeId: id != null && String(id) !== "-1" ? String(id) : null,
        index, title, color: String(group.color || ""),
        x: number(pos[0]), y: number(pos[1]),
      });
    }
    if (!showAll) return;
    const childNodes = Array.isArray(graph.nodes) ? graph.nodes :
      (Array.isArray(graph._nodes) ? graph._nodes : []);
    for (const child of childNodes) {
      if (child?.subgraph && child.subgraph !== graph) {
        // IDs on subgraph container nodes are persistent Workflow identifiers.
        walk(child.subgraph, `${graphPath}/node:${String(child.id ?? "unknown")}`);
      }
    }
  };
  walk(baseGraph, "root");
  return result;
}

/**
 * Match serialized config to live groups: prefer stable LiteGraph IDs; otherwise
 * match titles and nearby positions, then position (supports renamed groups).
 * Matching never mutates the group or rewrites its own serialized state.
 */
export function reconcileGroups(node) {
  const cfg = settings(node);
  const found = discoverGroups(node);
  const old = cfg.groups.filter(x => x && typeof x === "object");
  const claimed = new Set();
  let changed = old.length !== cfg.groups.length;
  let maxOrder = Math.max(-1, ...old.map(x => number(x.order, -1)));
  const items = found.map(item => {
    const fingerprint = item.nativeId == null ? null : `${item.graphPath}/g:${item.nativeId}`;
    const candidates = old.map((record, i) => ({ record, i })).filter(x => !claimed.has(x.i) &&
      String(x.record.path || "root") === item.graphPath);
    const exact = fingerprint && candidates.find(x => x.record.nativeKey === fingerprint);
    // A DIFFERENT native group ID is never the same group, even if its title
    // and position match. Preserve title/proximity fallbacks for ID-less groups
    // and for saved records created before an ID became available.
    const eligibleFallbacks = candidates.filter(x =>
      !(fingerprint && x.record.nativeKey && x.record.nativeKey !== fingerprint));
    const dist = x => Math.hypot(number(x.record.x) - item.x, number(x.record.y) - item.y);
    const matchingTitle = eligibleFallbacks.filter(x => String(x.record.title || "") === item.title)
      .sort((a, b) => dist(a) - dist(b));
    const nearest = eligibleFallbacks.slice().sort((a, b) => dist(a) - dist(b))[0];
    const chosen = exact || matchingTitle[0] || (nearest && dist(nearest) < 80 ? nearest : null);
    let record;
    if (chosen) {
      claimed.add(chosen.i);
      record = chosen.record;
    } else {
      record = {
        key: `fgc:${node.id ?? "node"}:${Math.random().toString(36).slice(2, 11)}`,
        visible: true, pinned: false, locked: false, alias: "", order: ++maxOrder,
      };
      old.push(record);
      claimed.add(old.length - 1);
      changed = true;
    }
    // Prevent transient changes in position/name from breaking reconciliation.
    if (record.path !== item.graphPath || record.title !== item.title || record.x !== item.x ||
      record.y !== item.y || record.nativeKey !== fingerprint) changed = true;
    record.path = item.graphPath;
    record.title = item.title;
    record.x = item.x;
    record.y = item.y;
    record.nativeKey = fingerprint;
    if (typeof record.visible !== "boolean") record.visible = true;
    if (typeof record.pinned !== "boolean") record.pinned = false;
    if (typeof record.locked !== "boolean") record.locked = false;
    if (typeof record.alias !== "string") record.alias = "";
    if (!Number.isFinite(Number(record.order))) record.order = ++maxOrder;
    return { ...item, record };
  });
  // Keep records of temporarily missing groups, so restoring them keeps settings.
  if (changed) cfg.groups = old;
  return items;
}

// A restricted, linear-time-friendly subset of JavaScript RegExp for user
// supplied title filters. Browser RegExp has no timeout: patterns such as
// /(a+)+$/ can freeze the UI even for short group names. Avoid nested groups,
// backreferences, lookarounds and an unbounded number of variable repetitions.
// Common expressions (^, $, ., classes, alternatives, *, + and ?) remain.
const titleRegexCache = new Map();
const REGEX_CACHE_LIMIT = 64;
const MAX_REGEX_SOURCE = 128;
const MAX_REGEX_NAME = 256;

function safeRegexSource(source) {
  if (!source || source.length > MAX_REGEX_SOURCE) return false;
  let inClass = false, escaped = false, repetitions = 0, branches = 1;
  let groupDepth = 0, groups = 0, groupJustClosed = false;
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (escaped) {
      if (/[1-9kKpP]/.test(char)) return false; // backrefs or property constructs
      escaped = false;
      groupJustClosed = false;
      continue;
    }
    if (char === "\\") { escaped = true; groupJustClosed = false; continue; }
    if (inClass) {
      if (char === "]") inClass = false;
      continue;
    }
    if (char === "[") { inClass = true; groupJustClosed = false; continue; }
    if (char === "(") {
      if (++groups > 8 || ++groupDepth > 4) return false;
      // Plain grouping and non-capturing groups are safe when not quantified.
      // Lookarounds, named captures and inline modifiers are not supported.
      if (source[i + 1] === "?") {
        if (source[i + 2] !== ":") return false;
        i += 2;
      }
      groupJustClosed = false;
      continue;
    }
    if (char === ")") {
      if (--groupDepth < 0) return false;
      groupJustClosed = true;
      continue;
    }
    if (char === "}" || (groupJustClosed && /[?*+{]/.test(char))) return false;
    groupJustClosed = false;
    if (char === "|") {
      if (++branches > 8) return false;
    } else if (char === "*" || char === "+" || char === "?") {
      // A lazy suffix (a+?) does not create an additional repetition.
      const lazy = char === "?" && /[?*+}]/.test(source[i - 1] || "");
      if (!lazy && ++repetitions > 2) return false;
    } else if (char === "{") {
      const match = /^\{(\d{1,2})(?:,(\d{0,2}))?\}/.exec(source.slice(i));
      if (!match) return false;
      const minimum = Number(match[1]);
      const maximum = match[2] === undefined ? minimum :
        (match[2] === "" ? Infinity : Number(match[2]));
      if (minimum > 32 || maximum > 32 || maximum < minimum) return false;
      if (maximum !== minimum && ++repetitions > 2) return false;
      i += match[0].length - 1;
    }
  }
  return groupDepth === 0 && !inClass && !escaped;
}

function compileTitleFilter(query) {
  if (titleRegexCache.has(query)) return titleRegexCache.get(query);
  let compiled = null;
  if (query.startsWith("/") && query.lastIndexOf("/") > 0) {
    const end = query.lastIndexOf("/");
    const pattern = query.slice(1, end);
    const flags = query.slice(end + 1) || "i";
    if (safeRegexSource(pattern) && flags.length <= 6 &&
      [...flags].every((flag, i) => "gimsuy".includes(flag) && flags.indexOf(flag) === i)) {
      try { compiled = new RegExp(pattern, flags); } catch { /* Literal fallback. */ }
    }
  }
  if (titleRegexCache.size >= REGEX_CACHE_LIMIT) titleRegexCache.clear();
  titleRegexCache.set(query, compiled);
  return compiled;
}

function matchesTitle(name, query) {
  const q = String(query || "").trim();
  if (!q) return true;
  const regex = compileTitleFilter(q);
  if (regex) {
    if (name.length > MAX_REGEX_NAME) return false;
    regex.lastIndex = 0; // Important for cached /g and /y patterns.
    return regex.test(name);
  }
  // Unsupported or malformed regex is handled as harmless literal text.
  return name.toLocaleLowerCase().includes(q.toLocaleLowerCase());
}

export function passesFilters(item, cfg) {
  if (!matchesTitle(item.title, cfg.matchTitle)) return false;
  const colors = String(cfg.matchColors || "").split(",").map(x => x.trim().toLowerCase()).filter(Boolean);
  if (colors.length && !colors.includes(String(item.color || "").toLowerCase())) return false;
  return true;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

function alphaPriority(title, alphabet) {
  const tokens = String(alphabet || "").includes(",")
    ? alphabet.split(",").map(x => x.trim().toLowerCase()).filter(Boolean)
    : alphabet.toLowerCase().split("").filter(Boolean);
  const t = title.toLowerCase();
  const index = tokens.findIndex(p => t.startsWith(p));
  return index === -1 ? 99999 : index;
}

export function sortGroups(items, cfg) {
  const result = [...items];
  const sort = cfg.sort;
  result.sort((a, b) => {
    if (a.record.pinned !== b.record.pinned) return a.record.pinned ? -1 : 1;
    if (sort === "manual") return number(a.record.order) - number(b.record.order);
    if (sort === "alphanumeric") return collator.compare(a.title, b.title);
    if (sort === "custom") {
      const aa = alphaPriority(a.title, cfg.customAlphabet);
      const bb = alphaPriority(b.title, cfg.customAlphabet);
      if (aa !== bb) return aa - bb;
      return collator.compare(a.title, b.title);
    }
    return (a.y - b.y) || (a.x - b.x) || collator.compare(a.title, b.title);
  });
  return result;
}

/** Cache group membership briefly so multiple controllers do not recompute the
 * same group every 900ms. Graph version, group geometry and node count invalidate
 * immediately. The 1.8s fallback handles drag operations without version bumps.
 * Explicit user actions force recomputation before changing any real node.
 */
const membershipCache = new WeakMap();
const MEMBERSHIP_TTL_MS = 1800;
export function members(item, { forceRecompute = false } = {}) {
  const group = item.group;
  if (!group) return [];
  const pos = group.pos || group._pos || [0, 0];
  const size = group.size || group._size || [0, 0];
  const graphNodes = item.graph?.nodes || item.graph?._nodes || [];
  const geometry = [pos[0], pos[1], size[0], size[1], graphNodes.length,
    item.graph?._version ?? ""].join(":");
  const cached = membershipCache.get(group);
  const now = Date.now();
  if (!forceRecompute && cached && cached.graph === item.graph &&
      cached.geometry === geometry && now - cached.timestamp < MEMBERSHIP_TTL_MS) {
    return cached.nodes.filter(n => n.graph === item.graph);
  }
  try { group.recomputeInsideNodes?.(); } catch (err) {
    console.warn("[Fast Groups Control] Could not recompute group nodes", err);
  }
  const groupNodes = Array.isArray(group._nodes) ? group._nodes : [];
  const nodes = [...new Set(groupNodes)].filter(n =>
    n && typeof n.mode === "number" && !CONTROL_TYPES.has(n.type) &&
    n !== group && n.graph === item.graph
  );
  membershipCache.set(group, { graph: item.graph, geometry, timestamp: now, nodes });
  return nodes;
}

export function groupState(item, offMode, forceRecompute = false) {
  const nodes = members(item, { forceRecompute });
  if (!nodes.length) return { state: "empty", total: 0, active: 0, disabled: 0 };
  const active = nodes.filter(n => n.mode === MODE_ON).length;
  const disabled = nodes.filter(n => n.mode === offMode).length;
  const state = active === nodes.length ? "on" : disabled === nodes.length ? "off" : "mixed";
  return { state, total: nodes.length, active, disabled };
}

/** Wrap one user action in the canvas' public Undo/Redo transaction when this
 * controller belongs to the active Workflow. Do not capture inactive tabs.
 */
export function withHistory(node, canvas, action) {
  const root = node.graph?.rootGraph || node.graph;
  const activeRoot = canvas?.graph?.rootGraph || canvas?.graph;
  const available = !!(root && activeRoot === root &&
    typeof canvas.emitBeforeChange === "function" &&
    typeof canvas.emitAfterChange === "function");
  if (available) canvas.emitBeforeChange();
  try { return action(); }
  finally { if (available) canvas.emitAfterChange(); }
}

export function lockedMembers(node) {
  const protectedNodes = new Set();
  for (const it of reconcileGroups(node)) {
    if (it.record.locked) for (const n of members(it, { forceRecompute: true })) protectedNodes.add(n);
  }
  return protectedNodes;
}

export function changeGroup(item, offMode, enable, changedNodes = new Set(), protectedNodes = new Set()) {
  const nextMode = enable ? MODE_ON : offMode;
  for (const n of members(item, { forceRecompute: true })) {
    if (protectedNodes.has(n) || n.mode === nextMode) continue;
    if (typeof n.changeMode === "function") n.changeMode(nextMode);
    else n.mode = nextMode;
    changedNodes.add(n);
  }
  item.graph?.setDirtyCanvas?.(true, true);
  return changedNodes;
}

export function bulkChange(node, action, items) {
  const cfg = settings(node);
  const changedNodes = new Set();
  // Resolve each group first, so inversions don't depend on group traversal
  // order. A locked group protects its member nodes even when groups overlap.
  const protectedNodes = lockedMembers(node);
  const ops = items.filter(it => it.record.visible && !it.record.locked && passesFilters(it, cfg))
    .map(it => ({ it, enable: action === "enable" ? true : action === "disable" ? false : groupState(it, node.fgcOffMode, true).state !== "on" }));
  const plan = new Map();
  let conflicts = 0;
  for (const op of ops) {
    for (const n of members(op.it, { forceRecompute: true })) {
      if (protectedNodes.has(n)) continue;
      const prev = plan.get(n);
      if (prev != null && prev !== op.enable) conflicts++;
      // If overlapping groups disagree during Invert, enabling wins: don't
      // silently disable a node requested active by another group.
      plan.set(n, prev === true || op.enable === true);
    }
  }
  for (const [n, enable] of plan) {
    const nextMode = enable ? MODE_ON : node.fgcOffMode;
    if (n.mode === nextMode) continue;
    if (typeof n.changeMode === "function") n.changeMode(nextMode);
    else n.mode = nextMode;
    changedNodes.add(n);
  }
  node.graph?.setDirtyCanvas?.(true, true);
  return { groups: ops.length, nodes: changedNodes.size, conflicts };
}

export function reorder(node, sourceKey, targetKey) {
  const cfg = settings(node);
  const items = sortGroups(reconcileGroups(node), cfg);
  const from = items.findIndex(it => it.record.key === sourceKey);
  const to = items.findIndex(it => it.record.key === targetKey);
  if (from < 0 || to < 0 || from === to) return;
  const [it] = items.splice(from, 1);
  items.splice(to, 0, it);
  items.forEach((x, index) => { x.record.order = index; });
  cfg.sort = "manual";
}

export function notifyChange(node) {
  node.graph?.setDirtyCanvas?.(true, true);
  // Graph UI mutates live objects and those changes are stored by Workflow serialization.
  // change() marks the graph as modified for undo/state tracking when available.
  node.graph?.change?.();
}

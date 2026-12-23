import {
  PROPERTY_KEY, makeConfig, normalizeConfig, readPosition, graphToScreen,
  targetOnPathForAnchor, stepAlongPath,
} from './follow_engine.mjs?v=1.0.1-hotfix.1';

// No patches to LiteGraph prototypes, other extensions or other VicNodes modules.
// A per-node onSerialize wrapper ensures that transient positions do not leak into saved Workflows.
const wrappedNodes = new WeakMap();
const states = new WeakMap();
// nodeCreated fires on both new and Workflow-loaded nodes; loadedGraphNode
// clears this marker for loaded nodes. A newly created duplicate must own its
// initial canvas position, not the source node's serialized origin.
const newlyCreated = new WeakSet();
const SNAPSHOT_GRACE_MS = 60_000;
const MAX_ORPHAN_SNAPSHOTS = 128;
// Runtime-only snapshots belong to a graph, never to the persisted Workflow.
// They allow a remounted node in the same graph to resume its last visible
// position without changing node.properties or the serialized node.pos.
const snapshotsByGraph = new WeakMap();

function graphSnapshots(graph) {
  if (!graph) return null;
  let snapshots = snapshotsByGraph.get(graph);
  if (!snapshots) {
    snapshots = new Map();
    snapshotsByGraph.set(graph, snapshots);
  }
  return snapshots;
}

function nodeKey(node) {
  return node?.id == null ? null : String(node.id);
}

function matchingSnapshot(node, cfg) {
  const key = nodeKey(node);
  if (key === null) return null;
  const snapshot = snapshotsByGraph.get(node?.graph)?.get(key);
  if (!snapshot) return null;
  // Do not restore a deleted node's snapshot onto another node which happens
  // to reuse the same LiteGraph id with a different path configuration.
  if (snapshot.type !== node.type || snapshot.config !== JSON.stringify(cfg)) return null;
  return snapshot;
}

function recordSnapshot(node, cfg, state) {
  const key = nodeKey(node);
  if (key === null || !node?.graph) return;
  const pos = readPosition(node);
  if (!pos) return;
  graphSnapshots(node.graph).set(key, {
    type: node.type,
    config: JSON.stringify(cfg),
    position: pos,
    anchor: [...state.anchor],
    branch: state.branch,
    missingSince: null,
  });
}

export function markNodeCreated(node) {
  if (node && typeof node === 'object') newlyCreated.add(node);
}

export function markLoadedGraphNode(node) {
  if (node && typeof node === 'object') newlyCreated.delete(node);
}

// Retain a short grace period for Undo/Redo and graph remounts, but do not
// accumulate snapshots for deleted nodes over a long-running editing session.
// Only detached entries count against the cap; active node state is preserved.
export function pruneGraphSnapshots(graph, now = Date.now()) {
  const snapshots = snapshotsByGraph.get(graph);
  if (!snapshots) return 0;
  const present = new Set((graph?._nodes ?? []).map(nodeKey).filter((v) => v !== null));
  const orphans = [];
  let deleted = 0;
  for (const [key, snapshot] of snapshots) {
    if (present.has(key)) {
      snapshot.missingSince = null;
      continue;
    }
    if (snapshot.missingSince == null) snapshot.missingSince = now;
    if (now - snapshot.missingSince >= SNAPSHOT_GRACE_MS) {
      snapshots.delete(key);
      deleted++;
    } else {
      orphans.push([key, snapshot.missingSince]);
    }
  }
  if (orphans.length > MAX_ORPHAN_SNAPSHOTS) {
    orphans.sort((a, b) => a[1] - b[1]);
    for (const [key] of orphans.slice(0, orphans.length - MAX_ORPHAN_SNAPSHOTS)) {
      snapshots.delete(key);
      deleted++;
    }
  }
  return deleted;
}

// Consume the creation marker only once a copied path configuration exists.
// Loaded nodes lose the marker in loadedGraphNode, so their origin is untouched.
function rebaseFreshNode(node, cfg, pos) {
  if (!cfg || !pos || !newlyCreated.delete(node)) return { config: cfg, isNew: false };
  const key = nodeKey(node);
  if (key !== null) snapshotsByGraph.get(node?.graph)?.delete(key);
  if (Math.hypot(pos[0] - cfg.origin[0], pos[1] - cfg.origin[1]) > 2) {
    const next = { ...cfg, origin: [...pos] };
    node.properties[PROPERTY_KEY] = next;
    return { config: next, isNew: true };
  }
  return { config: cfg, isNew: true };
}

export function getConfig(node) {
  const raw = node?.properties?.[PROPERTY_KEY];
  if (!raw || typeof raw !== 'object') return null;
  const pos = readPosition(node);
  if (!pos) return null;
  return normalizeConfig(raw, pos);
}

// Disable pauses in place. Restore Original Position is the explicit reset.
// Both enabled and disabled nodes always serialize their saved origin.
export function setFollowEnabled(node, enabled) {
  const config = getConfig(node);
  if (!config) return false;
  const { config: cfg } = rebaseFreshNode(node, config, readPosition(node));
  node.properties[PROPERTY_KEY] = { ...cfg, enabled: !!enabled };
  ensureSerialization(node);
  resetState(node);
  node.setDirtyCanvas?.(true, true);
  return true;
}

export function setConfig(node, config) {
  const pos = readPosition(node);
  if (!pos) return false;
  const next = patchConfig(node, config, { restoreToOrigin: true, resetStateAfter: true });
  return !!next;
}

export function patchConfig(node, configOrPatch, options = {}) {
  const pos = readPosition(node);
  if (!pos) return null;
  const original = getConfig(node) ?? makeConfig(pos);
  const { config: current, isNew } = rebaseFreshNode(node, original, pos);
  const patch = { ...configOrPatch };
  // Editors may submit a copied config before the new node's first frame.
  // Do not let its inherited origin undo the fresh duplicate's rebasing.
  if (isNew && Array.isArray(patch.origin)
    && patch.origin[0] === original.origin[0] && patch.origin[1] === original.origin[1]) {
    patch.origin = [...current.origin];
  }
  const next = normalizeConfig({ ...current, ...patch }, current.origin);
  node.properties ||= {};
  node.properties[PROPERTY_KEY] = next;
  ensureSerialization(node);
  if (options.restoreToOrigin) {
    if (typeof node.setPos === 'function') node.setPos(...next.origin);
    else node.pos = [...next.origin];
  }
  if (options.resetStateAfter !== false) resetState(node);
  node.setDirtyCanvas?.(true, true);
  return next;
}

export function ensureSerialization(node) {
  if (!node || (wrappedNodes.has(node) && wrappedNodes.get(node) === node.onSerialize)) return;
  const prior = node.onSerialize;
  const wrapped = function (...args) {
    const ret = typeof prior === 'function' ? prior.apply(this, args) : undefined;
    const data = args[0];
    const cfg = getConfig(this);
    if (cfg && data && typeof data === 'object') {
      const { config } = rebaseFreshNode(this, cfg, readPosition(this));
      // Both active and paused nodes serialize the saved origin, never the
      // temporary follow position. This avoids altering the Workflow on pause.
      data.pos = [...config.origin];
      if (data.properties && typeof data.properties === 'object') {
        // The previous serializer may have copied properties before we rebased
        // a fresh duplicate; keep its serialized path consistent with data.pos.
        data.properties[PROPERTY_KEY] = { ...config, origin: [...config.origin] };
      }
    }
    return ret;
  };
  wrappedNodes.set(node, wrapped);
  node.onSerialize = wrapped;
}

export function resetState(node) {
  states.delete(node);
  const key = nodeKey(node);
  if (key !== null) snapshotsByGraph.get(node?.graph)?.delete(key);
}

export function ensureState(node, ds, canvas) {
  const cfg = getConfig(node);
  const pos = readPosition(node);
  if (!cfg?.enabled || !pos) return null;
  ensureSerialization(node);
  let state = states.get(node);
  // A tab may reuse the same node with a different canvas instance.
  // Its reference point must survive: it is NOT a new Follow Path session.
  if (state) {
    state.canvas = canvas;
    return state;
  }

  const { config: currentConfig, isNew } = rebaseFreshNode(node, cfg, pos);
  // The saved origin is authoritative for loaded nodes. Restore only a runtime
  // position from this SAME graph (if the node was remounted during tab switching).
  const snapshot = isNew ? null : matchingSnapshot(node, currentConfig);
  if (snapshot && Math.hypot(pos[0] - cfg.origin[0], pos[1] - cfg.origin[1]) < 2) {
    if (typeof node.setPos === 'function') node.setPos(...snapshot.position);
    else node.pos = [...snapshot.position];
  }
  const current = readPosition(node);
  const anchor = snapshot?.anchor ?? graphToScreen(current, ds);
  if (!anchor) return null;
  state = {
    canvas, anchor: [...anchor], lastWritten: [...current],
    lastTime: null, paused: false, branch: snapshot?.branch ?? null,
  };
  states.set(node, state);
  recordSnapshot(node, currentConfig, state);
  return state;
}

// Called only when a Workflow tab becomes visible. Neither node.pos nor the
// path's saved origin is reset. Start following the camera FROM the node's last
// position on the path, so switching tabs at high zoom never teleports it.
export function resumeGraphTracking(graph, ds, canvas, onError = null) {
  for (const node of graph?._nodes ?? []) {
    try {
      if (!getConfig(node)?.enabled) continue;
      const state = ensureState(node, ds, canvas);
      const pos = readPosition(node);
      if (!state || !pos) continue;
      const anchor = graphToScreen(pos, ds);
      if (!anchor) continue;
      state.anchor = anchor;
      state.lastWritten = [...pos];
      state.lastTime = null;
      state.paused = false;
      recordSnapshot(node, getConfig(node), state);
    } catch (error) {
      if (typeof onError === 'function') onError(node, error);
      else console.warn('[VicNodes] Node Follow Path: failed to resume node', error);
    }
  }
}

export function updateNode(node, ds, canvas, now) {
  const cfg = getConfig(node);
  if (!cfg?.enabled) { states.delete(node); return false; }
  const state = ensureState(node, ds, canvas);
  if (!state) return false;
  const pos = readPosition(node);
  if (!pos) return false;

  // Do not fight a manual node drag. The user's final drop becomes the new origin.
  if (node.selected && canvas?.pointer?.isDown) {
    state.paused = true;
    return false;
  }
  if (state.paused) {
    state.paused = false;
    const manuallyMoved = Math.hypot(pos[0] - state.lastWritten[0], pos[1] - state.lastWritten[1]) > 2;
    if (manuallyMoved) {
      const next = { ...cfg, origin: [...pos] };
      node.properties[PROPERTY_KEY] = next;
      state.anchor = graphToScreen(pos, ds);
      state.lastWritten = [...pos];
      state.branch = null;
      state.lastTime = now;
      recordSnapshot(node, next, state);
      return true;
    }
  }

  const currentCfg = getConfig(node);
  const preferredAxis = state.branch;
  const requested = targetOnPathForAnchor(currentCfg, state.anchor, ds, preferredAxis);
  // Only change branches through the shared origin, never by cutting diagonally.
  let activeAxis = state.branch ?? requested.axis;
  const dt = state.lastTime == null ? 16 : now - state.lastTime;
  const step = stepAlongPath(pos, currentCfg, requested, activeAxis, dt);
  state.branch = step.axis;
  state.lastTime = now;
  const next = step.position;
  if (Math.hypot(next[0] - pos[0], next[1] - pos[1]) < 0.15) {
    recordSnapshot(node, currentCfg, state);
    return false;
  }
  if (typeof node.setPos === 'function') node.setPos(next[0], next[1]);
  else node.pos = next;
  state.lastWritten = [...next];
  recordSnapshot(node, currentCfg, state);
  return true;
}

export function restoreOriginal(node, disable = true) {
  const cfg = getConfig(node);
  if (!cfg) return;
  if (disable) {
    node.properties[PROPERTY_KEY] = { ...cfg, enabled: false };
  }
  if (typeof node.setPos === 'function') node.setPos(...cfg.origin);
  else node.pos = [...cfg.origin];
  resetState(node);
  node.setDirtyCanvas?.(true, true);
}

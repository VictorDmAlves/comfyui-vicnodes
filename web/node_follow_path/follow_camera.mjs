import {
  getConfig, updateNode, resumeGraphTracking, ensureSerialization, pruneGraphSnapshots,
} from './follow_position.mjs?v=1.0.1-hotfix.1';
import { hideOverlay, updateOverlay, setOverlayRefreshCallback } from './follow_overlay.mjs?v=1.0.1-hotfix.1';

let appRef;
let running = false;
let activeGraph = null;
let lastCanvas = null;
let previousSignature = '';
let lastOverlayUpdate = 0;
let lastIdlePoll = 0;
let lastPrune = 0;
let lastFrameHadMovement = false;
let forceRefresh = true;
const errorLogTimes = new WeakMap();

function reportNodeError(node, error) {
  const now = Date.now();
  if (node && typeof node === 'object') {
    const previous = errorLogTimes.get(node) ?? 0;
    if (now - previous < 5000) return;
    errorLogTimes.set(node, now);
  }
  console.warn('[VicNodes] Node Follow Path: error updating node', node?.id, error);
}

export function initCamera(app) {
  appRef = app;
  setOverlayRefreshCallback(refreshCamera);
  refreshCamera();
}

function visibleGraph(app) {
  return app?.canvas?.graph ?? app?.graph;
}

function activeNodes(graph) {
  return (graph?._nodes ?? []).filter((node) => {
    try { return getConfig(node)?.enabled === true; }
    catch (error) { reportNodeError(node, error); return false; }
  });
}

function signature(ds, canvas) {
  return `${ds.offset[0]},${ds.offset[1]},${ds.scale},${canvas?.canvas?.clientWidth},${canvas?.canvas?.clientHeight}`;
}

export function refreshCamera() {
  forceRefresh = true;
  if (!appRef || running) return;
  if (!activeNodes(visibleGraph(appRef)).length) return;
  running = true;
  requestAnimationFrame(tick);
}

function tick(now) {
  try {
    if (!appRef) { running = false; return; }
    const canvas = appRef.canvas;
    const graph = visibleGraph(appRef);
    if (!canvas?.ds || !graph) {
      activeGraph = null;
      lastCanvas = null;
      running = false;
      hideOverlay();
      return;
    }

    if (activeGraph !== graph || lastCanvas !== canvas) {
      // Never reset inactive Workflow nodes to their saved origins.
      activeGraph = graph;
      lastCanvas = canvas;
      previousSignature = '';
      lastFrameHadMovement = false;
      forceRefresh = true;
      resumeGraphTracking(graph, canvas.ds, canvas, reportNodeError);
    }

    const nodes = activeNodes(graph);
    if (!nodes.length) {
      pruneGraphSnapshots(graph);
      hideOverlay();
      running = false;
      previousSignature = '';
      return;
    }

    const cameraSignature = signature(canvas.ds, canvas);
    const cameraChanged = cameraSignature !== previousSignature;
    previousSignature = cameraSignature;
    const manualDrag = !!canvas?.pointer?.isDown && nodes.some((node) => node.selected);
    // Keep camera checks responsive (rAF), but skip expensive node updates
    // while the view and nodes are idle. Poll periodically for external edits.
    const poll = now - lastIdlePoll >= 250 || now < lastIdlePoll;
    const needsUpdate = cameraChanged || forceRefresh || lastFrameHadMovement || manualDrag || poll;
    let moved = false;
    if (needsUpdate) {
      lastIdlePoll = now;
      for (const node of nodes) {
        try {
          ensureSerialization(node);
          moved = updateNode(node, canvas.ds, canvas, now) || moved;
        } catch (error) {
          reportNodeError(node, error);
        }
      }
    }
    lastFrameHadMovement = moved;
    if (moved) canvas.setDirty?.(true, true);
    if (cameraChanged || forceRefresh || now - lastOverlayUpdate >= 250 || now < lastOverlayUpdate) {
      try { updateOverlay(canvas, nodes); }
      catch (error) { console.warn('[VicNodes] Node Follow Path: overlay error', error); }
      lastOverlayUpdate = now;
    }
    if (now - lastPrune >= 1500 || now < lastPrune) {
      pruneGraphSnapshots(graph);
      lastPrune = now;
    }
    forceRefresh = false;
  } catch (error) {
    // A failed frame must never permanently stop camera tracking.
    console.warn('[VicNodes] Node Follow Path: camera frame error', error);
  } finally {
    if (running) requestAnimationFrame(tick);
  }
}

export function onWorkflowChanged() {
  // Inactive graphs keep their node positions and path configurations.
  hideOverlay();
  refreshCamera();
}

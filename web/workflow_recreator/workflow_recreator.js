// Workflow Recreator v1.1.0 — VicNodes
import { app } from "../../../scripts/app.js";
import { api } from "../../../scripts/api.js";
import { reviewRecreation, snapshot } from "./recreator_core.mjs?v=1.1.0";
import { openReviewDialog } from "./review_dialog.mjs?v=1.1.0-centered";

const NAME = "Workflow Recreator";
const WITH = "VicNodes.WorkflowRecreator.WithValues";
const WITHOUT = "VicNodes.WorkflowRecreator.WithoutValues";
let busy = false;
let knownRemaining = null;

api.addEventListener?.("status", event => {
    const value = event.detail?.exec_info?.queue_remaining;
    if (typeof value === "number") knownRemaining = value;
});

function notify(severity, detail) {
    try {
        const manager = app.extensionManager?.toast;
        if (manager?.add) {
            manager.add({ severity, summary: NAME, detail, life: severity === "error" ? 12000 : 5500 });
            return;
        }
    } catch (error) {
        console.warn("[VicNodes Workflow Recreator] Toast unavailable", error);
    }
    if (severity === "error" || severity === "warn") window.alert(`${NAME}: ${detail}`);
    else console.info(`[VicNodes ${NAME}]`, detail);
}

async function queueBusy() {
    if (knownRemaining > 0 || app.runningNodeId != null) return true;
    if (typeof api.getQueue !== "function") return false;
    try {
        const queue = await api.getQueue();
        return ["Running", "Pending", "running", "pending", "queue_running", "queue_pending"]
            .some(key => Array.isArray(queue?.[key]) && queue[key].length > 0);
    } catch (error) {
        // A failed read-only queue check is not permission to run a destructive operation.
        console.warn("[VicNodes Workflow Recreator] Queue check failed", error);
        throw new Error("Could not verify the execution queue. Please retry when ComfyUI is idle.");
    }
}

function selectedIds(canvas) {
    const selected = canvas.selected_nodes ?? canvas.selectedNodes;
    if (selected instanceof Map) return [...selected.values()].filter(n => n?.id != null).map(n => n.id);
    if (selected instanceof Set) return [...selected].filter(n => n?.id != null).map(n => n.id);
    return Object.values(selected ?? {}).filter(n => n?.id != null).map(n => n.id);
}

function captureViewport(canvas) {
    return {
        scale: canvas.ds?.scale,
        offset: canvas.ds?.offset ? Array.from(canvas.ds.offset) : null
    };
}

function restoreViewport(canvas, view) {
    if (canvas.ds) {
        if (Number.isFinite(view.scale)) canvas.ds.scale = view.scale;
        if (view.offset && canvas.ds.offset) {
            canvas.ds.offset[0] = view.offset[0];
            canvas.ds.offset[1] = view.offset[1];
        }
    }
}

function updateCanvas(canvas, graph, selected, ids = new Map()) {
    canvas.deselectAllNodes?.();
    const nodes = selected.map(id => {
        const next = ids.get(String(id)) ?? id;
        return graph.getNodeById(next);
    }).filter(Boolean);
    if (nodes.length) canvas.selectNodes?.(nodes);
    graph.setDirtyCanvas?.(true, true);
    canvas.setDirty?.(true, true);
}

function historyHooks(graph, canvas) {
    if (typeof graph.beforeChange === "function" && typeof graph.afterChange === "function") {
        return { before: () => graph.beforeChange(), after: () => graph.afterChange() };
    }
    if (typeof canvas.emitBeforeChange === "function" && typeof canvas.emitAfterChange === "function") {
        return { before: () => canvas.emitBeforeChange(), after: () => canvas.emitAfterChange() };
    }
    throw new Error("This ComfyUI frontend does not expose a supported Undo transaction API.");
}

function downloadBackup(data) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    try {
        const a = document.createElement("a");
        a.href = url;
        a.download = "Workflow-Recreator-recovery.json";
        a.click();
    } finally {
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
}

async function run(keepValues) {
    if (busy) return notify("warn", "A recreation operation is already in progress.");
    busy = true;
    let graph, canvas, view, selected, dialog;
    try {
        canvas = app.canvas;
        graph = canvas?.graph;
        if (!graph || typeof graph.serialize !== "function" || typeof graph.configure !== "function") {
            throw new Error("No editable Workflow is open.");
        }
        if (app.rootGraph && graph !== app.rootGraph) {
            throw new Error("Exit the subgraph and return to the root Workflow before recreating nodes.");
        }
        const liteGraph = globalThis.LiteGraph;
        if (typeof liteGraph?.createNode !== "function") throw new Error("LiteGraph node creation API is unavailable.");
        const nodeCount = snapshot(graph).nodes.length;
        if (!nodeCount) return notify("info", "The active Workflow contains no nodes.");
        if (await queueBusy()) throw new Error("Wait for all running and pending generations to finish first.");
        if (app.canvas !== canvas || canvas.graph !== graph) {
            throw new Error("The active Workflow changed. Please run the command again.");
        }
        const workflowKey = () => {
            const active = app.extensionManager?.workflow?.activeWorkflow ?? app.workflowManager?.activeWorkflow;
            return active?.path ?? active?.id ?? null;
        };
        const activeKey = workflowKey();
        const guard = () => {
            if (app.canvas !== canvas || canvas.graph !== graph ||
                (activeKey !== null && workflowKey() !== activeKey)) {
                throw new Error("The active Workflow changed. The original backup is required to recover it.");
            }
        };
        const requireIdle = () => {
            if (knownRemaining > 0 || app.runningNodeId != null) {
                throw new Error("The execution state changed. Please try again when ComfyUI is idle.");
            }
        };
        guard();
        requireIdle();
        view = captureViewport(canvas);
        selected = selectedIds(canvas);
        const hooks = historyHooks(graph, canvas);
        dialog = openReviewDialog(keepValues, downloadBackup);
        const result = await reviewRecreation(graph, type => liteGraph.createNode(type, undefined, { targetGraph: graph }), keepValues, {
            guard,
            before() {
                guard();
                requireIdle();
                hooks.before();
                try { canvas.deselectAllNodes?.(); } catch (error) { console.warn(error); }
            },
            after() {
                hooks.after();
            },
            progress: (skipped,total) => dialog.progress(skipped,total),
            async review(comparison) {
                guard();
                requireIdle();
                const approved = await dialog.review(comparison);
                if (approved) {
                    guard();
                    if (await queueBusy()) throw new Error("The execution queue is no longer idle.");
                    guard();
                    requireIdle();
                }
                return approved;
            }
        });
        dialog.close(); dialog = null;
        try {
            if (app.canvas === canvas && canvas.graph === graph) {
                restoreViewport(canvas, view);
                updateCanvas(canvas, graph, selected, result.ids);
            }
        } catch (error) { console.warn("[VicNodes Workflow Recreator] Canvas refresh failed", error); }
        if (result.applied) {
            const skipped = result.skipped ? ` ${result.skipped} incompatible node(s) retained.` : "";
            notify(result.skipped ? "warn" : "success", `${result.count} nodes recreated.${skipped}`);
        } else {
            notify("info", result.skipped === nodeCount ? "No nodes recreated. Original Workflow retained." : "Recreation cancelled. Original Workflow restored.");
        }
        if (result.historyWarning) {
            notify("warn", "The Undo checkpoint could not be confirmed.");
            if (window.confirm("Undo checkpoint failed. Download the original Workflow backup now?")) {
                downloadBackup(result.backup);
            }
        }
    } catch (error) {
        dialog?.close(); dialog = null;
        console.error("[VicNodes Workflow Recreator]", error);
        if (canvas && graph && view && app.canvas === canvas && canvas.graph === graph) {
            restoreViewport(canvas, view);
            try { updateCanvas(canvas, graph, selected ?? []); } catch (e) { console.warn(e); }
        }
        notify("error", error?.message ?? String(error));
        if (error?.backup && window.confirm("Automatic rollback failed. Download the original Workflow backup now?")) {
            downloadBackup(error.backup);
        }
    } finally {
        dialog?.close();
        busy = false;
    }
}

app.registerExtension({
    name: "VicNodes.WorkflowRecreator",
    commands: [
        { id: WITH, label: "Recreate all nodes with the same value", function: () => run(true) },
        { id: WITHOUT, label: "Recreate all nodes without the values", function: () => run(false) }
    ],
    menuCommands: [{ path: ["Edit"], commands: [WITH, WITHOUT] }]
});

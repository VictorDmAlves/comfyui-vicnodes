<div align="center">

# Execution Flow

**Visualize active execution through your ComfyUI Workflow connections.**

![Execution Flow Workflow](images/main.png)

</div>

Execution Flow is a lightweight, frontend-only extension for VicNodes that animates existing links during Queue execution. Follow the active node, trace its connections through Reroutes, and customize the visual effects without adding nodes or modifying your Workflow.

## Latest release

### 1.0
- Initial commit.

## Features

- Directional animations that follow the actual output-to-input connection path.
- Support for native Reroutes, shared branches, and legacy Reroute nodes, including `Reroute (rgthree)`.
- Three flow modes and seven customizable animation styles.
- Optional highlighting of connected slots and nodes.
- Original link colors or a configurable accent color.
- Brief green completion transition on outgoing links when execution moves to the next node.
- Native ComfyUI settings with descriptive tooltips and live updates.
- No additional Python dependencies, network requests, or model and tensor allocations.

## Getting Started

Open **Settings > VicNodes > Execution Flow** and enable the extension. Queue a Workflow normally to see the animated connections around the active node.

No additional nodes are required. Settings take effect immediately, even during execution, without restarting ComfyUI or re-queuing the Workflow.

## Flow Modes

| Mode | Description |
| --- | --- |
| **Direct Connections** (default) | Highlights incoming and outgoing connections, following supported Reroutes to the nearest actual source or destination node. Unrelated input branches are excluded. |
| **Input Only** | Highlights incoming connections back to their source, including Reroute chains. A brief outgoing completion transition may still appear. |
| **Execution Path** | Highlights all upstream dependency links visible in the graph, beyond the immediate source nodes. |

Animations follow the direction of the connections rather than a fixed left-to-right screen direction. Execution Path visualizes graph dependencies, including cached ones; it does not indicate that every upstream node is executing.

## Animation styles

<p align="center">
  <img src="images/execution-flow-animation-styles.gif" alt="Execution Flow Animation Styles">
</p>

The default preset is Neon with 50% intensity, 140% width, 50% glow and 30 FPS. Pulse remains available as a more subtle alternative. Width and glow apply to animated links, not the base canvas or slot outlines.

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| Enable Execution Flow | On | Enables or disables the visual overlay. |
| Flow Mode | Direct Connections | Selects which connections are highlighted. |
| Animation Style | Neon | Selects one of the seven animation styles. |
| Animation Speed | Normal | Slow, Normal, or Fast. |
| Animation FPS | 30 | Requested redraw limit: 15, 24, 30, or 60 FPS. Actual frame rate depends on the browser and canvas. |
| Pulse Intensity | 50 | Controls overlay opacity, from 10 to 100. |
| Pulse Width (%) | 140 | Animated stroke width, from 50% to 250% of the original width. |
| Glow Intensity | 50 | Adds a translucent halo, from 0 to 100. Neon includes a built-in halo. |
| Preserve Original Link Colors | On | Retains the original connection colors. Disable to use Accent Color. |
| Accent Color | Purple | Green, Cyan, Blue, Purple, Pink, Orange, or White. |
| Highlight Connected Slots | On | Highlights linked input and output slots with rings. |
| Highlight Connected Nodes | Off | Adds subtle outlines to the active and connected nodes. |

Pulse Width and Glow Intensity affect animated links, not the underlying canvas or slot outlines.

To restore the default settings, use **Execution Flow: Reset to Defaults** where extension commands are available, or reset the values manually.

## Workflow Example

<p align="center">
  <img src="images/example.gif" alt="Execution Flow during Workflow execution">
</p>

## Performance and Compatibility

Execution Flow uses native Canvas 2D connection paths where available, with a best-effort approximation for older renderers. Connection topology is cached, and shared native Reroute segments are deduplicated.

- Canvas redraws are requested only during active execution. The animation pauses when the browser document is hidden.
- Glow is rendered with translucent strokes rather than blur filters, particles, or a separate animation loop. The original styles use two strokes per segment with glow disabled; additional effects use at most four.
- Queue items are associated with their submitting Workflow through the existing queue response. Unknown jobs are ignored to avoid highlighting the wrong tab. Graph reloads may suspend highlighting if Workflow identity cannot be established reliably.
- The overlay clears on completion, interruption, execution errors, disabling, or browser disconnect/reconnect notifications.

> [!NOTE]
> Execution Flow targets the classic ComfyUI canvas. Subgraphs, Vue/Nodes 2.0, concurrent execution, and third-party link renderers have not been validated. Older renderers may have slight path differences, and animation phase continuity is approximate. The overlay indicates execution and graph dependencies, not live tensor transfer. Cached nodes are not treated as active execution. Additional canvas rendering has a CPU/browser graphics cost; actual overhead has not been benchmarked.

## Sources

- [ComfyUI frontend settings documentation](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/docs/SETTINGS.md) — native settings and tooltip definitions.
- [ComfyUI frontend extension development](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/docs/extensions/development.md) — extension registration and frontend architecture.
- [ComfyUI frontend LGraphCanvas](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/lib/litegraph/src/LGraphCanvas.ts) — connection drawing and native reroute segmentation.
- [ComfyUI frontend LLink](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/lib/litegraph/src/LLink.ts) — link endpoints, parent reroutes and paths.
- [ComfyUI frontend execution store](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/stores/executionStore.ts) — execution events and Workflow ownership.
- [ComfyUI frontend app](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/scripts/app.ts) — canvas invalidation and execution updates.
- [rgthree-comfy](https://github.com/rgthree/rgthree-comfy) — legacy Reroute node compatibility target.

## License

See the [VicNodes LICENSE](../../LICENSE).
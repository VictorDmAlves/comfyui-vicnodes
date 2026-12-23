<div align="center">

# Execution Flow

**Visualize active execution through your ComfyUI Workflow connections.**

![Execution Flow Workflow](images/main.png)

</div>

Execution Flow is a lightweight, frontend-only extension for VicNodes that animates existing links during Queue execution. Follow the active node, trace its connections through native Reroutes, Smart Reroute, and bypassed nodes, and customize the visual effects without adding nodes or modifying your Workflow.

## Latest release

### 1.2.1
- Improved execution tracking and Workflow identification to prevent incorrect highlighting across Workflow tabs.
- Reduced unnecessary animation updates when the active Workflow is not visible.
- Improved memory management by reducing retained graph references.
- Replaced recursive animation phase calculations with an iterative approach.
- Improved rendering efficiency by reusing calculated animation offsets.
- Added validation and normalization of persisted settings.
- Added defensive checks for canvas rendering hooks and connection geometry.
- Improved handling of incomplete and cyclic Reroute paths.
- Added explicit protection against label highlighting in vertical Smart Reroutes.
- Improved diagnostic logging with bounded warning deduplication.
- Preserved all existing animation styles, flow modes, default settings, Bypass-aware routing, and Smart Reroute integration.
- No additional dependencies or Workflow format changes.

### 1.2.0
- Integrated Smart Reroute v1.0 support directly into Execution Flow.
- Added independent per-channel tracing, including same-type channels, chained Smart Reroutes, multiple destinations, and mixed Reroute and Bypass paths.
- Added through-node animation with phase continuity and animated custom channel label highlights.
- Added horizontal and vertical orientation support with socket-based geometry and per-channel clipping.
- Added two independent settings with English tooltips and Reset to Defaults support: **Animate Through Smart Reroute** and **Highlight Smart Reroute Labels** (both ON by default).

## Features

- Directional animations that follow the actual output-to-input connection path.
- Support for native Reroutes, shared branches, and legacy Reroute nodes, including `Reroute (rgthree)`.
- Bypass-aware routing through compatible input/output pairs, including chains of bypassed nodes and Reroutes.
- Smart Reroute integration with independent channel tracing, through-node animation, and optional label highlighting in horizontal and vertical layouts.
- Three flow modes and seven customizable animation styles.
- Optional highlighting of connected slots and nodes.
- Original link colors or a configurable accent color.
- Brief green completion transition on outgoing links when execution moves to the next node.
- Native ComfyUI settings with descriptive tooltips and live updates.
- No additional Python dependencies, network requests, or model and tensor allocations.
- Smart Reroute integration is optional. Execution Flow works independently when Smart Reroute is not installed or enabled. Both modules retain their own functionality without requiring each other.

## Getting Started

Open **Settings > VicNodes > Execution Flow** and enable the extension. Queue a Workflow normally to see the animated connections around the active node.

No additional nodes are required. Settings take effect immediately, even during execution, without restarting ComfyUI or re-queuing the Workflow.

Execution Flow tracks Queue items submitted through the local ComfyUI frontend. Jobs submitted externally without a known Workflow association may not display an animation, preventing incorrect highlighting of unrelated Workflows.

## Flow Modes

| Mode | Description |
| --- | --- |
| **Direct Connections** (default) | Highlights incoming and outgoing connections, following supported Reroutes to the nearest actual source or destination node. Unrelated input branches are excluded. |
| **Input Only** | Highlights incoming connections back to their source, including Reroute chains. A brief outgoing completion transition may still appear. |
| **Execution Path** | Highlights all upstream dependency links visible in the graph, beyond the immediate source nodes. |

Animations follow the direction of the connections rather than a fixed left-to-right screen direction. Execution Path visualizes graph dependencies, including cached ones; it does not indicate that every upstream node is executing.

### Bypass and Mute

Bypassed nodes act as visual pass-throughs. Execution Flow traces the matching input and output, following the original source to the next connected node without treating the bypassed node as executing. It follows the frontend's slot-selection rules (same compatible slot index, exact type, then compatible type; wildcard targets use the corresponding slot or first slot). Only the forwarded connection is highlighted, not every input on the bypassed node.

- Multiple bypassed nodes and native or legacy Reroutes can be chained together.
- Muted nodes do not forward data; paths blocked by Mute or by an unconnected or incompatible bypass input are not highlighted.
- The existing animation style, colors and slot highlighting are applied to the traced cables. Phase continuity across separate links is approximate.

The overlay reflects the visible graph topology and standard Bypass behavior, not live tensor transfer. Custom routing logic and subgraphs are not validated.

## Animation styles

<p align="center">
  <img src="images/execution-flow-animation-styles.gif" alt="Execution Flow Animation Styles">
</p>

| Style | Description |
| --- | --- |
| **Pulse** | Classic directional pulses along the connection path. |
| **Wave** | Longer animated waves with a continuous flowing appearance. |
| **Dots** | Small moving points that highlight the direction of the connection. |
| **Neon** (default) | Luminous pulses with a built-in translucent halo. |
| **Comet** | Bright moving pulses with a trailing tail. |
| **Double Pulse** | Paired pulses inspired by a heartbeat. |
| **Stream** | Continuously illuminated connections with moving pulses. |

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
| Animate Through Smart Reroute | On | Continues the animation between the sockets of each active Smart Reroute channel. |
| Highlight Smart Reroute Labels | On | Softly highlights visible labels of active Smart Reroute channels, including custom names. |

Pulse Width and Glow Intensity affect animated links, not the underlying canvas or slot outlines. The two Smart Reroute settings control internal animation and visible label highlighting independently; disabling either does not disable external connection tracing. Every setting includes an English tooltip in the native ComfyUI Settings menu.

Smart Reroute animations support both horizontal and vertical orientations. Label highlighting applies only to visible channel labels, following Smart Reroute's layout behavior. Labels remain hidden in vertical orientation.

To restore the default settings, use **Execution Flow: Reset to Defaults** where extension commands are available, or reset the values manually.

## Workflow Example

<p align="center">
  <img src="images/example.gif" alt="Execution Flow during Workflow execution">
</p>

## Performance and Compatibility

Execution Flow uses native Canvas 2D connection paths where available, with a best-effort approximation for older renderers. Connection topology is cached, and shared native Reroute segments are deduplicated.

- Canvas redraws are requested only during active execution. The animation pauses when the browser document is hidden.
- Glow is rendered with translucent strokes rather than blur filters, particles, or a separate animation loop. The original styles use two strokes per segment with glow disabled; additional effects use at most four.
- Smart Reroute internal segments use the existing animation styles and timing, with per-channel clipping and no separate animation loop.
- Queue items are associated with their submitting Workflow through the existing queue response. Unknown jobs are ignored to avoid highlighting the wrong tab. Graph reloads may suspend highlighting if Workflow identity cannot be established reliably.
- The overlay clears on completion, interruption, execution errors, disabling, or browser disconnect/reconnect notifications.

> [!NOTE]
> Execution Flow targets the classic ComfyUI canvas. Subgraphs, Vue/Nodes 2.0, concurrent execution, and third-party link renderers have not been validated. Older renderers may have slight path differences, and animation phase continuity is approximate. The overlay indicates execution and graph dependencies, not live tensor transfer. Cached nodes are not treated as active execution. Additional canvas rendering has a CPU/browser graphics cost; actual overhead has not been benchmarked.

## Sources

- [VicNodes — Smart Reroute](https://github.com/VictorDmAlves/comfyui-vicnodes) — Smart Reroute v1.0 public integration contract and the validated v0.3.0, v0.4.0, and v0.6.0 Execution Flow integration patches.
- [ComfyUI frontend settings documentation](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/docs/SETTINGS.md) — native settings and tooltip definitions.
- [ComfyUI frontend extension development](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/docs/extensions/development.md) — extension registration and frontend architecture.
- [ComfyUI frontend LGraphCanvas](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/lib/litegraph/src/LGraphCanvas.ts) — connection drawing and native Reroute segmentation.
- [ComfyUI frontend LLink](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/lib/litegraph/src/LLink.ts) — link endpoints, parent Reroutes, and paths.
- [ComfyUI frontend execution store](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/stores/executionStore.ts) — execution events and Workflow ownership.
- [ComfyUI frontend app](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/scripts/app.ts) — canvas invalidation and execution updates.
- [ComfyUI frontend ExecutableNodeDTO](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/lib/litegraph/src/subgraph/ExecutableNodeDTO.ts) — Bypass slot selection and Mute behavior.
- [ComfyUI frontend execution utility](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/utils/executionUtil.ts) — graph-to-prompt compilation.
- [rgthree-comfy](https://github.com/rgthree/rgthree-comfy) — legacy Reroute compatibility. Thanks to the project and its contributors.
- [ComfyUI Releases](https://github.com/Comfy-Org/ComfyUI/releases) — backend releases and compatibility reference.
- [ComfyUI Frontend Releases](https://github.com/Comfy-Org/ComfyUI_frontend/releases) — frontend updates and canvas compatibility reference.

## License

See the [VicNodes LICENSE](../../LICENSE).
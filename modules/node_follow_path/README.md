<div align="center">

# Node Follow Path

**Keep important nodes accessible while navigating large Workflows, with movement constrained to a predictable path.**

<p align="center">
  <img src="./images/main.gif" alt="Node Follow Path Workflow" width="1000"/>
</p>

</div>

**Node Follow Path** is a frontend-only extension for **ComfyUI** that lets a node follow your canvas navigation while remaining constrained to a configurable path. It was designed to improve usability in large **Workflows**, keeping control nodes within reach without turning them into permanently floating elements.

## Latest release

### 1.0.1
- Fixed duplicated nodes inheriting the original node's saved path origin.
- Preserved path origins and tracking positions during Workflow tab switching and node reconstruction.
- Fixed saved-origin serialization for nodes without an existing onSerialize callback.
- Improved error isolation so a failing custom node does not interrupt the tracking of other nodes.
- Disable now pauses the node at its current position, while Restore Original Position remains the dedicated reset command.
- Improved runtime snapshot cleanup with a grace period for Undo/Redo and node reconstruction.
- Reduced unnecessary position updates when the canvas is idle.
- Optimized SVG path rendering to avoid rebuilding unchanged previews.
- Added defensive validation for invalid or extreme Workflow coordinates.

### 1.0
- Initial commit.

## Features

- **Horizontal (X)** and **Vertical (Y)** follow modes with configurable distance and direction.
- **Both Axes (L Path)** mode, where horizontal and vertical segments meet at the saved origin.
- **Interactive path preview** with draggable handles for the origin, X endpoint, and Y endpoint.
- **Discreet visual overlay** using dashed guides only, without covering the Workflow.
- **Zoom-aware movement** with limits defined in **Workflow canvas units**, not screen pixels.
- **Per-node configuration** through the node context menu and a compact editor.
- **Workflow persistence** for the saved origin and path settings.
- **Tab-aware behavior**, preserving the node's temporary position while keeping the configured path fixed.

## How It Works

1. Select a node in a classic-canvas **Workflow**.
2. Open the node menu and choose **Follow Path: Configure...**.
3. Enable the feature and choose a movement mode.
4. Set distances and directions, or enable the preview and drag the handles directly on the canvas.
5. Navigate the Workflow normally. The node will follow within the configured limits.

In **Both Axes (L Path)** mode, the node remains on the defined horizontal/vertical path and transitions between axes through the shared origin. It does not move freely inside a rectangular area and never takes a diagonal shortcut.

## Node Menu Actions

| Action | Description |
| --- | --- |
| `Follow Path: Configure...` | Open the configuration editor for the selected node. |
| `Follow Path: Enable` / `Disable` | Toggle the follow behavior on or off. |
| `Follow Path: Show Path Preview` / `Hide Path Preview` | Show or hide the dashed guide and draggable handles. |
| `Follow Path: Restore Original Position` | Return the node to its saved origin and disable follow mode. |

## Settings

| Setting | Description |
| --- | --- |
| **Enable movement** | Turns follow mode on or off for the selected node. |
| **Movement mode** | `Horizontal (X)`, `Vertical (Y)`, or `Both Axes (L Path)`. |
| **Distance X / Y** | Maximum displacement from the saved origin in Workflow canvas units. |
| **Direction X / Y** | Choose whether each axis extends right/left or down/up. |
| **Show path preview** | Display the dashed path and draggable handles on the canvas. |
| **Restore origin** | Move the node back to its saved origin and disable movement. |

## Technical Notes

- Configuration is stored per node in `node.properties.vic_follow_path`.
- The saved **Workflow** keeps the original node position and path settings, not the temporary follow position.
- The extension is **frontend-only** and does not create Python execution nodes.
- Runtime movement is computed from the LiteGraph camera (`offset` and `scale`) and constrained in Workflow coordinates.
- The path preview is rendered with SVG and remains independent from the node's actual UI and connections.
- The module is independent from **Fast Groups Control** and **rgthree**, even though it was initially validated with Fast Groups Control nodes.

## Compatibility

| Scope | Status |
| --- | --- |
| **ComfyUI classic canvas** | Supported |
| **Per-node configuration** | Supported |
| **Workflow save/load persistence** | Supported |
| **Workflow tab switching** | Supported |
| **Nodes 2.0** | Not part of the current scope |

## Sources

- [ComfyUI Frontend](https://github.com/Comfy-Org/ComfyUI_frontend) — official frontend implementation and extension lifecycle.
- [ComfyUI Core Extensions: Workflow Tab Lifecycle](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/docs/extensions/core.md) — per-Workflow graphs and the `afterLoadGraph` lifecycle on tab switches.
- [ComfyUI Frontend Extension Development Guide](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/docs/extensions/development.md) — extension structure and JavaScript loading.
- [ComfyUI JavaScript Extension Examples](https://docs.comfy.org/custom-nodes/js/javascript_examples) — context menus and frontend hooks.
- [ComfyUI Context Menu Migration](https://docs.comfy.org/custom-nodes/js/context-menu-migration) — node context-menu interfaces.
- [ComfyUI Serialization Callbacks Migration](https://docs.comfy.org/custom-nodes/js/serialization-callbacks-migration) — compatibility guidance for serialization hooks.
- [ComfyUI Node Geometry Migration](https://docs.comfy.org/custom-nodes/js/node-geometry-migration) — geometry handling and node positioning.
- [ComfyUI LiteGraph DragAndScale](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/lib/litegraph/src/DragAndScale.ts) — pan, zoom, and coordinate calculations.

## License

See the [VicNodes LICENSE](../../LICENSE).
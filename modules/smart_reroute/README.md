<div align="center">

# Smart Reroute

**Independent multi-channel routing for cleaner, more organized ComfyUI Workflows.**

![Smart Reroute Workflow](images/main.png)

</div>

## Latest release

### 1.0.2
- Improved validation of restored Workflow properties, channel labels, and node dimensions.
- Strengthened channel reordering rollback and connection integrity checks.
- Improved custom socket type validation and circular connection protection.
- Reduced redundant graph refresh operations and improved frontend error handling.
- Isolated Execution Flow overlay errors from Smart Reroute rendering.
- Improved Channel Manager cleanup and keyboard focus restoration.
- Standardized versioned module imports to prevent stale browser caching.
- Preserved existing Workflow compatibility, visual customization, and routing behavior.

### 1.0.1
- Fixed Channel Manager positioning after frontend updates by explicitly centering the modal in the viewport.
- Redesigned the Channel Manager with grouped appearance controls, color-coded channel rows, and compact action buttons.
- Added responsive sizing and internal scrolling with a persistent header and footer.
- Versioned the Channel Manager import to prevent stale cached modules and added duplicate-registration diagnostics.

### 1.0
- Initial commit.

## Features

Smart Reroute is a frontend-only virtual node. Each input is paired with the output at the same slot index. Multiple types can pass through one compact node without being packed, converted or copied. The frontend resolves virtual connections to their original sources when compiling the prompt. There are no additional backend execution nodes or Python dependencies.

## Usage

A new node contains one channel. Connect each source to its own input and route the corresponding output to one or more destinations. Right-click the node to manage its appearance and channels.

Smart Reroute also supports contextual node search. Drag a connection from an input or output socket and search for **Smart Reroute** to insert a compatible virtual routing node.

| Option | Description |
| --- | --- |
| Channel Manager... | Manage labels, node color, display, orientation and channel order. |
| Add Channel / Add 2 Channels | Append one or two independent input/output pairs. |
| Remove Empty Trailing Channels | Remove unused pairs at the end. Individual empty channels can also be removed in Channel Manager. |
| Reorder Channels | Move complete pairs up/down in Channel Manager, including connected pairs. Existing links follow their channel. |
| Orientation | Horizontal (left to right) or Vertical (top to bottom). Splines is the recommended Link Render Mode for vertical layouts. |
| Display | Compact, Labeled or Minimal. |
| Reset Size | Restore the default dimensions for the current layout and channel count. |
| Auto Add Channel | Optionally append a free pair when the last channel is used. Off by default. |

### Channel Manager

The Channel Manager provides a centralized interface for editing channel labels, reordering connected channels, adding or removing empty channels, and customizing node appearance.

Changes apply immediately. Custom labels and node colors are visual only and do not change channel types or routing behavior. The dialog supports internal scrolling when managing a large number of channels.

### Display and sizing

| Mode | Behavior |
| --- | --- |
| Compact (default) | 75 x 26 px for one horizontal channel at standard slot spacing. |
| Labeled | Show the inferred type or custom name for each horizontal channel. |
| Minimal | 55 px default horizontal width. |
| Vertical orientation | 26 x 75 px compact single-channel size, with inputs above and outputs below. Labels are hidden, not deleted. |

Resize manually using the node corner. Each orientation retains its own size preference. The default color follows the active ComfyUI theme; use the Channel Manager to customize it or reset to the theme. Socket colors retain their original type semantics. Splines is a useful ComfyUI Link Render Mode for vertical layouts; it is not forced by this module.

### Type safety

Smart Type Lock checks both input-first and output-first connections, including chained Smart Reroutes. Incompatible concrete types are rejected; a post-connect guard removes an incompatible new connection when necessary. Disconnecting the entire channel chain returns an unconstrained channel to wildcard. Existing links restored from a saved Workflow are not automatically deleted.

## Execution Flow

Smart Reroute works independently of [Execution Flow](../execution_flow/README.md). With the compatible Execution Flow update, each channel is traced independently through chains and branches, including horizontal and vertical layouts.

The following options are available in Execution Flow settings:

| Setting | Description |
| --- | --- |
| Animate Through Smart Reroute | Continue the active pulse between the channel sockets. |
| Highlight Smart Reroute Labels | Highlight the visible label of the active horizontal Labeled channel. |

Both options are enabled by default and can be disabled independently. The overlay does not alter data links or inference.

<p align="center">
  <img src="images/smart_flow_example.gif" alt="Execution Flow working with Smart Reroute">
</p>


## Notes

- Designed for the classic canvas; Nodes 2.0 support is not claimed.
- Reordering or removing slots may be blocked when floating links are attached or the frontend cannot safely update endpoint indices.
- Inserting into an existing link is not implemented. Vertical labels are intentionally hidden.
- Auto Add Channel may create a separate undo step depending on the frontend.
- If the Channel Manager displays an outdated interface after an update, restart ComfyUI and perform a hard browser refresh (`Ctrl + F5`). Check the browser console for duplicate Smart Reroute registration warnings.

## Sources

- [ComfyUI](https://github.com/Comfy-Org/ComfyUI)
- [ComfyUI frontend — native Reroute](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/extensions/core/rerouteNode.ts)
- [ComfyUI frontend — extension hooks](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/docs/extensions/core.md)
- [ComfyUI frontend — Vue definition registration](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/scripts/app.ts)
- [ComfyUI frontend — prompt compiler](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/utils/executionUtil.ts)
- [ComfyUI frontend — virtual output resolution](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/lib/litegraph/src/subgraph/ExecutableNodeDTO.ts)
- [LiteGraph — node API](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/lib/litegraph/src/LGraphNode.ts)
- [LiteGraph — connectivity system](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/lib/litegraph/src/connectivitySystem.ts)
- [LiteGraph — slot link management](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/lib/litegraph/src/node/slotLinks.ts)
- [LiteGraph — canvas drawing](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/lib/litegraph/src/LGraphCanvas.ts)
- [ComfyUI frontend — slot positions](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/renderer/core/canvas/litegraph/slotCalculations.ts)
- [ComfyUI frontend — link topology](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/docs/architecture/entity-interactions.md)
- [VicNodes — Execution Flow](https://github.com/VictorDmAlves/comfyui-vicnodes/blob/main/web/execution_flow/execution_flow.js)

## License

See the [VicNodes LICENSE](../../LICENSE).
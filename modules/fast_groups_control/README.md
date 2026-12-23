<div align="center">

# Fast Groups Control

**Compact, customizable group controls for ComfyUI — with independent Bypasser and Muter panels.**

![Fast Groups Control Workflow](./images/main.png)

</div>

Fast Groups Control brings two visual group controllers to **VicNodes**. Enable, bypass, or mute groups from one place, and customize which groups each controller displays. The built-in **Group Manager** offers visibility controls, custom labels, ordering, and protection against accidental panel actions without requiring rgthree.

## Latest release

### 1.0.2
- Hardened title regex filters against expensive patterns while preserving common safe expressions and literal search.
- Fixed group preference reconciliation so a different native group ID cannot inherit another group's saved settings.
- Fixed Group Manager cleanup when switching controller instances or removing a controller.
- Reduced repeated group membership calculations and limited background refreshes to the active Workflow tab.
- Grouped Bypass, Mute, and bulk actions into single Undo/Redo transactions when supported by the active ComfyUI canvas.
- Improved group discovery through the current frontend graph accessors, including instantiated nested subgraphs.
- Made the optional VicNodes startup-log patch use atomic file replacement while retaining its backup and repeat-run safeguards.
- Preserved both node IDs, their UI layout, Bypass/Mute behavior, and existing properties.fgc settings.

### 1.0.1
- Fixed the ComfyUI menu category: the two nodes now appear in VicNodes > Fast Groups Control, rather than __frontend_only__.
- Added explicit frontend-module metadata for the VicNodes startup log (through an optional, minimal root-loader patch).
- Kept the node type IDs unchanged for compatibility with existing Workflows.
- Preserved all existing Bypass, Mute, Group Manager, configuration persistence, and execution behavior.

## Nodes

Both nodes are available under **`VicNodes > Fast Groups Control`**.

| Node | Group turned off | Group turned on |
| --- | --- | --- |
| **Fast Groups Control - Bypasser** | Sets member nodes to **Bypass** (`mode = 4`) | Sets member nodes to **Always** (`mode = 0`) |
| **Fast Groups Control - Muter** | Sets member nodes to **Mute/Never** (`mode = 2`) | Sets member nodes to **Always** (`mode = 0`) |

These are frontend-only, virtual nodes: they have no connection ports and do not add execution steps to the generation queue.

## Getting started

1. Add **Fast Groups Control - Bypasser** or **Fast Groups Control - Muter** to your Workflow.
2. Use the controller's group rows to enable or disable the corresponding ComfyUI groups.
3. Click **Manage** in the node header (or **Manage Groups...** in its context menu) to open the **Group Manager**.
4. Choose which groups appear, customize their labels and order, or lock groups you do not want to change from that controller.

## Group Manager

| Feature | Description |
| --- | --- |
| **Show / Hide** | Display selected groups in the controller without changing their actual node modes. |
| **Custom Labels** | Give a group a shorter display name without renaming the group on the canvas. |
| **Pin Groups** | Keep frequently used groups at the top of the controller. |
| **Ordering** | Reorder groups manually by dragging or using the arrow controls; canvas-position, alphanumeric, and custom-prefix sorting are also available. |
| **Group Lock** | Prevent mode changes from this controller, including changes to shared nodes in overlapping groups protected by its locks. |
| **Bulk Actions** | Enable All, Bypass/Mute All, and Invert for visible, unlocked groups. |
| **Filters** | Match groups by title (including regular expressions) or color, independently of their visibility preferences. |
| **Navigation** | Optionally show arrows that focus the corresponding group on the canvas. |
| **Show All** | Make all groups visible and clear the active title and color filters without changing node modes. |
| **Reset Panel Settings** | Restore the controller's visibility, labels, ordering, locks, and filters to their defaults without changing node modes. |

Additional options include compact row density, optional nested-subgraph discovery, and manual panel resizing. Each Bypasser or Muter instance has its **own** labels, ordering, filters, visibility, locks, and layout preferences.

## Important behavior

- **Hiding is not disabling.** Unchecking **Show** removes a group from the controller list only; it does not bypass or mute its nodes.
- **Locks are local to a controller.** A lock protects against actions from that particular panel, not edits made directly on the canvas or by another controller.
- **Overlapping groups share nodes.** Changing one group can affect another that contains the same members. Mixed-state indicators reflect the actual LiteGraph node modes. For overlapping bulk inversion conflicts, enabling takes precedence.
- **Opening a Workflow does not reapply group modes.** Saved panel preferences are restored without changing the modes stored by ComfyUI.
- **Preferences are saved with the Workflow.** Controller options are stored in `properties.fgc`; ComfyUI serializes the actual node modes. Manually adjusted panel dimensions are retained.
- **Group identity can change.** Native group IDs are used when present; otherwise the controller relies on the title and approximate position. Renaming and moving an ID-less group substantially at the same time may require updating that group's saved preferences.
- **Subgraphs require context.** Nested-group discovery is optional; open the corresponding subgraph to navigate to groups inside it.
- **Panel height:** When more groups are available than the panel can display, resize the node to show additional rows or open the Group Manager. Hidden rows remain available for control and configuration.

## Credits

Special thanks to **[@rgthree](https://github.com/rgthree)**, creator of [rgthree-comfy](https://github.com/rgthree/rgthree-comfy) and the original **Fast Groups Muter** and **Fast Groups Bypasser**. Their group-control UX inspired this independent implementation. **Fast Groups Control does not require, import, or bundle rgthree code.**

## Sources

- [ComfyUI — JavaScript Extensions](https://docs.comfy.org/custom-nodes/js/javascript_overview) — frontend extension registration and loading.
- [ComfyUI — JavaScript Hooks](https://docs.comfy.org/custom-nodes/js/javascript_hooks) — extension and node lifecycle hooks.
- [ComfyUI frontend — Extension architecture](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/docs/extensions/core.md) — frontend integration conventions.
- [ComfyUI frontend — `LGraphGroup`](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/lib/litegraph/src/LGraphGroup.ts) — group membership, geometry, and identity.
- [ComfyUI frontend — `PrimitiveNode` / `widgetInputs.ts`](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/extensions/core/widgetInputs.ts) — frontend-only node category registration reference.
- [ComfyUI frontend — `LGraphCanvas`](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/lib/litegraph/src/LGraphCanvas.ts) — canvas interactions and node menus.
- [VicNodes — module loader](https://github.com/VictorDmAlves/comfyui-vicnodes/blob/main/__init__.py) — integration and module discovery within VicNodes.
- [rgthree-comfy — Fast Groups Muter](https://github.com/rgthree/rgthree-comfy/blob/main/src_web/comfyui/fast_groups_muter.ts) — original group-control interaction reference.
- [rgthree-comfy — Fast Groups Bypasser](https://github.com/rgthree/rgthree-comfy/blob/main/src_web/comfyui/fast_groups_bypasser.ts) — original bypass-control interaction reference.

## License

See the [VicNodes LICENSE](../../LICENSE).
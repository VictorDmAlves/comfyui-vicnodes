<div align="center">

# Workflow Recreator

**Rebuild an entire Workflow, preserving its structure while optionally resetting its editable values.**

![Workflow Recreator Workflow](./images/main.png)

</div>

Workflow Recreator is a frontend-only utility. It adds two commands directly to the ComfyUI Edit menu without adding a physical node to the canvas or requiring any Python packages.

It is particularly useful when adapting an existing Workflow into a new template and wanting to avoid carrying over stale node-instance metadata, preview state, or widget selections.

## Latest release

### 1.1.0
- Replaces the initial confirmation prompt with a three-column review of original values, actual recreated values, and each node's result.
- Displays all nodes in consistent ID order with original/new IDs, named widget values, serialized properties, custom persisted data, expandable long values, per-field differences, summary counts, search and result filters.
- Adds **Unchanged**, **Changed**, and **Skipped** states. New IDs alone do not count as a value change.
- Isolates attributable constructor, widget, geometry and port-validation failures: excludes affected nodes from recreation, retains their original IDs and serialized state, remaps mixed old/new link endpoints, and retries the remaining candidates. Includes individual failure reasons in the review.
- Keeps the review provisional until Apply changes; Cancel or Escape restores the original snapshot before closing the history transaction. Download original is available during review.
- Preserves the existing two Edit commands, strict graph/link/group/reroute validation, execution-queue protection, recovery fallback, and previous native/third-party/VicNodes compatibility fixes.
- Adds review-path and dialog-contract regression tests, including partial recreation, cancellation, mixed-ID topology, named serialization and global-failure safety.

### 1.0.1 (before refactoring in v1.1.0)
- Waits for the native ComfyUI V3 MatchType/Autogrow frontend frame callbacks before validating recreated or restored ports, including If/Else Switch and Soft Switch.
- For unresolved MatchType ports with unchanged names and link endpoints, replays the native input connection callback using the existing graph link. Strict type, port and topology validation remains active; incompatible changes still cause rollback.
- Preserves Unified Sampler Selector's selected sampler and full per-sampler parameter bank when recreating with the same values, using its serialized backend payload instead of replaying dynamic widgets.
- Keeps current constructor defaults when recreating without values; verifies the entire saved parameter bank after configuration and rollback.
- Preserves Node Follow Path configuration in the keep-values command, including enabled/paused state, movement mode, origin, axis distances and directions, and path preview. The reset command removes the entire configured follow path and leaves the node at its saved canvas origin.
- Verifies the persisted Follow Path configuration after recreation and rollback.
- Fixes false port-layout validation and rollback failures on Image and Text Tools Any Switch by awaiting its deferred type inference and dynamic socket refresh before capturing, validating, and restoring Workflow geometry.
- Adds port-level expected/actual diagnostics and preserves the initial failure reason if automatic rollback also fails.
- Fixes recreation of rgthree Fast Groups Bypasser and Fast Groups Muter by excluding their dynamically generated group rows, including frontend-numbered names such as `RGTHREE_TOGGLE_AND_NAV#1` and `#2`, from value restoration. Supports registered type aliases without excluding unrelated editable widgets.
- Preserves rgthree group-controller filters, sorting, navigation and toggle restrictions in the value-preserving command; resets these settings in the reset command without changing the actual member-node modes.
- Preserves native seed/noise seed values and their generation controls (fixed, randomize, increment, decrement) in the value-preserving command, including controls excluded from execution payloads but saved in Workflow JSON.
- Restores native seed controls before numeric seeds and verifies both live and serialized values; the reset command uses the node's current defaults.
- Adds explicit Fast Groups Control compatibility for both Bypasser and Muter: panel settings are preserved with values and reset without values.
- Preserves Fast Groups Control geometry after delayed group discovery and refresh.
- Fixes the false geometry-validation failure when recreating Smart Reroute nodes in either mode.
- Preserves Smart Reroute channel labels, orientation, display, body color, manual width/height, orientation-specific sizes, and auto-add behavior without copying private metadata.
- Restores node positions and sizes after node configuration and widget restoration, then validates after deferred layout updates.
- Keeps strict validation for links, slots, modes, node positions and sizes; adds expected/actual geometry details to errors.
- Adds regression coverage against the actual Smart Reroute v1.0.2 implementation using a LiteGraph test double.

### 1.0
- Initial commit.

## Usage

With the desired Workflow open and the generation queue idle, choose:

`ComfyUI > Edit > Recreate all nodes with the same value`

Recreates the nodes using their currently registered definitions, restores supported editable widget values and declared editable properties, and does not copy arbitrary old node properties or custom serialized metadata.

`ComfyUI > Edit > Recreate all nodes without the values`

Recreates the nodes using their current constructor defaults. Prompts, numbers, seeds, model selections, LoRA selections and other supported editable widgets return to the defaults supplied by each node, not necessarily empty strings or zero.

Both commands affect only the active root Workflow. Instead of an initial warning prompt, each opens a comparison window. Wait for the provisional recreation to finish, then review the results:

| Before · original values | After · proposed values | Result |
| --- | --- | --- |
| Original node title, ID and value snapshot | Actual values serialized after recreation, with new ID | Unchanged, Changed, or Skipped |

Rows are aligned by original node ID. Expand long prompts or JSON values, search by node title, type or ID, or filter by result. Changed values are highlighted; unchanged values do not count as changes merely because the node acquired a new ID. A node that already has default values may be unchanged even in reset mode. Properties (including Follow Path and group settings), serialized metadata, and other custom persisted data are also compared where available.

- **Apply changes:** finalizes the verified candidate as the active Workflow. Only successfully recreated nodes receive new IDs.
- **Cancel / Esc:** restores the original snapshot, including the original IDs and values. This does not send a synthetic Ctrl+Z or undo an earlier unrelated edit.
- **Download original:** exports a recovery copy of the pre-operation Workflow at any point in the completed review.

If a candidate node cannot be recreated safely, its original serialized definition and ID are used in the next attempt while the other nodes are rebuilt. Skipped rows include the reason. The operation never discards a connection to make a node pass validation. If no nodes can be recreated safely, the comparison is shown with Apply disabled.

## What is preserved?

| Feature | With values | Without values |
| --- | --- | --- |
| Position and size | Preserved | Preserved |
| Pin, collapse, bypass and mute | Preserved | Preserved |
| Titles and node colors | Preserved | Preserved |
| Groups and connections | Preserved | Preserved |
| Dynamic port layout | Preserved when compatible | Preserved when compatible |
| Supported user-editable widgets | Preserved | Current defaults |
| Native seed and generation control (fixed/randomize/increment/decrement) | Preserved | Current defaults |
| Declared editable node properties | Preserved | Current defaults |
| Fast Groups Control panel filters, labels, locks, visibility and ordering | Preserved | Current defaults |
| Fast Groups Control panel size and position | Preserved | Preserved |
| Node Follow Path configuration | Preserved | Reset (follow disabled, no assigned path) |
| Node Follow Path saved canvas origin | Preserved | Preserved |
| Unified Sampler Selector selection and per-sampler settings | Preserved | Current defaults |
| rgthree Fast Groups controller settings | Preserved | Current defaults |
| Internal node metadata | Fresh defaults | Fresh defaults |
| Node IDs | New IDs for recreated nodes; original IDs for skipped nodes | New IDs for recreated nodes; original IDs for skipped nodes |

The Unified Sampler Selector maintains a bank of parameters for all previously selected sampler families. The keep-values command restores that full bank, not only the currently visible controls. The reset command initializes a fresh bank with the node's current defaults.

The new node IDs deliberately prevent reuse of state keyed solely to the previous node IDs. Node Follow Path's saved configuration is restored only in the keep-values command. The reset command clears the entire path configuration (including enabled/paused state and preview); the node remains at its serialized origin, with no assigned path. Temporary camera anchors, animation state and the current followed screen position are not copied; when retaining values, the new node begins a fresh follow session from its saved origin. The graph-level Workflow data, including groups and native reroute definitions, is preserved; arbitrary external caches, saved images, installed models, and existing Workflow files are not deleted.

Fast Groups Control (Bypasser and Muter) uses explicit serialized panel preferences rather than native widgets. The value-preserving option restores its filters, ordering, visibility, aliases, pins, locks and display settings. The reset option restores their defaults without altering the actual Bypass/Mute states of other nodes. If clearing the panel settings changes its automatic preferred height, the existing panel size is kept as a manual size to prevent resizing on the next refresh.

The rgthree Fast Groups Bypasser and Fast Groups Muter dynamically recreate their toggle/navigation rows from the modes of the nodes in the groups. The recreator does not replay these toggles. It preserves actual member-node modes in both commands and only restores the controller's supported filter, sorting, navigation and restriction properties when keeping values. If reset reveals more groups, rgthree may subsequently expand its panel to fit the additional rows.

## Safety

The extension captures the original Workflow and builds a provisional candidate using newly instantiated definitions. It uses native graph configuration, waits for supported dynamic callbacks, then checks node modes, geometry, ports, links, groups, reroutes and supported values. Canvas interaction is blocked by the modal while the provisional graph and a single history transaction are active.

Node-specific failures are collected and excluded together. Each retry uses the original snapshot and cached plans, not the damaged intermediate graph. Skipped nodes retain original IDs and verified serialized values/properties/custom data; links and group membership are remapped against the mixed set of old/new IDs. Dependent nodes affected by a failed port or widget may also be skipped. This uses native full-graph configuration, so even skipped nodes may be reconstructed internally from their original data: private runtime state that is not stored in the Workflow JSON cannot be guaranteed to survive.

If a configure exception cannot be attributed to an individual node, a global validation fails, or a skipped node cannot retain its original serialized state, the extension cancels and restores the original snapshot rather than silently accepting a broken Workflow. It revalidates the candidate at Apply time and rejects late changes not shown in the review. If restoration fails, or the Undo checkpoint cannot be confirmed, it offers the original recovery JSON.

Use **Ctrl+Z** immediately after a successful operation to revert through ComfyUI's native history. As with any bulk graph edit, save a separate backup of important Workflows before testing.

## Compatibility and limitations

- Designed for the classic ComfyUI canvas and current frontend command-registration API.
- Supports conventional numeric and string node IDs in legacy array-format and newer object-format link data.
- Subgraphs are intentionally excluded in v1.0; Workflows containing them are rejected before changes.
- Custom nodes can implement their own serialization, dynamic widget creation, storage, and callbacks. Values stored only in private properties, hidden metadata widgets, custom DOM state, or storage outside the graph cannot be preserved or reset generically. New IDs do not delete external data.
- The extension retains known graph layout information and node IDs are intentionally changed. External extensions that store references to node IDs outside the standard graph topology may need their settings rebuilt. This includes saved presets, external automation, or caches that identify nodes by ID.
- If a dynamic node does not recreate its connected slots or supported editable widgets correctly, attributable failures are excluded and the rest are retried. Unattributable or global failures still cause rollback. Skipped nodes retain serialized state, not necessarily non-serialized caches or the original JavaScript object.
- The preflight instantiates node definitions without adding them to the graph. Third-party constructors may still perform their own actions; the extension does not invoke button callbacks or delete files.
- The automated regression suite exercises the actual Smart Reroute v1.0.2, Fast Groups Control v1.0.2, Image and Text Tools v1.1.0 Any Switch, Node Follow Path v1.0.1, and Unified Sampler Selector v1.0.1 JavaScript implementations over LiteGraph test doubles, and simulates the native seed widget serialization contract, rgthree's delayed group-row creation, and native ComfyUI MatchType frame-based port resolution. The v1.1 review path is covered by the same integration doubles plus selective-retry, snapshot cancellation, mixed ID, comparison and modal DOM contract tests. Actual browser rendering, full ComfyUI integration, native Undo stack, Persistent Save Image, Unified Model Loader, and rgthree still require direct validation.

## Sources
- [ComfyUI frontend — Extension API](https://github.com/Comfy-Org/ComfyUI_frontend#extension-api)
- [ComfyUI frontend — Change Tracker / Undo and Redo](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/docs/architecture/change-tracker.md)
- [ComfyUI frontend — Widget serialization](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/docs/WIDGET_SERIALIZATION.md)
- [ComfyUI frontend — MatchType/Autogrow implementation](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/core/graph/widgets/dynamicWidgets.ts)
- [ComfyUI — reported deferred MatchType resolution](https://github.com/Comfy-Org/ComfyUI/issues/18558)
- [ComfyUI LiteGraph](https://github.com/Comfy-Org/litegraph.js)
- [rgthree-comfy — Fast Groups controller implementation](https://github.com/rgthree/rgthree-comfy/blob/main/src_web/comfyui/fast_groups_muter.ts)
- [ComfyUI-Manager](https://github.com/Comfy-Org/ComfyUI-Manager) — inspiration for the individual node recreation concept. Workflow Recreator is an independent implementation and does not depend on Manager.

## License

See the [VicNodes LICENSE](../../LICENSE).
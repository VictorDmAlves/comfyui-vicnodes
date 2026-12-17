</div>

<div align="center">

# VicNodes Studio

**Turn your existing ComfyUI Workflows into customizable graphical interfaces.**

![VicNodes Studio Workflow](./images/main.png)

</div>

VicNodes Studio brings a graphical workspace to ComfyUI without replacing the traditional canvas. Open an existing Workflow, edit its original node controls, generate images, and organize the interface to suit your needs. Switch between Studio and the canvas whenever you like.

It uses the native ComfyUI frontend, live graph, execution engine and user storage. No additional Python dependencies, frontend build, or separate generation server are required.

## Latest release

### 1.1
- Universal Button Detection for standard and third-party widgets.
- Preserved native adapters, original callbacks, dialog handoff and automatic return for simple actions.
- Aligned sidebar padding.

### 1.0
- Initial commit.

## Features

| Feature | Description |
| --- | --- |
| Studio View | Automatically exposes supported node controls, grouped into searchable panels. |
| Workflow Library | Browse saved Workflows and open tabs, filter by folder, and use custom covers. |
| Native integration | Edit original widget values and open supported custom editors over Studio. |
| Universal Button Detection (v1.1) | Discover standard, custom canvas and unambiguous DOM buttons from third-party nodes without requiring a dedicated adapter. |
| Execution Controls | Native node and canvas group modes, rgthree Fast Muter / Bypasser and Fast Groups Control (VicNodes), including inactive node panels. |
| Workflow tabs | Switch and close native Workflow tabs, with active, queued and running indicators. |
| Generation controls | Native queue, Batch Count, Run, Run Front, interrupt and supported Auto Queue modes. |
| Live Preview | Native sampling previews, compact header progress and execution status. |
| Assets | Newest-first output groups, batch counts, observed run durations, image viewer and downloads. |
| Workflow notes | Read-only native Note and MarkdownNote panels, including formatted Markdown and safe links. |
| Studio Builder | Customize sections, node order, labels and control visibility without changing the graph. |
| Independent Studio | Open the Library or a saved Workflow in a new browser window/tab or through a direct link. |
| Persistent profiles | Store custom layouts and explicit covers in the native ComfyUI user directory. |

## Quick start

1. Open a Workflow in ComfyUI and click **Studio** in the action bar. Alternatively, use **VicNodes → Open in Studio** or the canvas context menu (entry-point availability depends on the frontend).
2. Edit prompts, models, samplers and other supported controls. Changes update the original node widgets and invoke their callbacks. Connected controls indicate their upstream source rather than duplicating editable inputs.
3. Set **Batch Count** and click **Run**. Use **Run Front** to queue at the front, or **Interrupt** to stop a running job.
4. Inspect results in the **Assets** panel and expand or download images using the built-in viewer.
5. Open **Builder** to personalize the interface, or **Library** to open another Workflow. Click **Back to Workflow** to return to the canvas and save the native Workflow normally.

## Workflow Library & tabs

![VicNodes Studio Library](./images/example2.png)

Browse saved Workflows, open tabs and temporary Workflows; search by name/path or filter by folder. **Open Studio** opens the graphical interface, while **Open Workflow** returns to the native canvas. Native tab activation and close commands preserve unsaved edits when supported. The Library does not rename, delete or overwrite Workflow files. Refresh updates the library and saved Builder profiles; modified native tabs are not forcibly reloaded.

The header mirrors native open Workflow tabs. The selected tab is blue, running jobs are green, and queued jobs are amber when native job ownership is available. Overflow scrolls horizontally. Each Workflow retains its Studio search, collapsed panels, scroll and selected image during the session.

Cards display explicitly chosen covers only. Long names and paths are truncated with full text available on hover. Running a Workflow never creates an automatic cover.

## Node controls & native tools

Studio exposes supported numeric, toggle, dropdown, text and multiline widgets, including native CLIP prompts and Style String Injector. Available widget tooltips are reused. Connected inputs link back to their source panel when available. Bypassed and muted nodes remain visible with a status badge and their regular controls disabled until reactivated. Unsupported widgets are not made editable. **Open Node on Canvas** selects and fits the original node when supported.

Native tool adapters recognize supported buttons and editors in VicNodes modules, including Spatial LoRA, Spatial Prompt, Latent Size Picker, Style String Injector, image loaders, Visual Compare, Experiment Studio, Video Tools and Fast Groups Control. Compatible native editors open centered above a dimmed Studio and retain their original callbacks. Tools that cannot be hosted safely remain accessible through the native canvas. No editor is cloned or embedded through an iframe.

## Universal Button Detection

Studio inspects live widgets independently of their node's developer or registered type. Standard button widgets, explicitly typed or identified custom canvas buttons, and unambiguous DOM buttons with native click behavior appear under **Native Tools**. Existing adapters continue to cover special widget names and compatibility behavior. A custom widget with a command-like label and no stored value may also be recognized; an ordinary value callback alone is not a button. Composite DOM editors with several possible actions are not guessed.

Detection never invokes the button. Only a user click calls its original callback or DOM click handler, retaining the original node and canvas context. Buttons are rechecked before activation, so links, hidden/disabled controls and muted/bypassed nodes are respected. Compatible dialogs use the existing Studio overlay handoff; simple commands that finish without opening a dialog return to Studio automatically after a short observation window. For unrecognized, delayed or canvas-only editors, **Return to Studio**, **Use canvas**, and **Open Node on Canvas** remain available. This is best-effort compatibility, not a guarantee that all third-party widgets or custom dialogs can be embedded.

## Execution Controls (Bypass & Mute)

Studio reads execution modes from the same live graph that ComfyUI queues. No nodes or links are removed or recreated when a mode changes.

| Controller | Controls in Studio |
| --- | --- |
| Native ComfyUI | **Group Execution Mode** for canvas groups and **Execution Mode** for ungrouped supported non-virtual nodes: Active, Muted, Bypassed. Unsupported execution modes are not replaced. |
| rgthree | Fast Groups Bypasser, Fast Groups Muter, Fast Bypasser and Fast Muter. The original dynamic toggles appear in **Execution Controls** and call their native mode-change handlers, preserving the controller's restrictions. |
| VicNodes Fast Groups Control | Bypasser and Muter, with the original visible group list, aliases, active/disabled/mixed/empty states and locked groups. Calls the existing Fast Groups Control core, including protection of overlapping locked groups. |

Inactive individual node panels start collapsed, show **Bypassed** or **Muted**, and reopen when reactivated. Canvas groups use the separate expansion policy below. Expand an ungrouped inactive card to change its native execution mode, or use the collective group control to enable a grouped branch. The original widget values, links and Builder configuration remain intact. For example, keep a SeedVR2 upscale group bypassed by default and enable it only when the additional pass is needed. Save the Workflow normally in ComfyUI to persist graph modes.

### Canvas groups

Studio automatically discovers real groups in the root Workflow using LiteGraph's live group membership. Each nonempty canvas group is shown once as a collapsible panel in **Workflow Groups**, containing its actual member node panels. The **Group Execution Mode** selector is in the group header and remains accessible when collapsed, including when no rgthree/Fast Groups Control node is installed. Its state is **Active**, **Muted**, **Bypassed**, or **Mixed** when the supported members have different modes.

Changing the collective mode applies the selected mode to every supported non-virtual member, including nodes with no editable widgets and members hidden by the Builder. Nodes outside the group are unaffected, except where native controller callbacks themselves propagate a mode change. Overlapping groups share their actual member nodes, so a change to one group may update the state of another. Virtual nodes, unsupported execution modes and nested subgraph internals are not rewritten by this direct control. If a native mode setter rejects a change, Studio attempts to restore the prior modes.

Groups start expanded unless every supported execution member is bypassed. Fully bypassed groups start collapsed; reactivating a bypassed group expands it. Mixed and muted groups start expanded as well. Manual expansion/collapse is remembered during the current browser session, including Workflow switches, and a reload reuses the initial policy. Ungrouped nodes retain the original automatic sections and individual **Execution Mode** selector. The individual native execution selector is omitted for grouped members to avoid incomplete activation. Group hierarchy follows native group containment; where groups overlap rather than nest, each node is displayed only once in its most specific group, while every collective mode action still uses the full native membership.

Builder supports renaming, hiding, reordering, and moving top-level group panels between sections, and renaming, hiding or reordering child nodes and nested groups within their actual parent. Canvas membership itself cannot be reassigned in Builder, because that would misrepresent which nodes the collective mode controls. **Expand non-bypassed group by default** is enabled unless explicitly disabled in the saved Builder layout; it allows overriding the initial opening of a non-bypassed group. Fully bypassed groups always start collapsed on a fresh session. Hiding a group hides its entire presentation subtree without changing execution modes. Previously saved node widget settings, labels and order are retained; category placement of grouped nodes is superseded by live canvas membership. Native group IDs are used for layout keys when available; older groups without IDs use their title and occurrence.

**Sort Groups** in the Builder offers alphabetical A–Z / Z–A, natural alphanumeric ascending / descending (e.g. 1, 2, 10 rather than 1, 10, 2), and original Workflow order. It sorts displayed group labels among sibling groups in their existing section or parent group; individual node order and section placement remain unchanged. Sorting is a draft action, so **Save Layout** persists the resulting order and manual reordering remains available afterward. Use the same action again after adding or renaming groups if desired.

Search reveals matching nodes inside collapsed groups (including their ancestors) and restores the previous expansion state when cleared.

The collective selector is a **direct canvas mode edit**, independent of rgthree and Fast Groups Control policies. Use the existing controller's own toggles when its restrictions, locks or exclusivity settings must apply. Those controller widgets remain unchanged.

The **Workflow Groups** section is first when groups are present. **Execution Controls** continues to contain the dedicated rgthree and VicNodes controller nodes when ungrouped. Workflows without canvas groups keep the original sections and behavior. Saved sections and custom ungrouped node placement are preserved. The Builder can rename, reorder, hide or move execution controls to Advanced Settings just like other fields; layout edits never apply a graph mode. Individual native mode controls are independent of controller restrictions (as on the canvas); use the group controller itself to respect its locks and exclusivity policies. Dynamic rgthree group controls use native IDs when available, otherwise their labels and occurrence; renamed or recreated groups may require layout adjustment.

Fast Groups Control requires its existing VicNodes module (v1.0.1 core API). rgthree requires the corresponding installed nodes. Studio does not bundle, replace or require either optional extension when it is absent. Controller settings and unsupported controls can still be edited on the native canvas. The controller's own state refresh cadence applies; an older controller/frontend may require returning to the canvas for unsupported operations.

## Generation, Live Preview & Assets

**Batch Count** is the number of queued Workflow executions, not the latent `batch_size`. Run Front (or Shift-click Run) queues at the front. Interrupt uses native interruption and does not delete queued jobs. Disabled, Instant and On Change use the native queue settings store if available; otherwise manual generation remains available. Auto Queue and interruption follow native shared-server behavior.

The thin green header line reflects reported node progress, not an estimated percentage of the entire Workflow. The status field reports the current stage. Live previews depend on the native ComfyUI Live Preview Method and the events actually delivered to this frontend session.

To disable intermediate frames, go to **Edit → Settings → VicNodes → Studio → Dynamic Preview**. Enabled by default. Turning it off keeps the progress bar and final results active; it does not change native preview generation or GPU settings.

Assets opens by default and remembers the open/closed preference in the browser. Output images are grouped by observed job and output node when available, with actual image counts and elapsed run duration (excluding queue wait). Old or unattributed outputs appear as **Observed outputs**, without invented timing. Input images are separate and do not count as generated results. The gallery retains up to 200 observed images per live graph/path during the session, not a complete disk history.

- **Previous / Next:** navigate the observed results; the viewer shows current/total count.
- **Expand:** open the image in the full browser viewport.
- **Save Image / Save All:** download the original available files without recompression or a new run. Multiple downloads may require browser permission.
- **Clear All:** clear observed results after confirmation; when a supported Persistent Save Image reset callback is recognized, it also resets that gallery. Saved files and input images are never deleted. Native output references that were not reset may reappear after a page reload.
- **Live:** resume following the current generation.

## Workflow Notes

Native **Note** and **MarkdownNote** nodes are shown as readable, collapsible cards. Notes follow their real canvas group (including informational-only groups), or appear under Utilities if ungrouped. Plain Note preserves line breaks and literal text. MarkdownNote supports headings, emphasis, lists, tables, code, quotations, horizontal rules and clickable HTTP(S)/email links. Heading sizes are scaled for the Studio sidebar. Edit the original note on the canvas; Studio reflects changes from the live widget and includes note text in search.

Notes are presentation-only: they have no execution or editable parameter controls and do not contribute to a group's execution state. Group Bypass/Mute actions do not modify notes. In Builder, notes can be renamed, reordered, hidden and set to open or close by default, just like other presentation elements. Unsaved note text belongs to the native Workflow, not Builder profiles.

Markdown parsing uses a bundled MIT-licensed Marked 17.0.5 release, without a CDN or installation step. Only allowlisted HTML elements are rebuilt into the interface; unsafe URLs, active HTML, inline styles and executable attributes are not carried over. External images are represented as links rather than fetched automatically.

## Studio Builder

![VicNodes Studio Builder](./images/example1.png)

Open **Builder** to edit the presentation of the active Workflow. The layout is a draft until you choose **Save Layout**; **Cancel** discards draft changes, and **Reset Layout** restores the automatic layout in the draft.

- Create, rename and reorder sections.
- Drag nodes between sections, reorder them, rename their visible labels or hide their panels.
- Reorder and rename supported fields, hide them, or place them in a collapsible **Advanced Settings** panel.
- Use **Load Saved Layout** to copy the presentation from a saved profile with matching node IDs and types. The source profile stays unchanged.

Hidden nodes and fields still execute with their original values. The Builder does not change node IDs, connections, execution settings or the Workflow JSON.

### Workflow covers

In **Builder → Workflow Cover**, upload an image or choose **Use Current Output**. Studio saves a resized JPEG thumbnail (up to 640 pixels). **Remove Cover** returns the card to its placeholder. Cover changes save independently of the layout draft. No original output file is deleted or modified.

### Profile storage & recovery

Saved layouts and covers are stored per native user, typically in:

```text
ComfyUI/user/default/studio_builder/
```

Each `.studio.json` profile records the Workflow path, available UUIDs, node inventory, layout, cover and update time. **Library → Manage Builder Cache** lists and removes profiles without deleting original Workflows or output files. Back up this directory to preserve customizations. Legacy v0.4.0 browser profiles are migrated only after successful server storage or when an authoritative server record exists.

The saved path takes priority. Studio also attempts UUID-based recovery for imported Workflows, including reading original PNG metadata before native loading. Automatic recovery requires an identifiable, unambiguous match; if it fails, use **Load Saved Layout** for a compatible node inventory. The manual option is also useful when reusing a layout on another Workflow. Save temporary/imported Workflows as JSON before persisting their own layouts or covers. Renamed/moved files are not guaranteed to retain the same profile. Concurrent profile edits from different browser sessions are not merged.

## Independent Studio

![VicNodes Independent Studio](./images/example3.png)

Open **Window** in Studio or Library to open a dedicated window, a new browser tab, or copy a direct link. The VicNodes menu also offers **Open Studio in New Window** and **Open Library in New Window**.

Example URLs (adjust the origin for your installation):

- Library: `http://127.0.0.1:8188/?vicstudio=library`
- Workflow: `http://127.0.0.1:8188/?vicstudio=workflow&vicworkflow=workflows%2FMy%20Workflow.json`

The current address follows Workflow tab changes in dedicated mode. Refreshing the URL attempts to reopen the saved Workflow. Invalid or missing paths fall back to the Library. Back to Workflow returns to the traditional canvas in the same window. Save temporary Workflows before creating direct links.

A separate window has its own frontend session. Saved Workflows, Builder profiles, models, plugins, server queue and output files are shared, but unsaved changes, temporary Workflows, live view state and Assets history are not synchronized across windows. Save before opening a second session and avoid concurrent edits to the same Workflow. Live frames from another window may not be delivered. ComfyUI must already be running; direct URLs do not provide hosting, authentication or HTTPS by themselves. Do not expose an unprotected ComfyUI server to the public internet.

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| Ctrl / Command + Up Arrow | Increase selected/current prompt weight by 0.05 in Studio |
| Ctrl / Command + Down Arrow | Decrease selected/current prompt weight by 0.05 in Studio |
| Left / Right Arrow | Previous / next output, including expanded viewer |
| Escape | Close viewer or active dialog; otherwise return to the Workflow or close Library |
| Shift + click Run | Queue at the front (mouse modifier) |

Arrow navigation does not intercept editable fields. Native editors and the canvas keep their own keyboard handling. Prompt weight syntax is not a guarantee of model-specific interpretation.

## Compatibility & notes

- Studio operates on the live root graph. Nested subgraph controls and arbitrary custom widgets are not guaranteed to be exposed; use the native canvas for unsupported controls.
- Native workspace commands, Auto Queue and custom-editor integration depend on the installed ComfyUI frontend. Missing APIs or incompatible editors may require fallback to the canvas. Native execution is retained.
- Job attribution and preview delivery depend on native event metadata. Older frontends and jobs submitted in other sessions may not expose complete status or timing. Temporary output files may expire.

## Sources

- [ComfyUI server — Native per-user file storage](https://github.com/Comfy-Org/ComfyUI/blob/master/app/user_manager.py)
- [ComfyUI frontend — Workflow identity and native loading service](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/platform/workflow/core/services/workflowService.ts)
- [ComfyUI frontend — Native file import and drop handling](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/scripts/app.ts)
- [ComfyUI Wiki — Edit Token Weight precision](https://comfyui-wiki.com/en/interface/settings/comfy)
- [ComfyUI frontend — Native prompt attention shortcut](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/extensions/core/editAttention.ts)
- [ComfyUI frontend — Queue commands](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/platform/queue/commands/useQueueCommands.ts)
- [ComfyUI frontend — Native queue settings store](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/platform/queue/stores/queueSettingsStore.ts)
- [ComfyUI frontend — Settings API](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/docs/SETTINGS.md)
- [Persistent Save Image — Reset behavior](https://github.com/VictorDmAlves/comfyui-persistent-save-image)
- [ComfyUI frontend — Native Fit View command](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/composables/useCoreCommands.ts)
- [ComfyUI frontend — Execution store](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/stores/executionStore.ts)
- [ComfyUI frontend — Multiline STRING widget](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/renderer/extensions/vueNodes/widgets/composables/useStringWidget.ts)
- [ComfyUI frontend — Extension development](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/docs/extensions/core.md)
- [ComfyUI frontend — Public extension API](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/types/comfy.ts)
- [VicNodes — Module loader](https://github.com/VictorDmAlves/comfyui-vicnodes/blob/main/__init__.py)
- [ComfyUI frontend — ExtensionManager and native Workflow store](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/types/extensionTypes.ts)
- [ComfyUI frontend — Workflow store](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/platform/workflow/management/stores/workflowStore.ts)
- [ComfyUI frontend — Native ButtonWidget callback](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/lib/litegraph/src/widgets/ButtonWidget.ts)
- [ComfyUI frontend — Widget interfaces](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/lib/litegraph/src/types/widgets.ts)
- [VicNodes — Module inventory](https://github.com/VictorDmAlves/comfyui-vicnodes)
- [ComfyUI frontend — LGraphNode execution mode setter and changeMode](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/lib/litegraph/src/LGraphNode.ts)
- [rgthree — Fast Groups Muter and native toggle handler](https://github.com/rgthree/rgthree-comfy/blob/main/src_web/comfyui/fast_groups_muter.ts)
- [rgthree — Fast Groups Bypasser](https://github.com/rgthree/rgthree-comfy/blob/main/src_web/comfyui/fast_groups_bypasser.ts)
- [rgthree — Individual node mode changer and restrictions](https://github.com/rgthree/rgthree-comfy/blob/main/src_web/comfyui/base_node_mode_changer.ts)
- [rgthree — Fast Muter](https://github.com/rgthree/rgthree-comfy/blob/main/src_web/comfyui/muter.ts)
- [rgthree — Fast Bypasser](https://github.com/rgthree/rgthree-comfy/blob/main/src_web/comfyui/bypasser.ts)
- [VicNodes — Fast Groups Control frontend](https://github.com/VictorDmAlves/comfyui-vicnodes/blob/main/web/fast_groups_control/fast_groups_control.js) and [group reconciliation, locks and change routines](https://github.com/VictorDmAlves/comfyui-vicnodes/blob/main/web/fast_groups_control/groups_core.js) (original v1.0.1 module archive consulted).
- [ComfyUI frontend — LGraphGroup live membership and native group IDs](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/lib/litegraph/src/LGraphGroup.ts)
- [ComfyUI frontend — Native Note and MarkdownNote registration and text widgets](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/extensions/core/noteNode.ts)
- [Marked Markdown parser, v17.0.5](https://github.com/markedjs/marked/tree/v17.0.5) (bundled unmodified, MIT license included).

## License

See the [VicNodes LICENSE](../../LICENSE).
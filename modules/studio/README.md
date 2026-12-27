</div>

<div align="center">

# VicNodes Studio

**Turn your existing ComfyUI Workflows into customizable graphical interfaces.**

![VicNodes Studio Workflow](./images/main.png)

</div>

VicNodes Studio brings a graphical workspace to ComfyUI without replacing the traditional canvas. Open an existing Workflow, edit its original node controls, generate images, and organize the interface to suit your needs. Switch between Studio and the canvas whenever you like.

It uses the native ComfyUI frontend, live graph, execution engine and user storage. No additional Python dependencies, frontend build, or separate generation server are required.

## Latest release

### 1.3.2
- Added a live execution queue counter and an integrated queue manager directly within Studio.
- Added running and queued job lists with Workflow identification, native queue priority, and real-time node progress.
- Added individual job cancellation and a Clear Pending action with confirmation, preserving running executions.
- Added native queue synchronization across Studio, the ComfyUI canvas, and browser windows.
- Added full English and Brazilian Portuguese localization and theme support for the new queue controls.

### 1.3.1
- Added native Mask Editor integration directly within Studio for Load Image, Load Multi Image, and Load Multi Image Encoded.
- Added slot-aware mask editing with automatic input preview and Assets synchronization.
- Fixed false unavailable-image warnings after saving masks through ComfyUI's native Mask Editor.

### 1.3.0
- Added six Studio themes: Default, Graphite, Midnight, Forest, Amber and Rose.
- Added live theme previews directly within native ComfyUI Settings.
- Added English and Brazilian Portuguese localization for Studio and Library, managed through Settings.
- Added a configurable option to automatically open the Assets panel, enabled by default.
- Added Execution Flow, a lightweight, scrollable timeline displaying native node execution in real time, with success, error and interruption indicators.
- Added an option to enable or disable Execution Flow, enabled by default.
- Added clickable VicNodes logos in Studio and Library to open native ComfyUI Settings without leaving the current interface.
- Improved interface consistency, accessibility and native ComfyUI integration.
- Updated documentation and expanded regression validation.
- Added independent MODEL and CLIP strength controls for all four LoRA slots in both Diffusion and Checkpoint loaders, with full Builder and Preset integration.
- Improved prompt and direct-link copying with a fallback for browsers where the Clipboard API is unavailable or restricted, including HTTP-based ComfyUI installations.
- Added embedded Studio Builder layout snapshots to compatible generated PNG metadata.
- Added historical layout recovery independently of the Builder Cache through Load Saved Layout.
- Added direct PNG layout import without loading or modifying the original Workflow.
- Improved feedback for missing, incompatible, or unsupported saved layouts.
- Added localized last-saved date and time for each profile in Manage Builder Cache.

### 1.2.0
- Added an optional Studio action-bar button, configurable through ComfyUI Settings under VicNodes and enabled by default.
- Added visual Workflow diagnostics for missing models, unavailable widget values, validation errors and execution failures.
- Improved error status persistence to prevent unrelated interface actions from overriding active Workflow errors.
- Introduced Studio-exclusive Workflow presets, with support for saving, loading and overwriting node parameters and execution modes.
- Added restoration of compatible node values and execution modes from the last saved Workflow.
- Added compact SVG preset action buttons with tooltips and a wider preset selector.
- Added live preset identification, including Base, applied preset name and modified preset states.
- Preserved Builder layouts, node ordering and graph connections independently of presets.
- Integrated preset storage into existing Studio Builder profiles.
- Added individual profile file sizes to Manage Builder Cache.
- Introduced image-drop import options for opening Workflows on the native canvas, opening them directly in Studio or extracting positive and negative prompts from embedded PNG metadata.
- Added prompt extraction support for native CLIP Text Encode, VicNodes Style String Injector and compatible sampler conditioning connections.
- Unified compact execution mode selectors across grouped and standalone nodes.
- Standardized Workflow Library status indicators and repositioned the Open active in Studio button.
- Updated documentation and improved overall interface consistency.

### 1.1.1
Native Integration, Workflow Controls & Usability Improvements:
- Load Multi Image & Load Multi Image Encoded: Added input image previews to node panels and Assets, including support for multiple populated image slots.
- Multi-Image Controls: Integrated native Previous, Next, Add, Remove, Clear and Upload/Replace actions, preserving original callbacks and slot management.
- Persistent Save Image: The Assets Clear All action now also resets the native Persistent Save Image gallery. Standard Save Image nodes retain their original behavior.
- Workflow Image Import: Dragging an image containing Workflow metadata into Studio opens it in a new Workflow tab without leaving the Studio interface.
- Individual Node Execution Modes: Added independent Active, Muted and Bypassed controls for nodes inside groups, while preserving collective group controls and Studio Builder customization.
- Refresh Models: Added a dedicated refresh button and support for the native R keyboard shortcut.
- Memory Management: Integrated native Unload Models and Free Model and Node Cache commands, with dedicated icons and tooltips.
- Native Notifications: ComfyUI notifications are now displayed above Studio on supported frontends, preserving their original appearance and behavior.
- Workflow Tab Management: Added middle-mouse-button support for closing Workflow tabs, respecting native unsaved-change confirmations.
- Visual Improvements: Added a blue highlight to the active Live Preview button, consistent with the Assets button, and improved toolbar alignment.

### 1.1.0
- Universal Button Detection for standard and third-party widgets.
- Preserved native adapters, original callbacks, dialog handoff and automatic return for simple actions.
- Aligned sidebar padding.

### 1.0
- Initial commit.

## Features

| Feature | Description |
| --- | --- |
| Studio View | Automatically exposes supported node controls, grouped into searchable panels. |
| Workflow Library | Browse saved Workflows and open tabs, filter by folder, and use custom covers; shared Studio status styling and direct access to the active Workflow. |
| Native integration | Edit original widget values and open supported custom editors over Studio. |
| Universal Button Detection | Discover standard, custom canvas and unambiguous DOM buttons from third-party nodes without requiring a dedicated adapter. |
| Execution Controls | Native node and canvas group modes, rgthree Fast Muter / Bypasser and Fast Groups Control (VicNodes), including inactive node panels. |
| Workflow tabs | Switch and close native Workflow tabs (including middle-click), with active, queued and running indicators. |
| Generation controls | Native queue, Batch Count, Run, Run Front, model refresh, memory management, interrupt, live execution queue with individual cancellation and supported Auto Queue modes. |
| Live Preview | Native sampling previews, compact header progress and execution status. |
| Assets | Newest-first output groups, batch counts, observed run durations, image/video viewer and original-file downloads; separate image and video input previews for native and VicNodes loaders. |
| Workflow notes | Read-only native Note and MarkdownNote panels, including formatted Markdown and safe links. |
| Studio Builder | Customize sections, node order, labels and control visibility without changing the graph; recover historical layouts from compatible PNG metadata. |
| Independent Studio | Open the Library or a saved Workflow in a new browser window/tab or through a direct link. |
| Persistent profiles | Store custom layouts, explicit covers and named Workflow presets in the native ComfyUI user directory; compact preset actions and applied-preset status. |
| Workflow diagnostics | Highlight unavailable selections, native missing-model diagnostics and validation/execution failures on node cards, groups and the shared status field. |
| Image import actions | Choose native canvas, Studio tab or metadata-only prompt copying when dropping an image. |
| Appearance & language | Six color schemes, right-aligned Settings theme preview, configurable Assets startup, English and Brazilian Portuguese interface. |
| Execution Flow | Compact, bounded timeline of real native execution events beside the Preview, with success, failure and interruption indicators. |

## Quick start

1. Open a Workflow in ComfyUI and click **Studio** in the action bar. Alternatively, use **VicNodes → Open in Studio** or the canvas context menu (entry-point availability depends on the frontend).
2. Edit prompts, models, samplers and other supported controls. Changes update the original node widgets and invoke their callbacks. Connected controls indicate their upstream source rather than duplicating editable inputs.
3. Set **Batch Count** and click **Run**. Use **Run Front** to queue at the front, or **Interrupt** to stop a running job. Click the **active** counter beside Interrupt to inspect and manage the native execution queue.
4. Inspect results in the **Assets** panel and expand or download images and videos using the built-in viewer.
5. Open **Builder** to personalize the interface, or **Library** to open another Workflow. Click **Back to Workflow** to return to the canvas and save the native Workflow normally.

## Workflow Library & tabs

![VicNodes Studio Library](./images/example2.png)

Browse saved Workflows, open tabs and temporary Workflows; search by name/path or filter by folder. **Open Studio** opens the graphical interface, while **Open Workflow** returns to the native canvas. Native tab activation and close commands preserve unsaved edits when supported. The Library does not rename, delete or overwrite Workflow files. Its header uses the same bounded status chip, colored state indicator and full-message tooltip as Studio. **Open active in Studio** is the rightmost header action, alongside Library maintenance, Refresh, window controls and Back to Workflow.

Drop a single image onto free space in Studio to choose one of three actions:

| Action | Behavior |
| --- | --- |
| Close the Studio and load the Workflow | Leave Studio and pass the image to ComfyUI’s native import handler. |
| Load Workflow in Studio | Request a new native Workflow tab and reopen Studio directly, covering the canvas during the transition. Existing tabs and drafts remain open. |
| Copy Positive / Negative Prompt | Read embedded PNG metadata without loading, changing or executing a Workflow. Inspect the detected prompt pair(s) and copy positive, negative or both. Copy uses the browser Clipboard API first and a local, click-triggered compatibility fallback when the API is unavailable or denied. If both methods are blocked, the selected text remains ready for manual copying (including a combined text field for Copy Both). |

Prompt copying prefers the embedded API execution graph and follows sampler conditioning inputs, including CFG/Basic Guider connections for compatible custom samplers, native CLIP Text Encode, and the original VicNodes Style String Injector positive/negative output slots. Multiple distinct sampler prompt pairs are selectable. PNG tEXt, iTXt and zTXt metadata are supported within bounded read limits; a limited native CLIP Workflow-only fallback is available. This extracts recorded source text, not reconstructed runtime conditioning: dynamically resolved wildcards, style-library injection, custom text transformations and some conditioning routes may be missing or partial. Zero conditioning is not treated as a negative prompt. Images without supported metadata (including non-PNG files for prompt copying) display a clear message; the native import actions still support formats recognized by ComfyUI. No metadata is sent to a separate service.

Dropping onto a supported image loader still loads an input image instead. Multi-image drops retain native media-import behavior. New-tab creation depends on the installed frontend supporting the native `newWorkflow` option.

Refresh updates the library and saved Builder profiles; modified native tabs are not forcibly reloaded.

The header mirrors native open Workflow tabs. The selected tab is blue, running jobs are green, and queued jobs are amber when native job ownership is available. Overflow scrolls horizontally. Middle-click a Workflow tab to close it exactly as with its X button; native save/discard/cancel behavior is preserved. Each Workflow retains its Studio search, collapsed panels, scroll and selected image during the session.

Cards display explicitly chosen covers only. Long names and paths are truncated with full text available on hover. Running a Workflow never creates an automatic cover.

## Node controls & native tools

Studio exposes supported numeric, toggle, dropdown, text and multiline widgets, including native CLIP prompts and Style String Injector. Available widget tooltips are reused. Connected inputs link back to their source panel when available. Bypassed and muted nodes remain visible with a status badge and their regular controls disabled until reactivated. Unsupported widgets are not made editable. **Open Node on Canvas** selects and fits the original node when supported.

Native tool adapters recognize supported buttons and editors in VicNodes modules, including Spatial LoRA, Spatial Prompt, Latent Size Picker, Style String Injector, image loaders, Visual Compare, Experiment Studio, Video Tools and Fast Groups Control. Compatible native editors open centered above a dimmed Studio and retain their original callbacks. Tools that cannot be hosted safely remain accessible through the native canvas. No editor is cloned or embedded through an iframe.

### Native Mask Editor

Use **Open in Mask Editor** under **Native Tools** on Load Image or VicNodes Load Multi Image / Load Multi Image Encoded to edit the currently selected image (the active numbered slot for multi-image loaders). Studio opens ComfyUI's own Mask Editor above the interface. Save applies the native masked PNG to the original node or captured slot; cancel leaves the input unchanged. The input selector, card preview and Assets reflect the new image when you return. No separate mask editor or additional mask files are managed by Studio.

New filenames generated in ComfyUI's `clipspace` directory may not yet appear in the native image widget's available choices. Studio no longer treats an unlisted image filename by itself as a missing choice: it uses the input preview's load result, while retaining native Workflow validation and execution errors. Model and other non-image choice validation is unchanged.

## Universal Button Detection

Studio inspects live widgets independently of their node's developer or registered type. Standard button widgets, explicitly typed or identified custom canvas buttons, and unambiguous DOM buttons with native click behavior appear under **Native Tools**. Existing adapters continue to cover special widget names and compatibility behavior. A custom widget with a command-like label and no stored value may also be recognized; an ordinary value callback alone is not a button. Composite DOM editors with several possible actions are not guessed.

Detection never invokes the button. Only a user click calls its original callback or DOM click handler, retaining the original node and canvas context. Buttons are rechecked before activation, so links, hidden/disabled controls and muted/bypassed nodes are respected. Compatible dialogs use the existing Studio overlay handoff; simple commands that finish without opening a dialog return to Studio automatically after a short observation window. For unrecognized, delayed or canvas-only editors, **Return to Studio**, **Use canvas**, and **Open Node on Canvas** remain available. This is best-effort compatibility, not a guarantee that all third-party widgets or custom dialogs can be embedded.

Drop an image on a supported image-loader panel to update that node directly; the standard Load Image also has a native upload fallback. Dropping a local image or Workflow file on the Studio background uses ComfyUI's native file importer. PNGs containing Workflow metadata can load their embedded Workflow. Plain images follow the native import behavior.

## Execution Controls (Bypass & Mute)

Studio reads execution modes from the same live graph that ComfyUI queues. No nodes or links are removed or recreated when a mode changes.

| Controller | Controls in Studio |
| --- | --- |
| Native ComfyUI | **Group Execution Mode** for canvas groups and **Execution Mode** for supported non-virtual nodes, including each member of a group: Active, Muted, Bypassed. Unsupported execution modes are not replaced. |
| rgthree | Fast Groups Bypasser, Fast Groups Muter, Fast Bypasser and Fast Muter. The original dynamic toggles appear in **Execution Controls** and call their native mode-change handlers, preserving the controller's restrictions. |
| VicNodes Fast Groups Control | Bypasser and Muter, with the original visible group list, aliases, active/disabled/mixed/empty states and locked groups. Calls the existing Fast Groups Control core, including protection of overlapping locked groups. |

Inactive individual node panels start collapsed, show **Bypassed** or **Muted**, and reopen when reactivated. Canvas groups use the separate expansion policy below. Expand an ungrouped inactive card to change its native execution mode. A grouped node has a compact individual selector in its header, accessible even when the node card is collapsed; use the collective selector to enable an entire branch. The original widget values, links and Builder configuration remain intact. For example, keep a SeedVR2 upscale group bypassed by default and enable it only when the additional pass is needed. Save the Workflow normally in ComfyUI to persist graph modes.

### Canvas groups

Studio automatically discovers real groups in the root Workflow using LiteGraph's live group membership. Each nonempty canvas group is shown once as a collapsible panel in **Workflow Groups**, containing its actual member node panels. The **Group Execution Mode** selector is in the group header and remains accessible when collapsed, including when no rgthree/Fast Groups Control node is installed. Its state is **Active**, **Muted**, **Bypassed**, or **Mixed** when the supported members have different modes.

Changing the collective mode applies the selected mode to every supported non-virtual member, including nodes with no editable widgets and members hidden by the Builder. Nodes outside the group are unaffected, except where native controller callbacks themselves propagate a mode change. Overlapping groups share their actual member nodes, so a change to one group may update the state of another. Virtual nodes, unsupported execution modes and nested subgraph internals are not rewritten by this direct control. If a native mode setter rejects a change, Studio attempts to restore the prior modes.

Groups start expanded unless every supported execution member is bypassed. Fully bypassed groups start collapsed; reactivating a bypassed group expands it. Mixed and muted groups start expanded as well. Manual expansion/collapse is remembered during the current browser session, including Workflow switches, and a reload reuses the initial policy. Ungrouped nodes retain the original automatic sections. Both grouped and ungrouped nodes use the same compact **Execution Mode** selector beside the node ID in the card header, accessible even while collapsed. Changing the individual selector changes only that node through its native mode setter. The group selector reflects the aggregate state, including Mixed when member modes differ; choosing a collective mode still applies it to the entire group. The individual control can be renamed, hidden, or moved to Advanced Settings via Builder. Group hierarchy follows native group containment; where groups overlap rather than nest, each node is displayed only once in its most specific group, while every collective mode action still uses the full native membership.

Builder supports renaming, hiding, reordering, and moving top-level group panels between sections, and renaming, hiding or reordering child nodes and nested groups within their actual parent. Canvas membership itself cannot be reassigned in Builder, because that would misrepresent which nodes the collective mode controls. **Expand non-bypassed group by default** is enabled unless explicitly disabled in the saved Builder layout; it allows overriding the initial opening of a non-bypassed group. Fully bypassed groups always start collapsed on a fresh session. Hiding a group hides its entire presentation subtree without changing execution modes. Previously saved node widget settings, labels and order are retained; category placement of grouped nodes is superseded by live canvas membership. Native group IDs are used for layout keys when available; older groups without IDs use their title and occurrence.

**Sort Groups** in the Builder offers alphabetical A–Z / Z–A, natural alphanumeric ascending / descending (e.g. 1, 2, 10 rather than 1, 10, 2), and original Workflow order. It sorts displayed group labels among sibling groups in their existing section or parent group; individual node order and section placement remain unchanged. Sorting is a draft action, so **Save Layout** persists the resulting order and manual reordering remains available afterward. Use the same action again after adding or renaming groups if desired.

Search reveals matching nodes inside collapsed groups (including their ancestors) and restores the previous expansion state when cleared.

The collective selector is a **direct canvas mode edit**, independent of rgthree and Fast Groups Control policies. Use the existing controller's own toggles when its restrictions, locks or exclusivity settings must apply. Those controller widgets remain unchanged.

The **Workflow Groups** section is first when groups are present. **Execution Controls** continues to contain the dedicated rgthree and VicNodes controller nodes when ungrouped. Workflows without canvas groups keep the original sections and behavior. Saved sections and custom ungrouped node placement are preserved. The Builder can rename, reorder, hide or move execution controls to Advanced Settings just like other fields; layout edits never apply a graph mode. Individual native mode controls are independent of controller restrictions (as on the canvas); use the group controller itself to respect its locks and exclusivity policies. Dynamic rgthree group controls use native IDs when available, otherwise their labels and occurrence; renamed or recreated groups may require layout adjustment.

Fast Groups Control requires its existing VicNodes module (v1.0.1 core API). rgthree requires the corresponding installed nodes. Studio does not bundle, replace or require either optional extension when it is absent. Controller settings and unsupported controls can still be edited on the native canvas. The controller's own state refresh cadence applies; an older controller/frontend may require returning to the canvas for unsupported operations.

## Studio settings & Workflow diagnostics

Go to **Settings → VicNodes → Studio → Show Studio Button** to hide or show the native action-bar button. Enabled by default; the VicNodes menu and canvas context-menu entries remain available. On supported frontends, changes apply immediately using Studio's own action-bar CSS class.

### Appearance, language and startup preferences

Open **ComfyUI → Settings → VicNodes → Studio**. You can also click the **VicNodes V logo** at the top-left of Studio or Library to open the original ComfyUI Settings dialog directly above the current interface. Select **VicNodes → Studio** in Settings when necessary. The underlying Studio stays open, with its current Workflow, controls, search, presets, Assets and execution state preserved. Closing Settings returns to the same view; changes to theme, language and Execution Flow apply without a Workflow reload. This shortcut uses the native `Comfy.ShowSettingsDialog` command; if it is unavailable or rejected, Studio remains open and reports the problem.

Studio uses native extension settings; these preferences are independent of each Workflow's Builder layout, covers and presets.

| Setting | Default | Behavior |
| --- | --- | --- |
| Show Studio Button | On | Show the native action-bar entry. |
| Dynamic Preview | On | Show native live sampling previews without changing ComfyUI's preview method. |
| Open Assets by Default | On | Initialize the Assets panel whenever a Studio view opens. Closing or opening it manually affects that view only; the next opening follows this native setting. The previous browser-only Assets preference is no longer used. |
| Studio Theme | Default | Apply the selected theme to Studio, Library, Builder, Studio-owned dialogs and handoff controls. |
| Language | English | Select English or Brazilian Portuguese for Studio and Library; the change applies immediately and is stored by native Settings. |
| Execution Flow | On | Show or hide the execution timeline beside Preview. |

**Themes:** Default (the original Studio teal), Graphite (cool blue), Midnight (violet), Forest (green), Amber (warm gold) and Rose (rose). The theme selector includes color cues for all presets. On compatible native Settings layouts, a miniature preview of the currently selected palette updates in a separate, right-aligned line directly beneath the original theme selector; if a frontend changes its Settings markup, the native selector remains usable even if the optional miniature cannot be mounted. Themes only affect Studio-owned surfaces; they never recolor the ComfyUI canvas or change graph values.

**Language:** English is the default. Select English or Brazilian Portuguese exclusively through the native **Language** setting. The change applies to both Studio and Library without reloading the Workflow, restoring presets, or rebuilding the graph. The preference persists through the normal ComfyUI Settings system. Studio-owned labels, controls, dialogs, confirmations, tooltips, accessibility labels, diagnostic/status messages and common node field labels use the localization catalog. Original node and group names, preset names, model filenames, prompts, notes, values, arbitrary third-party widget text, native ComfyUI dialogs and original server error details are preserved rather than translated or rewritten. Native Settings and extension menu presentation follow the frontend's own localization support.

### Workflow diagnostics

Studio highlights active nodes with unavailable widget choices and confirmed missing-model diagnostics from ComfyUI's root-graph store. Native validation and execution errors appear on affected node cards, with red borders, field highlights, group indicators and details. Errors for hidden or unrepresented nodes are summarized without changing Builder visibility. The shared header status preserves unresolved errors when other actions (including Go to Source) are performed. Correcting an invalid selection removes that diagnostic; the previous execution failure remains until a new execution attempt or native diagnostics update. Exact native diagnostic availability depends on the frontend and event metadata.

## Workflow presets

The fixed **Presets** controls appear immediately below the Workflow summary, outside the customizable Builder layout. Save the Workflow JSON before creating a preset. The wide dropdown is paired with three compact, centered SVG icon buttons with mouse-hover tooltips and accessible action names.

| Control | Action |
| --- | --- |
| Select preset… | Default selection on opening Studio and after loading a preset. Load is disabled while this placeholder is selected. |
| Save (floppy disk) | Create a new named preset. Duplicate names are rejected. In the same dialog, select an existing preset under **Overwrite Existing Preset** and explicitly confirm **Overwrite Preset** to replace its values without changing its name or position in the list. |
| Load (down arrow) | Apply the selected preset to the live Workflow and return the selector to its neutral placeholder. |
| Restore (history arrow) | After confirmation, read the latest saved Workflow JSON from native user storage and restore compatible node values and execution modes without reloading or rewriting the Workflow. Available for saved Workflows only. |

The Workflow summary ends with the current preset state:

- **Preset: Base** — no named preset has been applied to the current Workflow session, or Restore has been used. Base denotes the absence of an applied preset, not a guarantee that unsaved manual values equal the saved file.
- **Preset: [name]** — that preset has been loaded and the current supported values and modes match its stored snapshot.
- **Preset: [name] (modified)** — the live values or execution modes differ from the loaded preset (including manual changes, automatically advanced seeds or partially applied values). Returning to the stored values removes the modified marker.

The indicator is independent of the selector: choosing or saving a preset does not load it. The selected preset returns to the neutral placeholder after Load. The applied preset is tracked for the native open Workflow in the current browser session; fresh Workflow sessions start at Base. Builder reordering does not affect the comparison. Removing the applied preset from the Builder cache resets the indicator.

The shared header status reports each operation and any skipped or failed settings. Restore prefers native named serialized widget values; older positional values are used only where the serialized widget count matches the live node. Missing nodes, unsupported widgets, linked inputs, incompatible choices and ambiguous legacy values are skipped. Restore does not modify any preset or Builder profile.

Presets capture compatible scalar widgets (prompts, model choices, sampler settings, image filename references, etc.) and supported individual node execution modes, including widgets hidden by Builder, keyed by original node ID and type. They do not save or modify node order, Builder sections, field order, node positions, graph topology, linked widgets, custom editor state, generated images, input image bytes or virtual controller state. Active, Muted and Bypassed modes are restored with the values; Builder remains the sole controller of presentation order. Native callbacks and graph notifications are preserved. Missing/stale widgets, unavailable choices and invalid values are skipped; callback failures are reported. Loading changes the live Workflow, like manually editing its nodes; native Auto Queue settings still apply. Studio does not queue a run by itself. Save, load and restore are unavailable during active execution or queue submission.

Up to 50 named presets are stored in the same per-Workflow Builder JSON record. Saving layouts/covers does not overwrite presets. **Library → Manage Builder Cache** shows the preset count and the actual profile file size in MB (decimal megabytes), with an exact byte count on hover; removing a profile removes its presets with the layout and cover. Presets are specific to the saved path and are not automatically applied or inherited by imported Workflow copies. These user records may contain personal prompts and settings, so keep them private when sharing the plugin archive.

## Generation, Live Preview & Assets

The **Refresh Models** circular-arrow button in the run footer runs the native ComfyUI **Refresh Node Definitions** command (the default R shortcut) to refresh model lists and node definitions without leaving Studio or queueing a run. On older frontends it falls back to the native `refreshComboInNodes` method; the button is disabled if neither is available. The button shows a tooltip and a loading state. Only use the keyboard shortcut outside prompt and other editable fields.

Native ComfyUI notifications, including the refresh success message, are displayed above Studio on supported frontends. Studio temporarily hosts the original toast viewport inside its modal, preserving the existing message, actions, timeout and close control; the viewport returns to its native location when leaving Studio. Older frontends without a recognized toast viewport retain Studio's status feedback.

Two centered icon buttons sit between Refresh Models and Interrupt:

| Command | Effect |
| --- | --- |
| Unload Models | Run the native model-unload command; keep the node execution cache. |
| Free Model and Node Cache | Run the native model-unload and execution-cache release command. |

Both commands respect ComfyUI's manual-unload setting and native feedback. They are unavailable in Studio during active generation, queue submission or another refresh/memory request, and disabled when the installed frontend does not expose their commands. They operate on the shared ComfyUI runtime, not the selected Workflow alone; they do not delete model files or generated images. A request does not itself guarantee that memory was released.

**Batch Count** is the number of queued Workflow executions, not the latent `batch_size`. Run Front (or Shift-click Run) queues at the front. Interrupt uses native interruption and does not delete queued jobs. Disabled, Instant and On Change use the native queue settings store if available; otherwise manual generation remains available. Auto Queue and interruption follow native shared-server behavior.

To disable intermediate frames, go to **Edit → Settings → VicNodes → Studio → Dynamic Preview**. Enabled by default. Turning it off keeps the progress bar and final results active; it does not change native preview generation or GPU settings.

Assets opens according to **Open Assets by Default** in native VicNodes Settings (enabled by default). Opening or closing it manually applies to the current Studio view, not the default for future openings. Output images and videos are grouped by observed job and output node when available, with separate image and video counts and elapsed run duration (excluding queue wait). Old or unattributed outputs appear as **Observed outputs**, without invented timing. Input images and videos are separate and do not count as generated results. The gallery retains up to 200 observed media items per live graph/path during the session, not a complete disk history.

### Execution Queue

The **active** counter beside Interrupt reports running plus pending native jobs across the shared ComfyUI server, not Run clicks or latent batch size. Click it to open a compact, scrollable queue panel with Running and Queued sections, native priority order (including Run Front), individual job IDs, Workflow names when identifiable, and current-node progress when delivered by native execution events. Unidentified jobs are labeled **Unknown Workflow** rather than attributed to the currently selected tab. Click outside the panel or press Escape to dismiss it without leaving Studio.

- **X — Running / Queued:** request cancellation of that exact native job ID. On backends supporting the native job-cancellation route, this remains targeted even if the job moves from pending to running. Older backends can delete a pending ID; if targeted running cancellation is unsupported, the panel directs the user to the existing **Interrupt** action (which intentionally interrupts the current native execution). Studio never substitutes a global interruption for an individual queue cancellation.
- **Clear Pending:** review and confirm removal of the currently listed pending IDs. Jobs that have started meanwhile and newly added jobs remain untouched; this action never interrupts a running generation or deletes saved outputs.
- **Refresh:** recover queue details after a connection or API error. Native status events update the counter, with coalesced queue snapshots and periodic recovery while Studio is open. Cancellation is requested, not assumed complete: rows remain until the authoritative native queue updates. Closing or switching the Studio does not stop queued jobs.

The queue is shared with the native canvas and other browser windows. Run/Run Front and Auto Queue are still native; Studio does not introduce an independent scheduler. Progress is the current node's measured progress, not an estimate of whole-Workflow completion. All interface labels and feedback follow the selected Studio language and theme.

The thin green header line reflects reported node progress, not an estimated percentage of the entire Workflow. The status field reports the current stage. Live previews depend on the native ComfyUI Live Preview Method and the events actually delivered to this frontend session.

### Video Outputs

Studio recognizes completed video outputs from the native **Save Video** node (including WAN and other video Workflows), **VicNodes Video Combine and Video Stitch**, and compatible custom output nodes such as **VideoHelperSuite / Video Combine**. It supports native `images`/animation payloads, `videos` and `gifs` lists, and the VicNodes `vic_video` result schema. Results are collected from native execution events, available node output metadata and compatible native preview widgets; if a known video output is missing, Studio can recover it from the history of that specific execution without scanning the entire history. Duplicate references to the same file are merged. Animated GIF/WebP remain image previews. Studio uses the existing ComfyUI or VicNodes Video Tools preview and download endpoints; no Studio-side conversion, re-encoding or additional execution is required.

Videos appear in **Assets** as selectable, marked video thumbnails and open in **Preview** or **Expand** using the browser's native video player. Play/pause, the timeline and seeking, elapsed/total time, volume/mute (when audio exists), fullscreen and other supported browser controls are available. Videos begin paused; refreshing node controls or receiving execution progress does not reload an unchanged video. Gallery thumbnails load only while visible on supported browsers and never autoplay. Switching between outputs releases unused players. **Save Video** and **Save All** download the original files, and **Clear All** removes the Studio references without deleting or changing saved videos.

MP4, WebM and other reported video containers are recognized; playback depends on the browser's supported codecs and the native server's file availability. If playback fails, the original file remains downloadable. Timeline editing, video-to-image conversion and video-derived Workflow covers are not introduced by this feature. The intermediate sampling preview remains unchanged.

### Execution Flow

The compact execution timeline uses the unused horizontal space beside **WORKFLOW RESULTS / Preview**. It listens to the same native execution start, executing, progress, success, error and interruption events already used by Studio's execution status. It does not traverse links, calculate dependency order, execute nodes or insert nodes into the Workflow.

- A new native job replaces the previous job's timeline. Each newly reported node appears as a small labeled card connected by an arrow to the next report.
- The current node is highlighted with the theme accent; the last node becomes green on success, red on execution failure, or amber when interrupted. When native error metadata identifies a different failing node, that node is shown as the failure endpoint.
- The strip scrolls horizontally to the latest node, preserving the Preview area. Only the latest 160 node visits are retained per tracked job, with an ellipsis indicating omitted earlier visits. Repeated progress events for the same node do not create duplicate cards or rebuild the timeline.
- This is a chronological view of reported execution, not graph topology. Cached or bypassed nodes do not appear as executed unless the native frontend reports them. Some custom/subgraph nodes may only report a parent or an ID. A fully cached execution may report no executed nodes.
- The strip is a standard Studio feature, enabled by default, and can be hidden in Settings → VicNodes → Studio → Execution Flow. Disabling the strip does not change native queue or preview behavior. Execution traces are transient and are not written to Builder profiles or Workflow files.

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
- Use **Load Saved Layout** to copy the presentation from a saved profile or compatible PNG metadata with matching node IDs and types. The source profile stays unchanged.

Hidden nodes and fields still execute with their original values. The Builder does not change node IDs, connections, execution settings or the Workflow JSON.

### Recovering layouts from image metadata

Images generated through Studio can embed a snapshot of the active Builder layout directly into their PNG metadata.

This allows users to recover historical layouts even after the original Builder Cache has been removed or modified.

- **From Image Metadata:** recover the layout from an imported image.
- **Choose PNG with Studio Layout:** recover a layout without loading the embedded Workflow.

Recovered layouts remain in draft mode until **Save Layout** is selected. Node values, presets, execution modes, and Workflow connections remain unchanged.

This feature requires PNG images generated with Studio v1.3.0 or later, with metadata saving enabled.

### Workflow covers

In **Builder → Workflow Cover**, upload an image or choose **Use Current Output** (image outputs only). Studio saves a resized JPEG thumbnail (up to 640 pixels). **Remove Cover** returns the card to its placeholder. Cover changes save independently of the layout draft. No original output file is deleted or modified.

### Profile storage & recovery

Saved layouts and covers are stored per native user, typically in:

```text
ComfyUI/user/default/studio_builder/
```

Each `.studio.json` profile records the Workflow path, available UUIDs, node inventory, layout, cover, presets and update time. **Library → Manage Builder Cache** lists profile sizes and removes profiles without deleting original Workflows or output files. Back up this directory to preserve customizations.

The saved path takes priority. Studio also attempts UUID-based recovery for imported Workflows, including reading original PNG metadata before native loading. Automatic recovery requires an identifiable, unambiguous match; if it fails, use **Load Saved Layout** for a compatible node inventory. The manual option is also useful when reusing a layout on another Workflow. Save temporary/imported Workflows as JSON before persisting their own layouts or covers. Renamed/moved files are not guaranteed to retain the same profile. Concurrent profile edits from different browser sessions are not merged.

The Manage Builder Cache dialog displays each profile's last saved date and time in the user's local time zone and selected Studio language. The timestamp reflects the latest saved layout, cover, or preset modification.

### Recover a historical layout from an image

When queueing from Studio, a versioned presentation-only snapshot of the applied Builder layout is attached to the native ComfyUI prompt request as `extra_pnginfo.vicnodes_studio_layout`. Compatible PNG savers that preserve ComfyUI's extra metadata (including native Save Image and Persistent Save Image when metadata is enabled) write this snapshot alongside the normal Workflow and prompt. It contains presentation settings only: section and node order, custom labels, field order, visibility, advanced controls and default expansion. It does not include preset values, covers, input images or the cache file itself. Studio does not modify the live graph, change the native execution request's prompt, or rewrite existing images.

1. Save a layout in Builder, then generate a new PNG from Studio.
2. Optionally remove the original Builder profile via **Manage Builder Cache**.
3. Import the PNG into ComfyUI or Studio, then open **Builder → Load Saved Layout → From Image Metadata**. Alternatively, choose **Choose PNG with Studio Layout** to read a compatible PNG without importing its Workflow.
4. Review the recovered draft and choose **Save Layout** to apply it. Cancel leaves the active layout untouched. For a temporary Workflow, the layout is session-only; save the Workflow JSON and save its layout to persist a new profile.

Both the PNG's embedded Workflow and the current graph must have matching node IDs and types. Layout metadata is never automatically applied, even when the original cache no longer exists. Existing cache inheritance continues independently. Older images, PNGs with stripped/disabled metadata, and savers that omit extra metadata cannot provide this recovery. The metadata snapshot is bounded to 1 MiB; unusually large or unsupported layouts are omitted rather than blocking generation.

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
| R | Refresh model lists and node definitions (outside editable fields) |
| Middle mouse button (Workflow tab) | Close the native Workflow tab, with the same save/discard/cancel handling as its X button |

Arrow navigation does not intercept editable fields. Native editors and the canvas keep their own keyboard handling. Prompt weight syntax is not a guarantee of model-specific interpretation.

## Compatibility & notes

- Studio operates on the live root graph. Nested subgraph controls and arbitrary custom widgets are not guaranteed to be exposed; use the native canvas for unsupported controls.
- Native workspace commands, Auto Queue and custom-editor integration depend on the installed ComfyUI frontend. Missing APIs or incompatible editors may require fallback to the canvas. Native execution is retained.
- Job attribution and preview delivery depend on native event metadata. Older frontends and jobs submitted in other sessions may not expose complete status or timing. Temporary output files may expire.

## Sources

- [ComfyUI server — Native queue, job cancellation and interruption routes](https://github.com/Comfy-Org/ComfyUI/blob/master/server.py) — source of queue snapshots, per-ID job cancellation and pending-only deletion.
- [ComfyUI — Job cancellation semantics](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_execution/jobs.py) — ID-targeted pending/running cancellation and race handling.
- [ComfyUI — Server routes](https://docs.comfy.org/development/comfyui-server/comms_routes) — native queue/status endpoints and the WebSocket events used for synchronization.
- [ComfyUI frontend — Native Mask Editor extension](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/extensions/core/maskeditor.ts) — native command and targeted editor compatibility entry point.
- [VicNodes — Load Multi Image](https://github.com/VictorDmAlves/comfyui-vicnodes) — original slot-specific Mask Editor context action and native save integration for both loader variants.
- [MDN — Clipboard.writeText()](https://developer.mozilla.org/en-US/docs/Web/API/Clipboard/writeText) and [Document.execCommand()](https://developer.mozilla.org/en-US/docs/Web/API/Document/execCommand) — secure-context requirements and legacy clipboard fallback, with manual selection when copying is blocked.
- [VicNodes — Unified Model Loader](https://github.com/VictorDmAlves/comfyui-vicnodes) — original v1.1.2 LoRA pair adapter and serialized MODEL/CLIP backing widgets consulted.
- [ComfyUI — Native Load Video and Save Video implementation](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_extras/nodes_video.py) and [PreviewVideo UI output schema](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_api/latest/_ui.py) — native video result metadata.
- [ComfyUI frontend — Assets video player and lightbox source discussion](https://github.com/Comfy-Org/ComfyUI_frontend/issues/13564) — browser-native video controls and correct source reload when navigating between clips.
- [ComfyUI — Native file serving](https://github.com/Comfy-Org/ComfyUI/blob/master/server.py) — existing file endpoint.
- [VicNodes — Video Tools](https://github.com/VictorDmAlves/comfyui-vicnodes) — original v1.0.1 module source consulted for `vic_video`, `vic_video_input`, native widget callbacks, and the existing video preview, download and upload routes.
- [VideoHelperSuite — Video Combine result schema](https://github.com/Kosinkadink/ComfyUI-VideoHelperSuite/blob/main/videohelpersuite/nodes.py) — compatible custom `gifs` output records.
- [ComfyUI — Extension Settings API](https://docs.comfy.org/custom-nodes/js/javascript_settings) — native boolean/combo preferences, option text/value pairs, onChange lifecycle, categories and tooltips used for v1.3.0. The optional Settings miniature is implemented as a scoped, best-effort DOM enhancement rather than a private custom Settings component.
- [ComfyUI frontend — Native commands](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/composables/useCoreCommands.ts) — original `Comfy.ShowSettingsDialog` command and native dialog launcher consulted and exercised in the regression harness.
- [ComfyUI frontend — Native API event dispatch](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/scripts/api.ts) — native execution event integration reused by Studio's chronological Execution Flow.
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
- [Martin Rizzo — ZImagePowerNodes style gallery button widget and callback](https://github.com/martin-rizzo/ComfyUI-ZImagePowerNodes/blob/master/js/widgets/style_gallery_button.js) (original source consulted and used in simulated regression test).
- [Martin Rizzo — ZImagePowerNodes Style & Prompt Encoder schema](https://github.com/martin-rizzo/ComfyUI-ZImagePowerNodes/blob/master/nodes/style_prompt_encoder_2.py).
- [Martin Rizzo — ZImagePowerNodes gallery dialog](https://github.com/martin-rizzo/ComfyUI-ZImagePowerNodes/blob/master/js/widgets/gallery_dialog.js).
- [VicNodes — Load Multi Image frontend](https://github.com/VictorDmAlves/comfyui-vicnodes/blob/main/web/load_multi_image/load_multi_image.js) and [Load Multi Image Encoded frontend](https://github.com/VictorDmAlves/comfyui-vicnodes/blob/main/web/load_multi_image/load_multi_image_vae.js) (original v1.2.1 module archive consulted for the numbered filename widgets, active slot count, paired canvas action handlers and output synchronization).
- [VicNodes — Persistent Save Image native gallery frontend](https://github.com/VictorDmAlves/comfyui-vicnodes/blob/main/web/persistent_save_image/persistent_save_image.js) (original compound DOM buttons, asynchronous reset and preview publication consulted and exercised with simulated network/graph dependencies).
- [ComfyUI frontend — Refresh Node Definitions command and model/asset store refresh](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/composables/useCoreCommands.ts) and [native refreshComboInNodes / reloadNodeDefs methods](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/scripts/app.ts) (original command and fallback consulted).
- [ComfyUI frontend — Native AppToaster](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/components/ui/toast/AppToaster.vue), [toast store](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/components/ui/toast/toastStore.ts) and [design-system ToastViewport](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/packages/design-system/src/components/toast/ToastViewport.vue) (original viewport, notifications, and dismissal lifecycle consulted).
- [ComfyUI frontend — Native memory commands](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/composables/useCoreCommands.ts) (manual-unload permission and the original Unload Models / Unload Models and Execution Cache command functions consulted and exercised in the regression harness).
- [ComfyUI frontend — ActionBarButton interface](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/types/comfy.ts) — native action-bar CSS class and extension interface.
- [ComfyUI frontend — missing model store](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/platform/workflowErrors/missingModel/missingModelStore.ts) and [execution error store](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/stores/executionErrorStore.ts) — root-graph diagnostics and native validation/runtime failures.
- [VicNodes — Style String Injector](https://github.com/VictorDmAlves/comfyui-vicnodes/blob/main/modules/style_string_injector/style_injector.py) — original input fields and conditioning output order consulted for prompt extraction.
- [ComfyUI frontend — LiteGraph node serialization and restoration](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/lib/litegraph/src/LGraphNode.ts) — native named/positional serialized widget values, serializable widget filtering and saved mode handling consulted for Restore.
- [ComfyUI frontend — Native API queue requests](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/scripts/api.ts) and [ComfyUI core — image saving](https://github.com/Comfy-Org/ComfyUI/blob/master/nodes.py) — native `extra_data.extra_pnginfo` metadata path and output metadata handling.

## License

See the [VicNodes LICENSE](../../LICENSE).
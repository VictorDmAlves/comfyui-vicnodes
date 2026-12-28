# Changelog

## 1.1.0

- Centers the comparison dialog horizontally and vertically, overriding host dialog positioning and margin resets without changing its existing dimensions.

- Adds a three-column before/after/result comparison for both existing Edit commands, replacing the upfront confirmation.
- Shows original/new node IDs, actual serialized values and properties, field-level differences, Changed/Unchanged/Skipped states, search, filters and expandable values.
- Adds selective retry of individually attributable recreation failures, preserving affected nodes’ original IDs and serialized state while maintaining mixed-ID links and group membership.
- Uses one provisional history transaction; Apply confirms the validated candidate, Cancel/Esc restores the original snapshot, and Download original exports recovery JSON.
- Retains strict global validation, automatic rollback/recovery and all prior compatibility fixes.
- Adds regression tests for comparison, partial recreation, cancellation, late state changes, skipped-state verification and review controls.

## 1.0.1

- Fixes false validation and rollback failures for native ComfyUI MatchType/Autogrow dynamic ports by allowing frontend animation-frame resolution to finish.
- Uses the native MatchType connection callback as a bounded fallback with existing input links and unchanged port endpoints. Adds regression tests for cascaded switches, generic V3 MatchType nodes and genuine rollback failures, retaining strict topology validation.

- Restores Unified Sampler Selector via its stable serialized sampler selection and complete parameter bank, preventing its dynamic controls from overwriting edited values during recreation.
- Keeps fresh sampler defaults in reset mode and verifies all sampler-family settings after reconstruction and rollback using the real selector UI in regression tests.

- Preserves Node Follow Path settings with values, including active/paused state, axis mode, origin, distances, directions and path preview. Without values, removes the entire assigned path, preserving only the node's serialized canvas origin and geometry.
- Adds regression coverage using the installed Follow Path serialization/position helpers and verifies retained or reset paths during recreation and safe rollback in both modes. Runtime camera state is intentionally fresh for new node IDs.

- Waits for Image and Text Tools Any Switch's deferred socket refresh during recreation and rollback, then restores geometry and verifies the complete port/link layout.
- Adds a regression using the installed Any Switch implementation, including chained switches, dynamic input count, type inference, and successful rollback after an intentional validation failure.
- Improves port mismatch diagnostics and includes the initial error alongside rollback errors.

- Fixes a false widget-restoration failure on rgthree Fast Groups Bypasser and Muter: their derived toggle/navigation rows (including frontend-suffixed names such as `RGTHREE_TOGGLE_AND_NAV#1`, `#2`, etc.) are rebuilt by rgthree from preserved member-node modes. Recognizes both registered type names and compatible aliases.
- Preserves supported rgthree group-controller properties with values and resets them without values; adds delayed-row regression coverage for both commands.

- Preserves native seed/noise seed and generation control values across node recreation with values; the reset command retains current node defaults.
- Distinguishes Workflow-persisted controls from prompt-only inputs, restores seed values after generation controls, and checks both live and serialized seed values.
- Adds automated regression tests for the four native generation modes, multiple widget serialization formats, reset behavior, and rollback.
- Adds explicit Fast Groups Control Bypasser/Muter value preservation and default reset, including deferred panel layout stabilization.
- Adds regression coverage with Fast Groups Control v1.0.2 while retaining the same release version.

- Fixes recreation of Smart Reroute nodes in both modes by preserving their structural layout settings.
- Reapplies original node geometry after configure/widget callbacks and validates after queued layout recalculations.
- Adds expected/actual geometry diagnostics and regression tests with Smart Reroute v1.0.2.
- Retains strict topology verification and automatic rollback.

## 1.0.0

- Initial frontend-only VicNodes module.
- Registered two bulk node recreation commands in ComfyUI's Edit menu.
- Rebuilds with fresh IDs, preserving standard graph layout, geometry, modes, links and group definitions.
- Supports editable value preservation or current-default reset.
- Adds confirmation, queue protection, transaction-based Undo, preflight and post-apply validation, rollback and recovery download.
- Adds automated tests for core reconstruction and the extension entrypoint.
- Subgraphs are not supported in this release.

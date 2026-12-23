<div align="center">

# Experiment Studio

**Test multiple settings in one Workflow. Compare results without rebuilding your pipeline.**

![Experiment Studio Workflow](./images/main.png)

</div>

Experiment Studio is a **VicNodes** module for running controlled parameter comparisons in an existing ComfyUI Workflow. It reuses your connected generation pipeline, changes selected widget values between runs, and organizes the images for side-by-side review.

## Latest release

### 1.3.0
- Added Multi-Level Nested Axes, allowing dependent parameters to follow other Nested axes across multiple levels.
- Improved branch resolution with explicit ancestor-path tracking, preventing unintended combinations.
- Preserved Workflow defaults through Keep original without activating deeper dependencies.
- Added ancestry indicators and confirmation when removing axes with dependent branches.
- Maintained compatibility with existing experiments, seed modes, and XY Plot exports.

### 1.2.3
- Added dependencies on earlier Nested axes for hierarchies beyond a single level, within the existing 12-axis limit.
- Scoped child conditions to explicit ancestor paths; Keep original does not activate deeper axes.
- Prevented circular/invalid dependencies and repeated parameters along an ancestor path.
- Added subtle ancestry breadcrumbs and confirmed removal of axes with dependent subtrees.

### 1.2.2
- Improved the XY Plot export with a cleaner, more compact layout and minimal spacing between images.
- Reorganized Positive/Negative Prompts and Shared Settings into a side-by-side header.
- Replaced individual image titles with run identifiers (R001, R002, etc.), keeping detailed parameters in the legend below.
- Removed JSON and CSV export options, retaining only PNG and XY Plot exports.
- Optimized shared seed information to reduce redundant text and improve readability.

## Features

| Feature | What it does |
| --- | --- |
| **Parameter sweeps** | Vary UNET/checkpoint selections, LoRAs, CFG, steps, denoise, samplers, schedulers, and other exposed widget inputs. |
| **Flexible axes** | Configure up to **12 axes**, with a maximum of **96 planned runs**. Combine values using **Cross all combinations** or **Pair by position**. |
| **Multi-Level Nested Axes** | Chain dependent axes through multiple levels. Apply settings only to explicit parent choices, including model-specific LoRAs, presets, and parameter sweeps. |
| **Seed controls** | Keep a fixed seed, supply seeds through an axis, or use **Random per run** with multiple samples per configuration. |
| **Preset inspection** | Inspect synchronous widget changes triggered by supported preset/profile selectors before running an experiment. |
| **Execution monitor** | Follow run progress, sampler steps, elapsed time, estimated remaining time, and live previews when ComfyUI provides them. |
| **Results viewer** | Browse generated images across runs and batches, including navigation back to **Return to Live**. |
| **PNG exports** | Save either a labeled comparison grid or a compact **XY Plot** organized around the selected axes. |

## Quick Start

1. Add **Experiment Studio** from `VicNodes > Experiment Studio` to your existing Workflow.
2. Connect the decoded **IMAGE** output of your generation pipeline to the node.
3. Click **Open Experiment Studio** and select the node input you want to test.
4. Define the values or an increment/decrement range. Add independent or Multi-Level Nested Axes as needed.
5. Choose the seed and combination modes, check the planned runs, then click **Start experiment**.
6. Browse the images in **Results** and export the comparison you want.

For example, testing `cfg` with **Start = 4**, **Step = 0.2**, and **Count = 4** produces four configurations: `4.0`, `4.2`, `4.4`, and `4.6`.

## Example: Difference in LoRA strength with the same seed

<div align="center">

![LoRA strength with the same seed](./images/example.gif)

</div>

## Working with Axes

| Option | Behavior |
| --- | --- |
| **Cross all combinations** | Tests every combination of values across independent axes. |
| **Pair by position** | Pairs axis values by their positions rather than creating every possible cross-combination. |
| **Nested under another axis** | Links an axis to an earlier Independent or Nested axis. Descendants follow the full explicit ancestor path; **Keep original** leaves deeper branches inactive. |
| **Fixed / Seed axis** | Reuses the specified seed unless a Seed axis overrides it. |
| **Random per run** | Draws different seeds for individual runs, with an optional number of samples per configuration. |

**Example:** Compare two UNETs with the same seed while linking a Turbo LoRA to only the UNET that requires it. Then add sampler and scheduler axes to compare their combinations without applying that LoRA to both models.

## Multi-Level Nested Axes

Nested axes can now depend on other Nested axes, allowing chains such as **Axis 1 → Axis 2 → Axis 3 → Axis 4**, within the existing 12-axis limit. The Relationship selector offers eligible earlier axes, and the editor displays the ancestry for each branch.

**Keep original** preserves the Workflow value and **does not trigger descendants**, even if that original value matches a configured condition. **Set value(s)** explicitly activates that branch, including when the selected value matches the original. Removing an axis with descendants requires confirmation, and invalid parent links are repaired when loading saved configurations.

**Ideogram 4.6 example:** With `mu=1.25`, `std=2.25`, and `alpha=0.25` as Workflow defaults, set an independent `mu` axis (`1.25, 0.75, 1.00, 1.50, 1.75`), nest `std` under `mu=1.25` (`1.75, 2.00, 2.25, 2.50, 2.75`), then nest `alpha` under the explicit `mu=1.25 → std=2.25` branch (`0.25, 0.00, 0.50`). The planner produces **11 unique runs**, rather than the 19 generated by the previous single-level nesting constraint.

The feature preserves existing single-level Nested settings, independent sweeps, both combination modes, seed controls, and the 96-run limit.

## Results and Export

| Export | Best for | Layout |
| --- | --- | --- |
| **Export selected PNG** | Detailed records and labeled comparisons | A PNG grid with captions for the selected results. |
| **Export XY Plot** | Fast visual comparison | A compact X/Y matrix with closely spaced images, run identifiers (`R001`, `R002`, etc.), shared settings, available prompts, and a run legend. |

The XY Plot exporter uses the selected X and Y parameters to place results in the matrix. When only one axis is selected, it creates a single-row comparison. Unexecuted combinations can appear as **Not tested**; multiple completed runs matching one X/Y cell remain grouped there.

**XY Plot example:** Set `sampler_name` as X and `scheduler` as Y. Two samplers crossed with three schedulers produce six planned configurations, provided no additional axes expand the experiment.

## Advanced Settings

Advanced settings are collapsed by default and include:

| Setting | Default | Purpose |
| --- | --- | --- |
| **Auto-sync preset/profile dependent widgets** | Enabled | Attempts to capture dependent widget values changed by compatible frontend callbacks. |
| **Enable live previews** | Enabled | Displays intermediate previews when the active sampler and ComfyUI send them. |
| **Preview update frequency** | Normal | Controls how often the Studio refreshes a received preview. **Reduced** updates the display less frequently. |
| **Model cache management** | Auto | Leaves cache handling to ComfyUI. **Unload on model change** requests a model unload between runs when an identifiable UNET/checkpoint changes. |

## Technical Notes

- Experiment Studio changes directly editable, unlinked inputs in the queued Workflow. A single connected generation pipeline must be used for each experiment; it does not automatically assemble separate model architectures.
- **Connected seed inputs** are not overridden by the Studio's seed controls.
- Preset auto-sync depends on compatible **synchronous frontend callbacks**. Backend-only or asynchronous behaviors may not be detected. Use **Inspect preset effects** before large tests.
- Live previews depend on frames emitted by ComfyUI. **Normal** and **Reduced** affect the display refresh rate, not the sampler's preview generation.
- **Pause** and **Stop** take effect after the current run. An interrupted experiment is not automatically resumed after restarting the browser.
- Model unload requests use ComfyUI's global unload behavior; they are not limited to the previous UNET. **Auto** is recommended unless extra memory management is needed.
- **Clear Results** clears the editor results and the node's displayed preview; it does not delete images already saved on disk.
- **XY Plot export limits:** Very large matrices may exceed browser Canvas limits. The exporter stops with an error instead of attempting an excessively large image. Select fewer combinations or distribute results across both axes when needed.
- **Prompt information:** Prompt extraction is best-effort and depends on accessible conditioning inputs. Long prompts may be shortened in the exported PNG to preserve a compact layout.
- **PNG metadata:** Saved images follow ComfyUI's metadata settings. When metadata is enabled, generated PNGs may contain the prompt and Workflow information.

## Sources

- [Custom Node Types and Architecture](https://docs.comfy.org/custom-nodes/overview) — Custom-node structure and ComfyUI's client/server architecture.
- [JavaScript Extensions](https://docs.comfy.org/custom-nodes/js/javascript_overview) — Frontend extensions and custom interfaces.
- [JavaScript Hooks](https://docs.comfy.org/custom-nodes/js/javascript_hooks) — Node lifecycle hooks and widget interactions.
- [Server Routes (HTTP and WebSocket API)](https://docs.comfy.org/development/comfyui-server/comms_routes) — Prompt submission, execution queues, history, and server communication.
- [ComfyUI — Server Implementation](https://github.com/Comfy-Org/ComfyUI/blob/master/server.py) — API routes, execution events, and model unloading.
- [ComfyUI — Progress System](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_execution/progress.py) — Progress updates and intermediate previews.
- [ComfyUI Frontend — Extension Development](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/docs/extensions/development.md) — Frontend extension conventions and integration guidance.
- [XY Plot Pixaroma](https://workflows.pixaroma.com/help/nodes/xy-plot/) — Reference for XY Plot-style parameter comparisons.
- [ComfyUI Pixaroma — Source Repository](https://github.com/pixaroma/ComfyUI-Pixaroma) — Open-source collection containing an XY Plot tool.

Thanks to the **ComfyUI team**, **Pixaroma**, and the wider open-source community for their documentation, tools, and inspiration. Experiment Studio uses ComfyUI's execution infrastructure to provide its own experiment orchestration, Nested Axes, progress monitoring, and image comparison interface.

## License

See the [VicNodes LICENSE](../../LICENSE).
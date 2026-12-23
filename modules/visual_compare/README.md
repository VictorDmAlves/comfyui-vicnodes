<div align="center">

# Visual Compare

**Interactive A/B image comparison and batch inspection for ComfyUI.**

![Visual Compare Workflow](images/main.png)

</div>

**Visual Compare** is a lightweight image inspector for the **classic ComfyUI LiteGraph interface** (not Nodes 2.0). Compare generations, sampler settings, LoRA results, upscaling, and before/after refinements directly in your Workflow or in a larger Viewer.

## Latest release

### 1.0.1
- Added conservative cleanup of Visual Compare temporary PNG previews older than 72 hours, preserving recent previews and files from other custom nodes.
- Added per-frame and combined pixel limits to help prevent excessive memory and disk usage.
- Improved validation of saved Region Focus coordinates, safely resetting invalid selections.
- Improved handling of incomplete preview data to prevent stale images or cached results from being displayed.
- Validated high-resolution PNG exports, including 4K images, batch comparison sheets, Difference heatmaps, and Region Focus.
- Preserved existing node identifiers, inputs, settings, interface behavior, and Workflow compatibility.

### 1.0
- Initial commit.

## Features

![Visual Compare Exampler](images/example.gif)

| Feature | Description |
| --- | --- |
| **7 comparison modes** | Slider ↔, Slider ↕, Side by side, Top / bottom, Overlay, Blink, and Difference heatmap. |
| **Smart Magnifier** | Two synchronized inspection lenses with 2×, 4×, or 8× zoom. |
| **Difference Inspector** | Adjustable pixel-difference heatmap with click-to-focus inspection. |
| **Region Focus** | Select a rectangle and enlarge the same region in both images. |
| **Batch comparison** | Compare independent A/B batches of up to **64 images per input**, without rerunning generation when changing indices. |
| **Flexible navigation** | Auto, Manual, Sync, Fixed A, and Fixed B selection policies inside the Viewer. |
| **PNG export** | Export the current pair or labeled multi-image comparison sheets, optionally including differences and region close-ups. |
| **Responsive preview** | Resizable node preview; Blink works in both the node and the Viewer. |
| **Contextual tips** | Viewer guidance updates according to the active comparison or selection tool. |

## Node interface

| Element | Behavior |
| --- | --- |
| `image_a` / `image_b` | Required `IMAGE` inputs. Each accepts one image or an independent batch (up to 64). |
| **Compare mode** | Selects one of the seven comparison modes from the node itself. |
| **A image / B image** | Selects the displayed image from each batch, using **1-based** indices (for example, `2 / 3`). |
| **Open Viewer** | Opens the full inspector, including Selection, magnifier, region tools, and export. |
| **Outputs** | No output sockets. Input tensors are not modified or overwritten. |

The preview expands with the node's dimensions while preserving image proportions. In the Viewer, **Fit** offers `Contain` (default), `Cover`, and `Stretch`.

## Getting started

1. Connect two `IMAGE` outputs to `image_a` and `image_b`, then queue the Workflow once.
2. Choose a **Compare mode**. In Slider mode, drag the divider directly on the node preview.
3. For batches, use **A image** and **B image** to choose which images to display.
4. Click **Open Viewer** to inspect details, navigate batches, and export comparisons.

### Comparison tools

| Tool | In the Viewer |
| --- | --- |
| **Smart magnifier** | Enable it, choose 2× / 4× / 8×, and hover over the image to inspect corresponding details. |
| **Difference** | Select Difference mode, adjust sensitivity, and click the heatmap to focus on an area. |
| **Select region** | Drag to mark a rectangle; use **Focus region** to enlarge it or **Clear region** to remove it. |
| **Overlay / Blink** | Adjust overlay opacity or switch between A and B automatically in Blink mode. |

## Batch selection

The advanced **Selection** control is available **only in the Viewer**. It determines how **Prev / Next** navigates the images; the A/B selectors remain available in the node for direct selection.

| Selection | Navigation behavior |
| --- | --- |
| **Auto** | Chooses Fixed A for 1×many, Fixed B for many×1, Sync for equally sized multi-image batches, or Manual otherwise. |
| **Manual** | Select A and B independently; use **Step** to choose which side Prev / Next advances. |
| **Sync** | Move through matching pairs: A1/B1, A2/B2, etc., up to the shorter batch length. |
| **Fixed A** | Hold the selected A image as the reference while navigating B. |
| **Fixed B** | Hold the selected B image as the reference while navigating A. |

The Viewer explains the active selection policy and why navigation may be unavailable. For instance, **Sync** offers only one pair when A contains one image and B contains several; **Fixed A** is the appropriate mode to browse all B results.

## Export Comparison

Select **Export PNG** in the Viewer, choose a scope and optional overlays, edit the A/B labels if needed, and click **Save PNG**.

| Export scope | Result |
| --- | --- |
| **Auto (based on Selection)** | Uses the active selection policy to determine the exported pairs. |
| **Current A/B pair only** | Exports the two currently selected images. |
| **Every B vs selected A** | Compares each B image against the chosen A reference. |
| **Every A vs selected B** | Compares each A image against the chosen B reference. |
| **Matching pairs** | Exports A1/B1, A2/B2, and so on, up to the shorter batch. |

Each comparison occupies one labeled row with A and B panels, plus optional difference heatmap and region close-ups. Sheets contain **up to 12 pairs per page**; choose **Sheet page** when exporting larger batches. PNG files are downloaded by the browser, **not** automatically written to ComfyUI's `output` directory.

## Technical notes

- **Classic interface:** designed for LiteGraph; Nodes 2.0 is not supported.
- **Temporary previews:** images are exposed through ComfyUI's temporary directory. Queue the Workflow again to restore previews after a restart or reload.
- **Temporary storage:** Each successful execution creates a new set of PNG previews in ComfyUI's temporary directory. These files remain subject to ComfyUI's temporary-file management and may accumulate during long sessions.
- **Independent batches:** A and B may have different counts or resolutions. Switching indices and export pages does not rerun sampling.
- **Difference analysis:** compares absolute RGB pixel differences, not semantic similarity. Alignment, framing, and lighting changes can affect the heatmap. A is the reference coordinate space.
- **Preview precision:** Input IMAGE tensors are converted to 8-bit RGB/RGBA PNG previews. Comparison exports use these previews rather than the original floating-point tensors. The Smart Magnifier also operates on the prepared preview, which is limited to 1600 pixels on its longest side.
- **Performance:** heatmap previews use a longest-side limit of 1600 pixels. Large PNG sheets may be downscaled to respect browser canvas limits. The viewer does not run additional inference.
- **Input support:** RGBA images are accepted; difference calculations use RGB channels. NumPy and Pillow are supplied by ComfyUI, with no additional frontend package required.
- **Workflow persistence:** UI settings, including selected regions, are saved as node properties, but temporary preview images are not embedded in the Workflow.

## Sources

- [ComfyUI](https://github.com/Comfy-Org/ComfyUI) — underlying node-graph runtime, image processing, and preview infrastructure.
- [ComfyUI Frontend](https://github.com/Comfy-Org/ComfyUI_frontend) — frontend integration and classic graph environment.
- [rgthree-comfy](https://github.com/rgthree/rgthree-comfy) — acknowledgment to the ComfyUI image-comparison ecosystem and its Image Comparer work. This is a reference and acknowledgment, **not a claim of code reuse**.

## License

See the [VicNodes LICENSE](../../LICENSE).
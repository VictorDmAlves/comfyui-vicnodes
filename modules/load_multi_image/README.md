<div align="center">

# Load Multi Image

**Multiple images, individual masks, one compact node.**

![Load Multi Image Workflow](./images/main.png)

</div>

Load up to **5 images by default** in a single node, with separate `IMAGE` and `MASK` outputs for each slot.

## Latest release

### 1.0.8
- Fixed the empty space between the image controls and preview area, improving the node's layout.
- Reordered the controls, placing Upload / Replace below the Add and Remove buttons for a cleaner interface.
- Improved preview positioning when no image is selected.
- Preserved manual node resizing and saved dimensions when reopening Workflows.
- Maintained compatibility with existing Workflows, independent IMAGE/MASK outputs, and the native Mask Editor.

## Features

| Feature | Description |
| --- | --- |
| Multiple image slots | Up to **5 images by default**, configurable from **1 to 32**. |
| Compact controls | Side-by-side **Previous / Next** navigation and **Add / Remove** slot controls, plus **Upload / Replace**. |
| Upload and preview | Select existing files, upload multiple images, or drag image files onto the node. Preview each slot with its source resolution. |
| Independent outputs | Each active slot has its own numbered `IMAGE` and `MASK` outputs for separate processing branches. |
| Mask editing | Open the native **Mask Editor** for the selected image from its right-click preview menu. Changes are applied to that slot. |
| Workflow persistence | Preserves selected files, active slot count, current preview, and manually adjusted node size across Workflow reloads. |

The loader uses ComfyUI's native image-loading behavior, including EXIF orientation and transparency handling. No additional Python dependencies are required beyond ComfyUI.

## Quick Start

1. Add **VicNodes → Load Multi Image → Load Multi Image** to your Workflow.
2. Select a file in slot 1, use **Upload / Replace**, or drag an image onto the node.
3. Click **+ Add** to create another slot, then select or upload its image. Use **Previous / Next** to switch the visible preview.
4. Connect `IMAGE 1`, `IMAGE 2`, etc. to separate `VAE Encode` or other image-processing nodes. The encoded latents can then feed `Reference Latent` nodes. Use each corresponding `MASK` output where needed.

You can upload or drop several image files at once. The first replaces the selected slot; subsequent files fill available slots or create new ones, up to the configured limit. Switching the preview **does not change the numbered output connections**.

## Image Masks

Right-click the selected image preview and choose **Open in Mask Editor** to edit its mask using ComfyUI's native editor. Saving the edited image updates that slot, without changing the other images. The original source file is not overwritten.

The `MASK` output follows ComfyUI's standard mask polarity: fully opaque regions have a zero mask, and transparent regions map to white (`1`).

## Configuration

The default limit is **5 slots** (supported range: **1–32**). For a persistent VicNodes-specific override, create or edit:

`ComfyUI/custom_nodes/VicNodes/config/load_multi_image.conf`

```ini
[load_multi_image]
max_images = 8
```

If no override is present, the module uses `modules/load_multi_image/config.json`, falling back to 5 if neither configuration is available.

**Restart ComfyUI and hard-refresh the browser** after changing the limit. The number of available outputs is defined when the backend loads. Do not reduce the limit below the number of slots used by existing Workflows, or their connections may no longer match.

## Behavior and Limitations

- **Slot 1 must contain a valid image** for the node to execute.
- Empty slots return a black `64 × 64` `IMAGE` and an empty `MASK` placeholder rather than `None`. Only connect populated slots to processing branches.
- Only the **last slot** can be removed, preserving the numbering of earlier outputs. If its outputs are connected, the node asks for confirmation before disconnecting them.
- The filename picker lists top-level image files from `ComfyUI/input`. Uploaded files are saved to that input directory; there is no folder browser.
- The preview shows the image's original pixel dimensions, not its on-screen display size. Drag & Drop accepts local image files; browser-specific dragged links and gallery objects may not be supported.
- The node detects changes to image contents even when the filename is unchanged. Frontend details may vary across ComfyUI releases.

## Sources

- [ComfyUI — `LoadImage` implementation](https://github.com/Comfy-Org/ComfyUI/blob/master/nodes.py) — image decoding, EXIF orientation, `IMAGE`/`MASK` outputs, and transparency handling.
- [ComfyUI Frontend — Mask Editor](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/extensions/core/maskeditor.ts) — native mask editing and related frontend integration.
- [ComfyUI — Load Image documentation](https://github.com/Comfy-Org/docs/blob/main/built-in-nodes/LoadImage.mdx) — reference behavior for the built-in node.

Thanks to the **ComfyUI** and **ComfyUI Frontend** contributors for the underlying functionality that this module extends.

## License

See the [VicNodes LICENSE](../../LICENSE).
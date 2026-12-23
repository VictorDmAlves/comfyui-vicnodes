<div align="center">

# Load Multi Image

**Multiple images, individual masks, one compact node.**

![Load Multi Image Workflow](./images/main.png)

</div>

Load up to **5 images by default** in a single node, with separate `IMAGE` and `MASK` outputs for each slot.

## Latest release

### 1.2.1
- Fixed unintended node resizing when switching images or adding and removing slots in both variants.
- Updated the side-by-side controls to follow the node's current width when manually resized.

### 1.2.0
- Added Load Multi Image Encoded, a separate node with individual `IMAGE`, `MASK`, and `LATENT` outputs for each image slot.
- Reused ComfyUI's native VAE Encode implementation with a required `vae` input, eliminating separate VAE Encode nodes in compatible Workflows.

## Available Nodes

| Node | Inputs | Outputs per image slot | Best for |
| --- | --- | --- | --- |
| **Load Multi Image** | Image selectors | `IMAGE`, `MASK` | Standard image processing, inpainting, and existing Workflows. |
| **Load Multi Image Encoded** | Image selectors + required `vae` | `IMAGE`, `MASK`, `LATENT` | Feeding image latents directly into compatible sampling or reference-latent pipelines. |

## Features

| Feature | Description |
| --- | --- |
| Multiple image slots | Up to **5 images by default**, configurable from **1 to 32**. |
| Compact controls | Side-by-side **Previous / Next** navigation and **Add / Remove** slot controls, plus **Upload / Replace**. |
| Upload and preview | Select existing files, upload multiple images, or drag image files onto the node. Preview each slot with its source resolution. |
| Independent outputs | Each slot has numbered outputs; navigation changes the preview, **not** the connections. |
| Mask editing | Open the native **Mask Editor** for the selected image from its right-click preview menu. Changes apply only to that slot. |
| Image context menu | Right-click a populated image preview to open, save, or copy the original image. |
| VAE encoding (new variant) | Connect the appropriate model VAE once; each populated slot produces a separate native `LATENT` output. |
| Workflow persistence | Preserves selected files, active slot count, current preview, and manually adjusted node size across Workflow reloads. |

Both variants reuse ComfyUI's native image loader, including EXIF orientation and transparency handling. No additional Python dependencies are required beyond ComfyUI.

## Quick Start

**Standard loading**

1. Add **VicNodes → Load Multi Image → Load Multi Image**.
2. Select a file in slot 1, click **Upload / Replace**, or drag an image onto the node.
3. Click **+ Add** to create another slot and select its image. Navigate with **Previous / Next**.
4. Connect each `IMAGE` output to its own image-processing or `VAE Encode` branch. Use the corresponding `MASK` output where needed.

**With built-in VAE encoding**

1. Add **VicNodes → Load Multi Image → Load Multi Image Encoded**.
2. Connect a compatible VAE to its **`vae`** input (for example, the VAE from your model loader).
3. Add/select images using the same controls as the standard node.
4. Connect `LATENT 1`, `LATENT 2`, etc. directly to downstream nodes that accept `LATENT` (such as compatible Reference Latent nodes). You can still use `IMAGE` and `MASK` outputs independently.

```text
VAE Loader ────────────────────────────────┐
                                           │ vae
Load Multi Image Encoded ─── LATENT 1 ├──→ Reference Latent 1
                               └ LATENT 2 └──→ Reference Latent 2
```

The single `vae` input is shared by all populated slots. The LATENT represents a **VAE-encoded image**, not a combined image-and-mask input, and it does not perform inpainting or mask conditioning automatically. Use the VAE required by your target model.

You can upload or drop several image files at once. The first replaces the selected slot; subsequent files fill available slots or create new ones, up to the configured limit. Switching the preview does not change any numbered output connection.

## Image Masks

Right-click the selected image preview and choose **Open in Mask Editor** to edit its mask using ComfyUI's native editor. Saving the edited image updates that slot, without changing the other images. The original source file is not overwritten.

The `MASK` output follows ComfyUI's standard mask polarity: fully opaque regions have a zero mask, and transparent regions map to white (`1`).

## Configuration

The default limit is **5 slots** (supported range: **1–32**). Both nodes use the same configuration. For a persistent VicNodes-specific override, create or edit:

`ComfyUI/custom_nodes/VicNodes/config/load_multi_image.conf`

```ini
[load_multi_image]
max_images = 8
```

If no override exists, the module uses `modules/load_multi_image/config.json`, falling back to 5 if neither configuration is available.

**Restart ComfyUI and hard-refresh the browser** after changing the limit. The number of inputs/outputs is fixed when the backend loads. Do not reduce the limit below the number of slots used in existing Workflows, or their connections may no longer match.

## Behavior and Limitations

- **Slot 1 must contain a valid image** for either node to execute. **The VAE variant also requires a connected VAE.**
- Empty slots in both variants return a black `64 × 64` `IMAGE` and a zero `MASK` placeholder. In the VAE variant, an empty slot also returns an all-zero `LATENT` tensor with the same shape and dtype as the first encoded image. **Only connect populated slots**; placeholders do not mean the slots are skipped by downstream nodes.
- The VAE variant calls ComfyUI's native `VAEEncode` once per **unique selected filename**. Different images are encoded separately. Its `LATENT` output is a dictionary containing `samples`, as expected by ComfyUI.
- Only the **last slot** can be removed, preserving earlier output numbering. When its outputs are connected, removal asks for confirmation before disconnecting them.
- The filename picker lists top-level image files from `ComfyUI/input`. Uploaded files go to the standard input directory; the node has no folder browser.
- The preview displays original pixel dimensions. Drag & Drop accepts local image files, but browser-specific links and gallery objects may not be supported.
- Image content changes are detected even if the filename does not change. Frontend appearance can vary between ComfyUI releases.
- The built-in encode is the **regular native VAE Encode**, not tiled encoding. Its VRAM requirements and supported resolutions depend on the selected VAE and input images.
- VAE encoding behavior: Load Multi Image Encoded processes every populated image slot when the node executes, even if some LATENT outputs are not connected. For Workflows that only require IMAGE and MASK outputs, use the standard Load Multi Image node to avoid unnecessary VAE encoding.

## Sources

- [ComfyUI — `LoadImage` implementation](https://github.com/Comfy-Org/ComfyUI/blob/master/nodes.py) — image decoding, EXIF orientation, `IMAGE`/`MASK` outputs, and transparency handling.
- [ComfyUI Frontend — Mask Editor](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/extensions/core/maskeditor.ts) — native mask editing and related frontend integration.
- [ComfyUI — Load Image documentation](https://github.com/Comfy-Org/docs/blob/main/built-in-nodes/LoadImage.mdx) — reference behavior for the built-in node.

Thanks to the **ComfyUI** and **ComfyUI Frontend** contributors for the underlying functionality that this module extends.

## License

See the [VicNodes LICENSE](../../LICENSE).
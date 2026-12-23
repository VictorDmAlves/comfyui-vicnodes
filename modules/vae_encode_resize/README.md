<div align="center">

# VAE Encode (Resize)

**Resize, reframe, and encode images for IMG2IMG — all in one compact node.**

![VAE Encode Resize Workflow](./images/main.png)

</div>

**VAE Encode (Resize)** combines image resizing, native ComfyUI VAE encoding, and optional latent batch repetition. Set the output size, choose how the image fits the target dimensions, and send the resulting `LATENT` directly to your sampler — without adding separate resize or latent-repeat nodes.

## Latest release

### 1.0.1
- Added allocation guards for extreme resize dimensions and large intermediate image tensors, including blurred padding backgrounds.
- Improved validation of empty image dimensions and unsupported device values, with clearer errors.
- Preserved the native VAE encoding, latent batch repetition, node inputs, outputs, defaults, and existing Workflow compatibility.
- Updated documentation with memory usage guidance.

### 1.0
- Initial commit.

## Workflow

The screenshot above demonstrates a **768 × 768 → 1024 × 1024** resize through a simple VAE encode/decode round trip. It makes the size change visible without requiring a sampler.

For a typical **IMG2IMG** Workflow, connect the node as follows:

```text
Load Image / IMAGE ──┐
                     ├── VAE Encode (Resize) ── LATENT ── KSampler
Load VAE   / VAE ────┘
```

**Inputs:** `pixels` (`IMAGE`), `vae` (`VAE`)  
**Output:** `latent` (`LATENT`)

## Parameters

| Parameter | Default | Description |
| --- | --- | --- |
| `width` | `0` | Target width in pixels. `0` uses source-based/automatic sizing. |
| `height` | `0` | Target height in pixels. `0` uses source-based/automatic sizing. |
| `upscale_method` | `bicubic` | Interpolation method: `nearest-exact`, `bilinear`, `area`, `bicubic`, or `lanczos`. |
| `keep_proportional` | `stretch` | Controls how the source image is fitted, cropped, or padded to the target dimensions. |
| `crop_position` | `center` | Position for cropping or padding: `center`, `top`, `bottom`, `left`, or `right`. |
| `latent_amount` | `1` | Repeats the **encoded latent batch** using native `RepeatLatentBatch`. Range: `1–64`. |
| `divisible_by` | `8` | Rounds output image dimensions **down** to a multiple. `0` or `1` disables rounding. |
| `device` | `cpu` | Device for image resizing and padding (`cpu` or `gpu`). VAE encoding follows ComfyUI's normal device handling. |

## Aspect Ratio Modes

| Mode | Behavior |
| --- | --- |
| `stretch` | Resize to the chosen width and height, even if the image is distorted. |
| `resize` | Preserve aspect ratio and fit **within** the target dimensions; the result may be smaller than the target canvas. |
| `pad` | Preserve aspect ratio and fill unused canvas space with solid black. |
| `pad_edge` | Fill unused space with the **mean color** of the corresponding image edges. |
| `pad_edge_pixel` | Extend the outermost pixels to fill unused space. |
| `crop` | Crop to the target aspect ratio at the chosen `crop_position`, then resize. |
| `pillarbox_blur` | Fill unused space with a dimmed, blurred version of the image. |
| `total_pixels` | Treat `width × height` as a pixel budget and derive dimensions from the source aspect ratio. |

## Notes

- **Automatic dimensions:** `width=0` and `height=0` preserve source dimensions, subject to `divisible_by`. When only one dimension is `0`, `stretch` and `crop` retain the original size along that axis; aspect-preserving modes infer the missing dimension.
- **Divisibility:** The adjustment happens **before VAE encoding**, on the image dimensions — not directly on the latent tensor. Some VAEs require dimensions divisible by `8`, `16`, `32`, or another value.
- **Lanczos interpolation:** ComfyUI's native Lanczos implementation requires `device=cpu` when resizing. Use another interpolation method for GPU-based resizing.
- **Solid padding:** `pad` uses black by design, without introducing an additional color parameter.
- **Large outputs:** The `total_pixels` mode uses `width × height` as a pixel budget while preserving the source aspect ratio. For very wide or tall images, one output dimension may exceed the specified width or height. Large images and repeated latent batches can require significant RAM or VRAM.
- **Batch repetition:** `latent_amount` runs **after encoding**. If the input image batch contains `B` images and `latent_amount=N`, the result contains `B × N` latents, without running VAE Encode `N` times.

## Technical Details

- Uses ComfyUI's `comfy.utils.common_upscale` for image interpolation.
- Calls the native `nodes.VAEEncode` for encoding and `nodes.RepeatLatentBatch` for optional latent repetition.
- Uses PyTorch tensor operations for crop and padding modes, with **no KJNodes runtime dependency**.
- Requires no additional Python packages beyond those used by ComfyUI.
- Registers as `VicVAEEncodeResize` to avoid collisions and preserve compatibility with existing Workflows.
- Distributed as part of **VicNodes**, not as a separate Standalone node.

## Sources

- [ComfyUI — native `VAEEncode` and `RepeatLatentBatch` (`nodes.py`)](https://github.com/Comfy-Org/ComfyUI/blob/master/nodes.py)
- [ComfyUI — native image interpolation (`comfy/utils.py`)](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy/utils.py)
- [ComfyUI-KJNodes — `ImageResizeKJv2` / Resize Image v2](https://github.com/kijai/ComfyUI-KJNodes/blob/main/nodes/image_nodes.py)
- [ComfyUI-KJNodes — `ImagePadKJ` reference for border modes](https://github.com/kijai/ComfyUI-KJNodes/blob/main/nodes/image_nodes.py)
- [ComfyUI documentation — Custom Nodes](https://docs.comfy.org/custom-nodes/overview)

The image-fitting modes were designed with reference to **KJNodes** behavior. This integration is implemented independently with native ComfyUI and PyTorch operations. Thanks to the ComfyUI and KJNodes authors for their work.

## License

See the [VicNodes LICENSE](../../LICENSE).
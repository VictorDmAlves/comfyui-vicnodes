<div align="center">

# Latent Size Picker

**Model-aware empty latents and flexible image resolutions for ComfyUI.**

![Latent Size Picker Workflow](images/main.png)

</div>

Choose from **36 resolution presets** or set custom dimensions, then generate an empty `LATENT` for your image Workflow. When a `MODEL` is connected, **Auto** selects the appropriate native ComfyUI latent path. The node also outputs the final dimensions, aspect ratio, and megapixels for use elsewhere in your Workflow.

This combines the resolution picker and model-specific empty-latent selection in one node, without requiring `comfyui_essentials`.

## Latest release

### 1.0.3
- Improved WAN T2V/TI2V detection, preventing specialized variants from being incorrectly handled as standard image-generation models when native metadata is available.
- Added complete latent shape validation, including batch size, channels, and spatial dimensions.
- Added preventive memory allocation checks for extreme resolution and batch combinations.
- Improved resolution preset validation and error handling.
- Added independent regression tests covering supported model architectures and existing node behavior.

### 1.0.2
- Recognize `Ideogram46` in `latent_type = Auto` and reuse ComfyUI's native FLUX.2 empty latent generator.
- Requires a ComfyUI version with native Ideogram 4.6 support (v0.48.0 or later).

### 1.0.1
- Fixed incorrect output resolution for Qwen Image 2.1, where generated images could be half the selected width and height.
- Corrected latent compression metadata for Qwen Image 2.1 (16×) and Hunyuan Image 2.1 (32×).
- Preserved existing node inputs, outputs, presets, and Workflow compatibility.

## Quick start

1. Add **VicNodes → Latent Size Picker → Latent Size Picker**.
2. Connect a ComfyUI `MODEL`, and leave `latent_type` on `Auto`. Alternatively, choose a supported latent type manually without connecting a model.
3. Select a resolution and `batch_size`, then connect `LATENT` to your sampler's latent input. Use `width` and `height` wherever the same dimensions are needed.

## Automatic model support

`Auto` reads the connected model's native `latent_format` and related metadata. It does **not** rely on checkpoint filenames, guessed name matches, or reloading model weights.

| Model / family | Detected format | Native ComfyUI path | Latent layout |
| --- | --- | --- | --- |
| SD 1.5 / SD 2.x / SDXL / Illustrious | SD15 / SDXL | `EmptyLatentImage` | 4 channels, 8× spatial compression |
| SD3 / SD3.5 | SD3 | `EmptySD3LatentImage` | 16 channels, 8× |
| FLUX.1 / Z-Image / Lumina 2 / Chroma FLUX-style / HiDream FLUX-style | Flux | `EmptySD3LatentImage` | 16 channels, 8× |
| Qwen Image (original / 2511 / 2512) | Wan21 (image-family configuration) | `EmptySD3LatentImage` | 16 channels, 8× |
| Anima / Krea 2 / JoyImage | Wan21 (image-family configuration) | `EmptySD3LatentImage` | 16 channels, 8× |
| FLUX.2 / FLUX.2 Klein / MOSS-Image / Ideogram 4 / Ernie Image / MageFlow | Flux2 | `EmptyFlux2LatentImage` | 128 channels, 16× |
| Ideogram 4.6 | Ideogram46 (Flux2-based) | `EmptyFlux2LatentImage` | 128 channels, 16× |
| Qwen Image 2.1 | QwenImage21 | `EmptyLatentImage` + `comfy.sample.fix_empty_latent_channels` | 64 channels, 16× |
| Hunyuan Image 2.1 (base) | HunyuanImage21 | `EmptyLatentImage` + `comfy.sample.fix_empty_latent_channels` | 64 channels, 32× |
| WAN 2.1 / WAN 2.2 14B (single image) | Wan21 (temporal model) | `EmptyLatentImage`; adapted by `KSampler` | Picker output: 4D, 4 channels, 8×; sampler adapts to 5D, 16 channels, 1 frame |
| WAN 2.2 TI2V 5B (single image) | Wan22 (temporal model) | `Wan22ImageToVideoLatent` empty-image path, fixed internally to `length=1` | 5D, 48 channels, 16×, 1 frame |

The Qwen Image 2.1 and Hunyuan Image 2.1 paths use **ComfyUI's native empty-latent conversion**, retaining the correct 16× or 32× spatial-scale metadata so a downstream sampler does not resize the latent again. For WAN 2.1/2.2 14B single-image generation, the picker deliberately returns the same standard empty latent used by the Essentials-style picker, letting the sampler perform its native conversion. For WAN 2.2 TI2V 5B, the native path produces one temporal slice; `batch_size` still controls the number of images.

**Ideogram 4.6:** `Auto` recognizes the native `Ideogram46` latent format and delegates empty latent creation to `EmptyFlux2LatentImage`. The model-specific normalization is performed by ComfyUI, not by this picker. If your Workflow uses `Ideogram4Scheduler`, connect this node's `width` and `height` outputs to the scheduler as well to keep the schedule matched to the chosen resolution.

## Inputs

| Input | Default | Description |
| --- | --- | --- |
| `model` *(optional)* | Not connected | ComfyUI `MODEL` / `ModelPatcher`; required when `latent_type` is `Auto`. |
| `resolution` | `1024x1024 (1.0)` | Select from 36 image resolution presets. |
| `latent_type` | `Auto` | `Auto`, `Standard (SD1.x / SDXL)`, `SD3 / FLUX.1 (16ch)`, or `FLUX.2 / MOSS (128ch)`. |
| `orientation` | `As selected` | Keep the preset's orientation, force `Portrait`, or force `Landscape`. |
| `batch_size` | `1` | Number of images in the empty latent batch. |
| `width_override` | `0` | Override width in pixels; `0` uses the preset width. |
| `height_override` | `0` | Override height in pixels; `0` uses the preset height. |
| `lock_aspect_ratio` | `true` | With one size override, adjust the other dimension to retain the preset ratio. |
| `megapixels_target` | `0.0` | Scale to an approximate megapixel target; `0` disables scaling. |

If both size overrides are set, they take precedence over the aspect-ratio lock. When enabled, `megapixels_target` scales the selected aspect ratio after the overrides. Final dimensions are normally rounded to multiples of **16 pixels**; Qwen Image 2.1, Hunyuan Image 2.1, and WAN 2.2 TI2V 5B use **32-pixel alignment**. The `width` and `height` outputs always report the final dimensions.

## Outputs

| Output | Type | Description |
| --- | --- | --- |
| `LATENT` | `LATENT` | Empty latent for the selected or detected image architecture. |
| `width` | `INT` | Final width in pixels. |
| `height` | `INT` | Final height in pixels. |
| `aspect_ratio` | `FLOAT` | Final width divided by height. |
| `megapixels` | `FLOAT` | Final pixel count in megapixels. |

## Notes and limitations

- **Image generation only.** WAN support is intentionally limited to **one frame per image**; there is no `length` widget. For TXT2VID or IMG2VID, use native video nodes such as `Wan22ImageToVideoLatent` with explicit frame-length controls.
- **IMG2IMG and editing.** An empty latent does not encode a source image. Keep the relevant VAE encoding or image-conditioning steps. For Qwen Image 2.1 reference-based editing, use the native `TextEncodeQwenImage21` reference latent instead of replacing it with this picker.
- **Unknown formats.** Unsupported temporal formats (other than the WAN single-image paths above), audio, 3D, layered, pixel-space, and refiner-specific latents are not mapped automatically. The node reports an error rather than guessing an incompatible latent layout.
- **Manual selection.** If a `MODEL` is connected, manual `latent_type` settings are validated against the detected model profile.
- **Specialized WAN variants.** The single-frame WAN latent paths do not replace model-specific conditioning nodes. Image-to-video, camera, animation, and other specialized WAN Workflows may require additional native conditioning and latent preparation.

## Compatibility

Latent Size Picker is integrated exclusively into VicNodes and does not require `comfyui_essentials`.

Empty latent generation and format conversion use native ComfyUI functionality. Supported model families require a ComfyUI build that includes their corresponding native model and latent implementations.

Ideogram 4.6 requires ComfyUI v0.48.0 or later.

No additional Python packages, JavaScript extensions, or external services are required by this module.

## Sources

- [cubiq / ComfyUI_essentials — original Empty Latent Size Picker](https://github.com/cubiq/ComfyUI_essentials/blob/main/misc.py)
- [ComfyUI — standard `EmptyLatentImage`](https://github.com/Comfy-Org/ComfyUI/blob/master/nodes.py)
- [ComfyUI — native SD3 empty latent](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_extras/nodes_sd3.py)
- [ComfyUI — native FLUX.2 empty latent](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_extras/nodes_flux.py)
- [ComfyUI — native WAN latent nodes](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_extras/nodes_wan.py)
- [ComfyUI — native empty-latent adjustment](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy/sample.py)
- [ComfyUI — latent formats and compression ratios](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy/latent_formats.py)
- [ComfyUI — Ideogram 4.6 native support (PR #18322)](https://github.com/Comfy-Org/ComfyUI/pull/18322)
- [ComfyUI-Ideogram46 — migration to native ComfyUI v0.48.0](https://github.com/Silmas-Labs/ComfyUI-Ideogram46)
- [ComfyUI — supported model mappings](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy/supported_models.py)
- [ComfyUI — Qwen Image 2.1 encoding and latent handling](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_extras/nodes_qwen.py)
- [ComfyUI — official MOSS-Image TXT2IMG Workflow](https://github.com/Comfy-Org/workflow_templates/blob/main/templates/image_moss_image_t2i.json)
- [VicNodes — module loading](https://github.com/VictorDmAlves/comfyui-vicnodes/blob/main/__init__.py)

## License

See the [VicNodes LICENSE](../../LICENSE).

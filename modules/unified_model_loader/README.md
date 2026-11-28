<div align="center">

# Unified Model Loader

**Native diffusion model, Single/Dual CLIP, VAE, and up to four LoRAs in one node.**

![Unified Model Loader Workflow](images/main.png)

</div>

The **Unified Model Loader** brings ComfyUI's native model-loading operations into a single node with three outputs: `MODEL`, `CLIP`, and `VAE`. It reuses ComfyUI's existing loaders rather than implementing a separate loading or LoRA-patching engine.

## Latest release

### 1.0
- Initial commit.

## Features

| Component | Description |
| --- | --- |
| Diffusion model | Select a model and its native `weight_dtype` setting. |
| CLIP | Switch between `Single` and `Dual` encoders, using the CLIP types supported by your installed ComfyUI. |
| CLIP device | Use the native `clip_device` selection. |
| VAE | Select a VAE through ComfyUI's native loader. |
| LoRAs | Configure up to four LoRAs, applied sequentially from `01` to `04`. |
| Strength | Set one strength per LoRA, applied equally to `MODEL` and `CLIP`. |
| Outputs | `MODEL`, `CLIP`, and `VAE`. |

The interface shows only the relevant CLIP settings for the selected mode. Manually resized node dimensions are preserved when switching CLIP modes and reloading a Workflow.

## Usage

Select a diffusion model and `weight_dtype`, choose the appropriate CLIP mode and encoder files, then select a compatible VAE. Add LoRAs only when needed; slots set to `None` or a strength of `0` are skipped.

| Model example | CLIP configuration |
| --- | --- |
| **MOSS Image** | Set `clip_mode` to `Single` and `clip_type_single` to `moss_image`, if available in your ComfyUI version. Select the matching MOSS diffusion model, text encoder, and VAE. |
| **FLUX.1** | Set `clip_mode` to `Dual` and `clip_type_dual` to `flux`. Select the matching `clip_l` and `t5xxl` encoders in `clip_name_1` and `clip_name_2`. |

**Note:** This node loads a diffusion model, CLIP, and VAE as separate components; it is not a full-checkpoint loader. Model and encoder compatibility depends on your selected files and the native support available in ComfyUI.

## Implementation Notes

The node calls the following ComfyUI core loaders:

- `UNETLoader.load_unet` for diffusion models.
- `CLIPLoader.load_clip` or `DualCLIPLoader.load_clip` for text encoders.
- `VAELoader.load_vae` for the VAE.
- `LoraLoader.load_lora` for each enabled LoRA slot, in order.

It uses four native LoRA loader instances and relies on ComfyUI's standard handling of loaded model objects. No additional Python dependencies are required.

Because these operations are combined into one node, changing a setting may cause the entire node to run again. Separate loaders can sometimes reuse more cached intermediate outputs.

## Sources

- [Load Diffusion Model (`UNETLoader`)](https://github.com/Comfy-Org/ComfyUI/blob/master/nodes.py) — Diffusion model loading and weight dtype handling.
- [Load CLIP / Load CLIP (Dual) (`CLIPLoader`, `DualCLIPLoader`)](https://github.com/Comfy-Org/ComfyUI/blob/master/nodes.py) — Single and dual text encoder loading.
- [Load VAE (`VAELoader`)](https://github.com/Comfy-Org/ComfyUI/blob/master/nodes.py) — VAE loading.
- [Load LoRA (`LoraLoader`)](https://github.com/Comfy-Org/ComfyUI/blob/master/nodes.py) — LoRA application to the model and CLIP.

Thanks to the **ComfyUI developers** for the underlying loading infrastructure. Unified Model Loader consolidates these capabilities into a streamlined interface without replacing their implementations.

## License

See the [VicNodes LICENSE](../../LICENSE).
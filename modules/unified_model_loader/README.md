<div align="center">

# Unified Model Loader

**Native diffusion model, Single/Dual CLIP, VAE, and up to four LoRAs in one node.**

![Unified Model Loader Workflow](images/main.png)

</div>

The **Unified Model Loader** module provides two nodes that combine existing ComfyUI loading operations into a single interface. Both produce `MODEL`, `CLIP`, and `VAE`, use ComfyUI's native loaders, and support four sequential LoRA slots. No custom model-loading or LoRA-patching algorithm is introduced.

## Latest release

### v1.1.1
- Added independent **MODEL** and **CLIP** strengths for each of the four LoRA slots on both nodes.
- Displayed each pair side by side in one compact row (`model | clip`), directly below its LoRA selector. Click a number to edit it, or use the left/right arrows for small adjustments.

### 1.1.0
- Added **Unified Model Loader (Checkpoint)** with native checkpoint loading and optional Single/Dual CLIP or external VAE overrides.
- Renamed the existing node to **Unified Model Loader (Diffusion)** in the menu and node display **only**. Its internal ID, inputs, output order, backend code, and frontend code are unchanged.

## Nodes

| Node | Base components | Optional replacements | LoRAs |
| --- | --- | --- | --- |
| **Unified Model Loader (Diffusion)** | Separate diffusion model, Single/Dual CLIP, and VAE | Select each component and the diffusion `weight_dtype` | Up to four |
| **Unified Model Loader (Checkpoint)** | MODEL, CLIP, and VAE loaded together from the checkpoint | Separate Single/Dual CLIP and/or VAE, when needed | Up to four |

Both nodes have the same three outputs: `MODEL`, `CLIP`, and `VAE`.

### Unified Model Loader (Diffusion)

Use this node when the diffusion model, text encoder(s), and VAE are stored separately.

| Setting | Description |
| --- | --- |
| `model_name`, `weight_dtype` | Native Load Diffusion Model selection and weight precision. |
| `clip_mode` | `Single` or `Dual` native CLIP loading. |
| `clip_name_1`, `clip_name_2` | Select the text encoder(s) appropriate for the model. |
| `clip_type_single`, `clip_type_dual`, `clip_device` | Native encoder type and device options. |
| `vae_name` | Select an external VAE. |
| `lora_01`–`lora_04` | Up to four sequential LoRAs. |
| `strength_01`–`strength_04` | MODEL strength for each LoRA (existing input names). |
| `strength_clip_01`–`strength_clip_04` | Independent CLIP strength for each LoRA. |

For **MOSS Image**, use `Single` CLIP with `moss_image` (if available in your ComfyUI version) and matching files. For **FLUX.1**, use `Dual` with `flux` and matching `clip_l` and `t5xxl` encoders.

### Unified Model Loader (Checkpoint)

Choose a checkpoint in `ckpt_name`. By default, `clip_mode = Checkpoint` and `vae_mode = Checkpoint`: the node uses the CLIP and VAE returned by the built-in checkpoint loader, with **no separate encoder or VAE files required**.

| Setting | Description |
| --- | --- |
| `ckpt_name` | Native checkpoint selector. |
| `clip_mode` | `Checkpoint` (default), `Single`, or `Dual`. Select `Single`/`Dual` only when overriding the embedded CLIP. |
| `clip_name_1`, `clip_name_2` | Select external text encoder file(s) for overrides. |
| `clip_type_single`, `clip_type_dual`, `clip_device` | Native CLIP options for an external encoder. |
| `vae_mode` | `Checkpoint` (default) or `External`. |
| `vae_name` | Select an external VAE only when `vae_mode = External`. |
| `lora_01`–`lora_04` | Up to four sequential LoRAs. |
| `strength_01`–`strength_04` | MODEL strength for each LoRA (existing input names). |
| `strength_clip_01`–`strength_clip_04` | Independent CLIP strength for each LoRA. |

The optional CLIP and VAE selectors are hidden unless their override mode is enabled. External selections **replace** the corresponding component returned by the checkpoint; they do not merge it. Choose compatible encoders and VAEs for the checkpoint architecture. If a checkpoint omits a required component, select an appropriate external replacement.

### Applying LoRAs

Both nodes apply LoRAs from slot `01` to `04` using native `LoraLoader`. Each LoRA has two independent strengths: **model** affects `MODEL`, while **clip** affects `CLIP`. In the classic ComfyUI canvas they are displayed side by side below the LoRA selector, without adding four extra visible rows. Set the LoRA to `None`, or set **both** strengths to `0`, to skip the slot. Setting only one strength to `0` still applies the LoRA to the other component. LoRAs are applied **after** any optional CLIP replacement on the Checkpoint node; the VAE is unaffected.

## Implementation Notes

- **Diffusion:** `UNETLoader.load_unet`, `CLIPLoader.load_clip` or `DualCLIPLoader.load_clip`, `VAELoader.load_vae`, and up to four `LoraLoader.load_lora` calls.
- **Checkpoint:** `CheckpointLoaderSimple.load_checkpoint`, with optional `CLIPLoader.load_clip`/`DualCLIPLoader.load_clip` and `VAELoader.load_vae`, followed by up to four `LoraLoader.load_lora` calls.
- Options such as encoder types and available files come from the native loaders in the installed ComfyUI version.
- The LoRA slots use native per-slot loader instances and normal ComfyUI model management; the module does not implement its own model cache.
- Because each unified node combines multiple operations, changing one setting can re-execute its loading pipeline instead of reusing intermediate node outputs.
- The interface never forces a `setSize()` call when switching CLIP or VAE modes. Manually chosen node dimensions remain under ComfyUI's Workflow serialization.
- The paired strength controls are presentation-only Canvas widgets. The real FLOAT inputs remain native, independently serialized and passed to ComfyUI's `LoraLoader.load_lora(model, clip, name, strength_model, strength_clip)`.

## Sources

- [Load Diffusion Model (`UNETLoader`)](https://github.com/Comfy-Org/ComfyUI/blob/master/nodes.py) — Diffusion model and `weight_dtype` handling.
- [Load Checkpoint (`CheckpointLoaderSimple`)](https://github.com/Comfy-Org/ComfyUI/blob/master/nodes.py) — Native checkpoint loading with MODEL, CLIP, and VAE outputs.
- [Load CLIP / Load CLIP (Dual) (`CLIPLoader`, `DualCLIPLoader`)](https://github.com/Comfy-Org/ComfyUI/blob/master/nodes.py) — Native text encoder loading.
- [Load VAE (`VAELoader`)](https://github.com/Comfy-Org/ComfyUI/blob/master/nodes.py) — Native external VAE loading.
- [Load LoRA (`LoraLoader`)](https://github.com/Comfy-Org/ComfyUI/blob/master/nodes.py) — Native LoRA application to MODEL and CLIP.

Thanks to the **ComfyUI developers** for the underlying loading infrastructure. Unified Model Loader consolidates these capabilities into a streamlined interface without replacing their implementations.

## License

See the [VicNodes LICENSE](../../LICENSE).
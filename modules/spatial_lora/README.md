<div align="center">

# Spatial LoRA

**Regional multi-LoRA control for ComfyUI.**

![Spatial LoRA Workflow](./images/main.png)

</div>

Apply **up to three different LoRAs to selected regions of the same image**, using one node and a visual editor. Spatial LoRA works with your existing prompt, sampler, and VAE setup, for both TXT2IMG and IMG2IMG.

> **Current stable backend:** native **Z-Image Turbo (NextDiT)**. Spatial masking limits direct LoRA contributions, but does not guarantee complete identity isolation.

## Latest release

### v0.7.1
- Unified **Spatial LoRA | Multi LoRA** node with three independently configurable regions.
- Visual editor with drag, resize, snap, feather preview, and overlap warnings.
- Optional `reference_image` input to display a connected image in the editor.
- Color mask preview, individual mask outputs, and terminal diagnostics.

## WIP — Model compatibility

The `auto` setting identifies an **implemented** backend; it does not add support for other architectures automatically.

- [x] **Z-Image Turbo** — native NextDiT
- [ ] FLUX Klein
- [ ] Krea 2
- [ ] MOSS
- [ ] Qwen 2.1

## Features

- **Three regional LoRAs:** assign one LoRA and strength to each active region.
- **Spatial Editor:** draw, move, resize, and label BBoxes; adjust feather and snap; inspect overlap.
- **Reference image:** link a `Load Image` output or load an image manually inside the editor. This is a positioning guide, **not** conditioning.
- **Useful outputs:** `MODEL`, a colored `preview` image, and `mask_1`, `mask_2`, `mask_3`.
- **Diagnostics:** backend, resolution, region coverage, overlap warnings, and hook lifecycle in terminal logs. Optional `DEBUG` level through `SPATIAL_LORA_LOG_LEVEL`.

## Requirements

- A native **Z-Image Turbo NextDiT** diffusion model and compatible `.safetensors` LoRAs.
- No additional Python packages required beyond the supported ComfyUI environment.

GGUF, Nunchaku, and other model architectures are **not supported** by this stable backend. Text-encoder LoRA weights are **not applied** by Spatial LoRA.

## Quick start

![Quick start image](./images/quick-setup.png)

1. Connect **Load Diffusion Model → Spatial LoRA | Multi LoRA → Sampler**.
2. Connect `width` and `height` from the same latent-size node used for generation, or set them manually.
3. Choose up to three LoRAs and adjust their strengths (default `1.0`).
4. Click **Open Spatial Editor** to place the regions, adjust feather, and apply the changes.
5. Connect `preview` to **Preview Image** to inspect the regions, if desired.
6. For IMG2IMG, optionally connect `Load Image` to `reference_image` to display it in the editor.

Include LoRA trigger words in your prompt when required. Non-overlapping BBoxes generally help reduce identity bleed; overlap remains allowed.

## Node reference

| Field | Purpose |
| --- | --- |
| `model` | Diffusion model input. |
| `reference_image` | Optional editor-only image reference; does not condition the model. |
| `width`, `height` | Spatial canvas and mask resolution. |
| `backend` | `auto` or `zimage_nextdit` in the stable version. |
| `lora_1`–`lora_3` | LoRA file assigned to each region. |
| `strength_1`–`strength_3` | Independent LoRA strengths, default `1.0`. |
| `Open Spatial Editor` | Open the visual BBox editor. |
| `model` (output) | Model with regional LoRA application. |
| `preview` (output) | Combined color preview of the masks. |
| `mask_1`–`mask_3` (outputs) | Individual masks for inspection and debugging. |

## Examples

### Using Z-Image Turbo

<div align="center">

![Result image](./images/result.png)

</div>

The module also includes visual comparisons of regional LoRA behavior. These are illustrative examples, not a benchmark; results depend on prompt, seed, LoRA training, image composition, and denoising settings.

See the folder [Examples](./examples/) to see infographics with examples.

## Troubleshooting

| Issue | Suggested check |
| --- | --- |
| Unsupported backend | Confirm that the loaded diffusion model is native Z-Image Turbo NextDiT. |
| Wrong region placement | Match `width` and `height` to the actual latent resolution; reopen the editor after changing it. |
| LoRA has no visible effect | Check whether its region is enabled, its strength is nonzero, and any trigger word is present. |
| Identity bleed | Inspect mask overlap and feather, and compare with a fixed seed. Complete isolation is not guaranteed. |
| Editor looks outdated | Restart ComfyUI and hard-refresh your browser. |

## Sources

- [ComfyUI](https://github.com/comfyanonymous/ComfyUI) — node framework and execution environment.
- [Z-Image Turbo](https://huggingface.co/Tongyi-MAI/Z-Image-Turbo) — currently supported diffusion-model family.
- Other custom nodes used in the example Workflows belong to their respective original authors and maintainers.

## Acknowledgements

Built for the ComfyUI ecosystem. Thanks to the ComfyUI and Z-Image contributors and the maintainers of compatible workflow tools. The screenshots and demonstration examples were prepared for this project.

## License

See the [VicNodes LICENSE](../../LICENSE).
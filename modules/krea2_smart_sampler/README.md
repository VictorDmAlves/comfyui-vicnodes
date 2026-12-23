<div align="center">

# Krea 2 Smart Sampler

**Flexible sampling, quality presets, and prompt control for Krea 2 Turbo and RAW.**

![Krea 2 Smart Sampler Workflow](./images/main.png)

</div>

**Krea 2 Smart Sampler** is a VicNodes custom node for generating and refining images with Krea 2 Turbo and RAW. It combines native ComfyUI sampling, three experimental strategies, adjustable prompt adherence, and optional external sampler and sigma inputs in one node.

It supports **TXT2IMG, IMG2IMG, and second-pass refinement** without requiring a separate sampling extension for its built-in modes.

## Latest release

### 1.0.5
- Improved external SIGMAS validation, rejecting non-finite values (NaN and Inf) while preserving valid sigma schedules.
- Improved Prompt Adherence stability by preventing overlapping adjustments from interfering with temporary model patches.
- Strengthened method restoration and execution safety when multiple Prompt Adherence calls share the same model.
- Expanded regression testing for external SAMPLER/SIGMAS inputs, Prompt Adherence, and legacy Workflow migration.
- Updated the README with clearer documentation for external samplers, API preset behavior, and backward compatibility.
- Preserved all existing sampling modes, presets, parameters, and Workflow compatibility without changing the sampling algorithms.

### 1.0.4
- Added optional SAMPLER and SIGMAS inputs, allowing external samplers and sigma schedules to override internal settings.
- Reorganized the node parameters for a cleaner and more intuitive interface.
- Renamed quality_preset to preset and sampling_mode to mode.
- Added the add_noise toggle to control initial noise injection during sampling.

## Presets

| Preset | Intended model | Steps | CFG | Purpose |
| :-- | :-- | --: | --: | :-- |
| **Turbo** | Krea 2 Turbo | 8 | 1.0 | Reference settings for the distilled checkpoint |
| **Fast** | Krea 2 RAW | 25 | 4.5 | Faster RAW generations |
| **Balanced (default)** | Krea 2 RAW | 32 | 3.5 | Everyday use and second-pass experiments |
| **Quality** | Krea 2 RAW | 52 | 3.0 | Longer RAW sampling |
| **Custom** | Either | Manual | Manual | User-defined Steps and CFG |

Presets update **Steps and CFG only**. They do not load or switch checkpoints, change the sampler or scheduler, modify flow shift, or alter resolution. Editing Steps or CFG manually changes the selection to **Custom**. Fast, Balanced, and Quality are tested starting points, not guaranteed quality improvements.

> **Model selection:** Load Krea 2 Turbo upstream for the Turbo preset and Krea 2 RAW upstream for the RAW presets. Selecting Turbo does not convert a RAW checkpoint into the distilled model.

**API usage:** Preset synchronization is handled by the ComfyUI frontend. When executing a Workflow through the API, provide the desired `steps` and `cfg` values explicitly. The backend always uses the submitted numerical values rather than silently overriding them based on the selected preset.

## Inputs and controls

### Connections

| Input | Type | Description |
| :-- | :-- | :-- |
| `model` | `MODEL` | Loaded Krea 2 model, with any upstream patches or LoRAs |
| `positive` | `CONDITIONING` | Positive conditioning |
| `negative` | `CONDITIONING` | Negative conditioning |
| `latent_image` | `LATENT` | Empty or encoded latent for TXT2IMG or IMG2IMG |
| `sampler_opt` | `SAMPLER` · optional | Overrides the internal `sampler_name` selection |
| `sigmas_opt` | `SIGMAS` · optional | Uses the supplied sigma schedule instead of generating one internally |

**Output:** `samples` (`LATENT`), ready for VAE Decode or a subsequent sampling pass.

### Widgets (top to bottom)

| Parameter | Description |
| :-- | :-- |
| `seed` | Random seed for repeatable sampling |
| `control_after_generate` | Native ComfyUI seed behavior after each generation |
| `preset` | Turbo, Fast, Balanced, Quality, or Custom |
| `steps` | Number of internal sampling steps; editable with Custom |
| `cfg` | Classifier-free guidance scale |
| `sampler_name` | Internal sampler, unless a SAMPLER input is connected |
| `scheduler` | Internal sigma scheduler, unless SIGMAS are connected |
| `denoise` | Denoising strength for internally generated schedules |
| `mode` | Native Reference, Stage Weighted, Smooth Warp, or Refined Solver |
| `sigma_strength` | Intensity of experimental sigma/solver adjustments (default: `0.50`) |
| `prompt_adherence` | Enables optional text-fusion adjustment |
| `adherence_strength` | Strength of the text-fusion correction |
| `text_scale` | Scale of internal `txtmlp` output (`1.00` is neutral) |
| `add_noise` | Controls initial noise addition during sampling |

### External SAMPLER and SIGMAS

Both optional inputs take priority over their internal equivalents:

| Connected input | Behavior |
| :-- | :-- |
| **None** | Uses the selected internal sampler and internally generated sigmas |
| **SAMPLER** | Uses the external sampler instead of `sampler_name`; its settings take priority over the internal Refined Solver |
| **SIGMAS** | Uses the provided sigma sequence unchanged; internal Steps, Scheduler, Denoise, Mode, and Sigma Strength do not rebuild or reshape it |
| **Both** | Uses the external sampler with the external sigma sequence |

**External sampler note:** When only an external SAMPLER is connected, internal sigmas are generated using an Euler-based reference schedule. Some specialized samplers require their own sigma handling. For exact scheduler behavior, connect a matching SIGMAS node as well.

External SIGMAS should contain finite values in a valid sequence for the selected sampler. The node preserves the supplied tensor without sorting, rescaling, or rebuilding it.

This allows separate ComfyUI nodes, such as **KSamplerSelect**, **SamplerEulerAncestral**, or **BasicScheduler**, to provide their own sampler behavior or schedule. Noise-related options supported by an external sampler remain configured on that external node.

## Sampling modes

| Mode | Behavior | Compatibility |
| :-- | :-- | :-- |
| **Native Reference** | Uses the native ComfyUI sampling path | Selected native sampler and scheduler |
| **Stage Weighted** | Redistributes sigma positions across sampling stages | Native sampler with an internal schedule |
| **Smooth Warp** | Smoothly reshapes sigma progression while maintaining its order | Native sampler with an internal schedule |
| **Refined Solver** | Applies a bounded, history-based correction to Euler updates | Internal Euler sampler |

`Sigma Strength` ranges from `0.00` (no experimental adjustment) to `1.00` (maximum adjustment). It has no effect on Native Reference; larger values do **not** guarantee better results.

### Prompt Adherence

Prompt Adherence is an **optional, independent text-conditioning experiment**, disabled by default. `adherence_strength` controls the extra fusion correction, while `text_scale` changes the scale of the internal text representation.

It can improve adherence to a prompt, but may also change contrast, lighting, texture, or composition and increase processing time. It does not disable safety mechanisms or guarantee that every prompt will be followed. Avoid combining it with other text-fusion patches without testing compatibility.

## Compatibility and notes

- Supports **4D and 5D image latents**, including Krea 2 VAE encoded inputs for IMG2IMG and second passes.
- Preserves the loaded model's **flow shift** and latent resolution; configure those upstream.
- Uses the same sampling logic for Turbo and RAW; their presets differ in Steps and CFG.
- The **Balanced** preset can serve as a second-pass starting point when paired with a suitable Denoise value.
- Requires a compatible ComfyUI installation; GPU behavior should be checked with the chosen checkpoint and scheduler.
- This node samples images; it does not add video-model support.
- Older saved Workflows are migrated by the frontend to preserve their existing sampling values. For API-based Workflows, update legacy input names such as `quality_preset` and `sampling_mode` to `preset` and `mode`. Back up important Workflows before changing ComfyUI or frontend versions.

## Sources

- [Krea AI — Krea 2](https://github.com/krea-ai/krea-2) — model and reference inference settings.
- [ComfyUI — Krea 2 guide](https://docs.comfy.org/tutorials/image/krea/krea-2) — model setup and workflow guidance.
- [ComfyUI — native samplers](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy/samplers.py) — scheduler and sampler integration.
- [MOSS Smart Sampler](https://github.com/VictorDmAlves/comfyui-moss-smart-sampler) — earlier project that inspired the sampler design.
- [ComfyUI-Krea2-Enhancer](https://github.com/K3nt3L/ComfyUI-Krea2-Enhancer) — original inspiration for the optional Prompt Adherence implementation (MIT license).
- [MOSS Smart Sampler](../moss_smart_sampler/README.md) — VicNodes sampler project that inspired the preset system and experimental sampling strategies.

### Third-party attribution

The text-fusion adjustment draws on work originally authored by **Capitan01R** and maintained by **K3nt3L** in ComfyUI-Krea2-Enhancer. The implementation uses its own integration code; enhancement coefficients, representation layout, and update limits were adapted from the upstream project. The upstream authors retain their attribution and license rights.

## License

See the [VicNodes LICENSE](../../LICENSE).
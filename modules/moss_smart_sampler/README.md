<div align="center">

# MOSS Smart Sampler

**Native sampling and experimental sigma schedules for MOSS-Image Base, SFT, and Turbo LoRA.**

![MOSS Smart Sampler Workflow](images/main.png)

</div>

A single ComfyUI sampler node that combines native sampling with two experimental sigma-schedule strategies: **Stage Weighted** and **Smooth Warp**. Choose a ready-to-use preset or customize Steps and CFG. You can also connect external **SAMPLER** and **SIGMAS** nodes to override the corresponding built-in controls.

> **Quality notice:** Alternative sigma schedules can produce different images, not guaranteed improvements. Compare the same prompt and seed before choosing a strategy for regular use.

## Latest release

### 1.2.2
- Unlocked all native ComfyUI samplers and schedulers, replacing the previously restricted selection.
- Added dynamic sampler and scheduler lists using ComfyUI's native KSampler registry.
- Improved sigma schedule compatibility with samplers that require special penultimate sigma handling.
- Preserved all existing presets, experimental sigma modes, external inputs, and generation settings.
- Expanded regression tests to validate native sampler compatibility and schedule behavior.

### 1.2.1
- Fixed backward compatibility with older Workflows by restoring legacy widget layouts and preserving saved settings.
- Improved external SAMPLER and SIGMAS handling by skipping validation of overridden internal parameters.
- Updated all API Workflow examples to use mode instead of the deprecated sigma_strategy.
- Expanded regression testing to cover sigma calculations, preset synchronization, and Workflow compatibility.
- Updated documentation and removed unnecessary temporary files from the distribution.

### 1.2.0
- Added optional SAMPLER and SIGMAS inputs, allowing external samplers and sigma schedules to override internal settings.
- Reorganized node parameters for a cleaner and more intuitive interface.
- Renamed sigma_strategy to mode, preserving Native Reference, Stage Weighted, and Smooth Warp.
- Improved external sampling compatibility while preserving existing presets, sigma algorithms, and generation behavior.

## Features

- **Six preset choices:** Fast, Balanced, Realism, Quality, Turbo, and Custom.
- **Preset synchronization:** selecting a preset fills Steps and CFG; editing either switches to Custom while retaining the selected sigma profile.
- **Three modes:** Native Reference, Stage Weighted, and Smooth Warp.
- **Sigma Strength:** blend an experimental sigma curve toward the native schedule without adding sampling steps.
- **External inputs:** use a ComfyUI `SAMPLER` or `SIGMAS` output instead of the node's internal sampler or schedule.
- **Native integration:** inherits the MODEL's sampling shift and uses ComfyUI noise handling, latent masks, and preview callbacks.
- **MOSS-Image support:** designed for Base/SFT models, including compatible Turbo LoRAs.

## Quick start

| Use case | Preset | Steps | CFG | Sampler | Scheduler |
|---|---|---:|---:|---|---|
| Standard starting point | **Balanced** | 35 | 4.0 | `sa_solver` | `sgm_uniform` |
| Turbo LoRA starting point | **Turbo** | 8 | 1.0 | `euler` | `simple` |

Begin with `mode = Native Reference` and `denoise = 1.0`. For comparisons, keep the same prompt and seed, then try **Stage Weighted** or **Smooth Warp** with `sigma_strength` at `0.50`, `0.75`, or `1.00`.

The sampler and scheduler shown above are *suggested starting configurations*, not automatic preset changes. Preset selection updates **Steps** and **CFG** only.

### Preset defaults

| Preset | Steps | CFG |
|---|---:|---:|
| Fast | 25 | 4.0 |
| **Balanced (default)** | **35** | **4.0** |
| Realism | 40 | 4.0 |
| Quality | 50 | 4.0 |
| Turbo | 8 | 1.0 |
| Custom | User-defined | User-defined |

Changing Steps or CFG manually changes the visible preset to **Custom**, preserving the underlying sigma profile of the last selected preset (including Turbo). Older Workflows that use `0` for automatic Steps/CFG in named presets remain supported.

## External SAMPLER and SIGMAS

Both connections are optional and work independently.

| Connected input | What takes priority |
|---|---|
| `sampler` (`SAMPLER`) | Uses the connected sampler instead of `sampler_name`. |
| `sigmas` (`SIGMAS`) | Uses the connected schedule directly; its length determines the effective step count. |

When **external SIGMAS** are connected, the internal **Steps, Scheduler, Denoise, Mode, Sigma Strength, and Refinement Bias** no longer modify the schedule. The preset also no longer selects the schedule, although its CFG setting still applies. **CFG, Seed, and Add Noise remain active**; the external `SAMPLER` input, if present, is still respected.

External SIGMAS are expected to form a valid, non-increasing schedule. This input bypasses the node's Stage Weighted and Smooth Warp transformations.

## Controls

| Control | Description |
|---|---|
| `model` | MOSS-Image MODEL, with any applicable LoRA already loaded. Uses its existing sampling configuration. |
| `positive` / `negative` | ComfyUI conditioning inputs; negative guidance generally has no effect at CFG 1.0. |
| `latent_image` | Empty or encoded LATENT, including size, batch, and optional mask metadata. |
| `seed` | Seed used to prepare starting noise when `add_noise` is enabled. |
| `preset` | Selects preset Steps/CFG or Custom values. |
| `steps` | Number of sampling steps for internally generated SIGMAS. |
| `cfg` | Guidance strength; remains active with an external sampler or SIGMAS. |
| `sampler_name` | Internal choice: `euler`, `er_sde`, or `sa_solver`. |
| `scheduler` | Internal native sigma scheduler: `simple`, `sgm_uniform`, or `beta`. |
| `denoise` | `1.0` uses the full internal schedule; lower values use a partial schedule; `0.0` returns the input latent unchanged **when no external SIGMAS are connected**. |
| `mode` | `Native Reference`, `Stage Weighted`, or `Smooth Warp`. |
| `sigma_strength` | From `0.0` (native) to `1.0` (full experimental curve); ignored in Native Reference mode. |
| `refinement_bias` | From `-1.0` to `+1.0`; shifts the emphasis of an experimental curve. Default: `0.0`. |
| `add_noise` | `true`: seed-based noise; `false`: zero starting noise. |
| `sampler` *(optional input)* | Accepts an external `SAMPLER`, overriding `sampler_name`. |
| `sigmas` *(optional input)* | Accepts external `SIGMAS`, overriding internal schedule controls. |
| **Output** | `LATENT` |

## Sigma modes

**Native Reference** uses the selected ComfyUI scheduler's sigma values without redistribution. **Stage Weighted** redistributes evaluation positions across three sampling stages. **Smooth Warp** changes evaluation positions along a smooth, monotonic curve. Both experimental methods are derived from the model's native sigma schedule rather than computing a new flow shift.

For an experimental mode, Sigma Strength uses a linear blend of sigma values:

```python
sigma_out = native_sigmas + sigma_strength * (candidate_sigmas - native_sigmas)
```

At `0.0`, the result matches the native schedule; at `1.0`, it uses the selected experimental schedule. Intermediate values interpolate the sigma values, **not** the generated image pixels. `refinement_bias = 0.0` keeps the original experimental curve. None of these modes is applied to external SIGMAS.

## Example Workflows

The module includes example API Workflows for common configurations:

- [Standard](examples/api_standard.json)
- [Turbo — Native Reference](examples/api_turbo_native.json)
- [Turbo — Stage Weighted](examples/api_turbo_stage_weighted.json)
- [Turbo — Smooth Warp](examples/api_turbo_smooth_warp.json)

## Acknowledgements

- **ComfyUI** and its contributors for native sampling, scheduler APIs, and MOSS-Image support.
- **MOSS-Image** developers for the model architecture and weights.
- **Martin Rizzo's [ComfyUI-ZImagePowerNodes](https://github.com/martin-rizzo/ComfyUI-ZImagePowerNodes)** for inspiring exploration of multi-stage schedules. This plugin does not copy Z-Sampler sigmas or require ZImagePowerNodes.

## Sources

- **[MOSS-Image — Official Repository](https://github.com/OpenMOSS/MOSS-Image)** — Model architecture and recommended sampling configurations.
- **[MOSS-Image Technical Report](https://arxiv.org/abs/2610.23374)** — Technical background on the MOSS-Image model.
- **[ComfyUI — Native Samplers](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy/samplers.py)** — Native sampling algorithms and sigma scheduling.
- **[ComfyUI — Custom Sampling Nodes](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_extras/nodes_custom_sampler.py)** — Reference for custom samplers and external sigma schedules.
- **[Elucidating the Design Space of Diffusion-Based Generative Models](https://arxiv.org/abs/2206.00364)** — Research background on diffusion sampling and noise schedules.

**Stage Weighted** and **Smooth Warp** are experimental sigma scheduling strategies specific to this project, not direct implementations of the cited papers.

## License

See the [VicNodes LICENSE](../../LICENSE).
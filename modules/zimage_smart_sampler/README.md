<div align="center">

# Z-Image Smart Sampler

**Multi-stage sampling, adaptive refinement, and controlled creativity for Z-Image Turbo.**

![Z-Image Smart Sampler Workflow](./images/main.png)

</div>

**Z-Image Smart Sampler** is an all-in-one sampler designed for Z-Image Turbo. It builds on Martin Rizzo's three-stage Bravo sampling strategy and adds dedicated modes for step redistribution, sigma remapping, IMG2IMG refinement, and creative latent transformations.

## Latest release

### 1.0.1
- Improved backend parameter validation and external SIGMAS handling.
- Added defensive batch index validation and interruption checks during noise generation.
- Improved mask device compatibility and modern LATENT metadata handling.
- Hardened legacy Workflow migration and preset callbacks.
- Added numerical stability checks to Turbo Creativity.
- Reduced verbose sampling logs during batch generation and experiments.
- Preserved all sampling algorithms, presets, node identifiers, widget order, and existing creativity options.

### 1.0
- Initial commit.

## Workflow

Connect `model` (MODEL), `positive` and `negative` (CONDITIONING), and `latent_image` (LATENT). Connect the LATENT output to VAE Decode or to the next sampling stage.

**TXT2IMG**

```text
Model + Conditioning + Empty Latent
                │
       Z-Image Smart Sampler
                │
             VAE Decode
```

**IMG2IMG / Second Pass**

```text
First Pass → VAE Decode → Image Upscale → VAE Encode
                                               │
                               Z-Image Smart Sampler
                               (Adaptive Refinement)
                                               │
                                            VAE Decode
```

Use the same model and conditioning for both passes when the goal is to refine an existing image. The second pass accepts any compatible encoded image latent; image upscaling is optional. No SeedVR2 pass is required.

## Sampling modes

| Mode | Purpose | Behavior |
| --- | --- | --- |
| **Bravo Reference** | Original sampling reference | Three-stage Bravo sigma schedule with initial noise calibration and refinement re-noising. |
| **Native Reference** | Native ComfyUI baseline | Uses the selected native scheduler and denoise in a single sampling call, without Bravo modifications. |
| **Stage Weighted** | TXT2IMG detail allocation | Redistributes steps between Details and Refinement without changing the Composition stage or full-denoise step budget. |
| **Smooth Warp** | TXT2IMG sigma distribution | Remaps intermediate sigmas while preserving the original stage allocation and endpoints. |
| **Adaptive Refinement** | IMG2IMG / second pass | Builds a partial-denoise recovery curve followed by optional low-sigma micro-refinement. |

### Three-stage sampling

Bravo Reference, Stage Weighted, and Smooth Warp share the same multi-stage engine:

| Stage | Role | Balanced (9 steps) |
| --- | --- | ---: |
| Composition | Initial structure and framing | 1 |
| Details | Main denoising and detail formation | 5 |
| Refinement | Final re-noising and refinement | 3 |

The default noise calibration adds one sampling interval before the main stages. The requested step count refers to sampling intervals, not necessarily model evaluations. Partial-denoise Bravo schedules may use fewer intervals.

With Stage Weighted, `refinement_bias` determines which stage receives more steps. At 9 steps and strength 1.0, bias -0.5 gives 1/6/2, while +0.5 gives 1/3/5. Smooth Warp instead changes the distribution of sigmas inside the existing stages. A strength of 0 restores the Bravo schedule in both modes.

### Adaptive Refinement

Designed for an encoded image latent rather than an empty latent. At 8 steps, denoise 0.30, strength 1.0, and bias 0.0, the default allocation is 6 recovery steps and 2 micro-refinement steps. The second stage adds fresh noise at a lower sigma, aiming to refine textures without excessive changes to the source composition.

The recovery starts at `min(0.991, sqrt(denoise))`; the optional micro-refinement begins at `min(0.25, 0.35 * initial_sigma * sigma_strength)`. Both segments descend to zero. The total interval budget is preserved. These are model-specific heuristics, not equivalent to the native ComfyUI denoise mapping.

At full denoise (>= 0.999), Adaptive Refinement falls back to Bravo Reference. At zero denoise the input passes through unchanged, unless external SIGMAS are connected. Strength 0 uses one linear recovery segment; reinjection 0 or `add_noise=false` disables micro-refinement and reallocates its steps to recovery.

## Presets

| Preset | Steps | CFG | Denoise | Mode |
| --- | ---: | ---: | ---: | --- |
| Fast | 6 | 1.0 | 1.00 | Bravo Reference |
| **Balanced (default)** | 9 | 1.0 | 1.00 | Bravo Reference |
| Quality | 10 | 1.0 | 1.00 | Bravo Reference |
| Refinement | 8 | 1.0 | 0.30 | Adaptive Refinement |
| Custom | Manual | Manual | Manual | Manual |

All presets select Euler and Simple. Changing a preset-managed field switches to Custom automatically. Presets do not reset advanced controls or creativity; the backend always honors the actual widget values.

## Recommended Settings

These are my preferred starting points based on the development experiments. They are recommendations, not additional built-in presets.

| Parameter | TXT2IMG | Creative TXT2IMG | IMG2IMG / Second Pass | Original Reference |
| --- | --- | --- | --- | --- |
| `mode` | **Smooth Warp** | **Smooth Warp** | **Adaptive Refinement** | **Bravo Reference** |
| `steps` | 9 | 9 | 8 | 9 |
| `cfg` | 1.0 | 1.0 | 1.0 | 1.0 |
| `sampler_name` | euler | euler | euler | euler |
| `scheduler` | simple | simple | simple | simple |
| `denoise` | 1.00 | 1.00 | 0.30 | 1.00 |
| `initial_sample_size` | full_size | full_size | full_size | full_size |
| `sigma_strength` | 1.0 | 1.0 | 1.0 | 1.0 |
| `refinement_bias` | 0.0 | 0.0 | 0.0 | 0.0 |
| `noise_reinjection` | 1.0 | 1.0 | 1.0 | 1.0 |
| `intensity` | 0.0 | 0.0 | 0.0 | 0.0 |
| `intensity_bias` | 0.0 | 0.0 | 0.0 | 0.0 |
| `add_noise` | true | true | true | true |
| `turbo_creativity` | off | controlled (1-step) | off | off |

**Alternative TXT2IMG:** Stage Weighted at 9 steps, strength 1.0, and bias +0.5 is also a good starting point. For a more conservative second pass, try denoise 0.25–0.30 or reduce `noise_reinjection` to 0.5.

The scheduler selector is only used by Native Reference. The initial sample size and intensity controls are not used by partial-denoise Adaptive Refinement. Keep all conditioning, LoRAs, model settings, and seed values fixed when comparing modes.

## Turbo Creativity

An optional latent transformation inspired by Z-Sampler Turbo v2. The Composition stage is completed at sigma zero, then anchored latent fragments are cropped, resized, combined, and normalized before Details. Refined variants add sampling intervals to restore coherence.

| Option | Scrambling blend | Extra coherence steps |
| --- | ---: | ---: |
| off (default) | 0% | 0 |
| scrambled | 100% | 0 |
| refined (1-step) | 100% | 1 |
| refined (2-steps) | 100% | 2 |
| controlled (1-step) | 50% | 1 |

**Controlled** blends the original composition latent with its scrambled counterpart, matches the original channel statistics, and performs one coherence step. It is intended to explore alternative framing and composition with a less aggressive transformation.

Creativity is supported by Bravo Reference, Stage Weighted, and Smooth Warp at full denoise (>= 0.999). It is automatically bypassed for partial denoise, masks, `add_noise=false`, Native Reference, Adaptive Refinement, and external SIGMAS. Scrambling can introduce unwanted elements or duplicates. Leave it off for reference comparisons and second passes.

## Parameters

| Parameter | Default | Description |
| --- | --- | --- |
| `seed` | 0 | Sampling seed; uses ComfyUI's native control after generate. |
| `preset` | Balanced | Applies the main sampling settings; manual changes to managed fields select Custom. |
| `steps` | 9 | Main sampling intervals (3–20); calibration and creativity can add intervals. |
| `cfg` | 1.0 | Classifier-free guidance. CFG 1.0 is recommended for Turbo. |
| `sampler_name` | euler | Sampler used across stages unless an external SAMPLER is connected. |
| `scheduler` | simple | Native Reference schedule selector. Custom modes build their own sigmas. |
| `denoise` | 1.00 | Full generation or partial-denoise sampling (0–1). |
| `initial_sample_size` | full_size | Initial noise calibration at full resolution, 512px, or 256px; does not change output size. |
| `mode` | Bravo Reference | Selects the sampling strategy. |
| `sigma_strength` | 1.00 | Controls Stage Weighted step transfer, Smooth Warp curve blending, or Adaptive Refinement shaping. Ignored by Bravo and Native. |
| `refinement_bias` | 0.00 | Range -1 to +1; negative favors details/recovery or higher sigmas; positive favors refinement or lower sigmas. |
| `noise_reinjection` | 1.00 | Inter-stage noise amplitude (0–2). In Adaptive Refinement, zero disables the second stage. |
| `intensity` | 0.00 | Initial Bravo-family noise amplitude adjustment (-1 to +1). |
| `intensity_bias` | 0.00 | Initial Bravo-family noise calibration bias (-1 to +1). |
| `add_noise` | true | Enables explicit initial and inter-stage noise. Stochastic samplers may still generate internal noise. |
| `turbo_creativity` | off | Optional composition scrambling and coherence refinement. |

**Optional inputs:** `sampler` (SAMPLER) overrides the sampler selector for every stage. `sigmas` (SIGMAS) overrides internal mode, steps, scheduler, and denoise, using a single native sampling call without creativity. External sigmas must be finite, nonnegative, and strictly descending, with at least two values. Repeated sigma values are rejected.

## Experiments

The comparisons below were conducted using [Experiment Studio](../experiment_studio) and Z-Image Turbo INT8 ConvRot (with a custom character LoRA). Each group used a fixed seed and shared settings, with the specified experiment axes varied. These are visual observations from a limited set of controlled tests, not a general benchmark.

### 1. TXT2IMG — Smart sampling modes

**896 × 1152 | 9 steps | CFG 1.0 | Euler | denoise 1.0 | seed 123456789**

![14 runs comparison](./images/14runs.png)

The comparison contains 14 runs. Stage Weighted and Smooth Warp preserved the broad composition of Bravo Reference while making visible changes to detail and texture. Native Reference and the preliminary Adaptive Refinement implementation produced larger composition changes.

My preferred runs were **R005 — Stage Weighted (strength 1.0, bias +0.5)** and **R009 — Smooth Warp (strength 1.0, bias 0.0)**.

### 2. IMG2IMG — Adaptive Refinement

**1248 × 1608 | 8 steps | CFG 1.0 | Euler | seed 40 | 4xNomosUniDAT2_box**

![Stage Weighted source — denoise comparison](./images/refinement_stage_weighted.png)

![Smooth Warp source — denoise comparison](./images/refinement_smooth_warp.png)

The preferred first-pass images from R005 and R009 were upscaled, encoded, and sampled again with denoise values of 0.25, 0.30, and 0.35. No SeedVR2 pass was used. Composition remained visually consistent across the three settings; 0.30 was my preferred balance of texture and definition.

### 3. IMG2IMG — Noise reinjection

**1248 × 1608 | 8 steps | CFG 1.0 | Euler | denoise 0.30 | seed 123456789**

![Native, Bravo, and Adaptive Refinement comparison](./images/reinjection.png)

Native Reference and Adaptive Refinement without reinjection retained a more pronounced texture. Bravo Reference appeared noticeably softer in this particular test. Adaptive Refinement at reinjection 0.5 and 1.0 offered a preferred balance between texture and finish. The default `noise_reinjection` value is 1.0. Selecting the Refinement preset does not reset this advanced control.

The same denoise value does not imply identical initial sigmas or an identical effective transformation across modes. This test does not establish that Adaptive Refinement is universally better than native sampling.

### 4. TXT2IMG — Turbo Creativity

**896 × 1152 | 9 steps | CFG 1.0 | Euler | denoise 1.0 | seed 123456789**

![Turbo Creativity comparison](./images/creativity.png)

All five options were compared using Smooth Warp at strength 1.0 and bias 0.0. Full scrambling produced the most dramatic change and introduced an additional subject in this example. The refined variants restored a more coherent composition, while Controlled produced my preferred creative result with a different viewpoint and fewer unwanted changes. The default remains off.

## Technical Notes

- Built on ComfyUI's native sampling APIs and PyTorch; no extra Python dependencies.
- Euler is the primary validated sampler for the custom multi-stage modes. Other native or external samplers may behave differently with custom sigma schedules, stage transitions, and noise reinjection.
- Uses the same Bravo engine for Stage Weighted and Smooth Warp. The first composition boundary changes only when supported creativity is enabled.
- At CFG 1.0, Bravo-family modes mirror the upstream positive-as-negative conditioning behavior. Native and partial-denoise Adaptive Refinement preserve the supplied negative conditioning (when provided).
- No AuraFlow shift override is applied. Keep model sampling settings identical for comparisons.
- Calibration is separate from output resolution; full_size is the default. At intensity 0, intensity_bias -0.30 disables the calibration probe.
- Retains latent metadata and batch indices. Mask handling is implemented, but real-world inpainting and larger batches require further testing.
- Optimized for Z-Image Turbo; Z-Image Base has not been validated. General-purpose frequency-specific noise injection and per-stage prompt inputs are not included.
- Designed for 4D image latents `[B, C, H, W]`. Video latents and other non-image latent formats are not supported.
- Batch indices must be nonnegative integers. Exceptionally large indices are rejected to prevent excessive sequential noise generation.
- Turbo Creativity validates latent values to prevent non-finite results from propagating through the scrambling process.

## Sources

- [Martin Rizzo — ComfyUI-ZImagePowerNodes](https://github.com/martin-rizzo/ComfyUI-ZImagePowerNodes) — original three-stage sampling and creativity concepts (MIT).
- [Z-Sampler Turbo core](https://github.com/martin-rizzo/ComfyUI-ZImagePowerNodes/blob/master/nodes/core/zsampler_turbo_core.py) — Bravo schedules and stage transitions.
- [Core helpers](https://github.com/martin-rizzo/ComfyUI-ZImagePowerNodes/blob/master/nodes/core/zsampler_turbo_corehelp.py) — noise calibration and latent scrambling.
- [Z-Sampler Turbo v2 Extended](https://github.com/martin-rizzo/ComfyUI-ZImagePowerNodes/blob/master/nodes/zsampler_turbo_2.py) — reference behavior and controls.
- [ComfyUI — sampling API](https://github.com/comfyanonymous/ComfyUI/blob/master/comfy/sample.py)
- [VicNodes — Experiment Studio](../experiment_studio/) — comparison Workflows and experiment exports.

Thanks to Martin Rizzo for the original sampling strategy and the work behind Z-Image Power Nodes. The Bravo reference and creativity paths adapt that work; Stage Weighted, Smooth Warp, Adaptive Refinement, and Controlled are VicNodes extensions.

## License

See the [VicNodes LICENSE](../../LICENSE) and [third-party MIT notices](./THIRD_PARTY_NOTICES.txt) for the adapted Z-Image Power Nodes code.
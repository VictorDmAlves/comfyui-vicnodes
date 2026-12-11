<div align="center">

# Ideogram 4.6 Smart Sampler

**Native sampling, flexible sigma schedules, and reference attention control in a single node.**

![Ideogram 4.6 Smart Sampler Workflow](./images/main.png)

</div>

A compact alternative to the Random Noise, Basic Guider, KSampler Select, Ideogram 4 Scheduler and SamplerCustomAdvanced chain. Use the native settings for a faithful baseline, or explore the Smart profiles without increasing the number of sampling intervals.

Requires a ComfyUI build with native Ideogram 4.6 support.

## Latest release

### 1.0
- Initial commit.

## Suggested Settings

These are practical starting points selected from our [Experiment Studio](../experiment_studio) tests, not universal quality rankings. Start with Native if you are unsure, and keep the same seed when comparing alternatives.

### First Pass

| Use case | Mode | Sigma strength | Sampler | Steps |
|---|---|---:|---|---:|
| General-purpose / native baseline | Native | Ignored | Euler | 12 |
| Fast generation | Native | Ignored | Euler | 8 |
| Photorealistic generation | Stage Weighted | 0.75 | Euler | 12 |
| Alternative photography | Stage Weighted | 0.75 | Euler Ancestral | 12 |
| Spatial composition / BBoxes | Composition Focus | 0.50–0.75 | Euler | 12 |
| Typography & graphic design | Typography Focus | 0.75 | Euler | 12 |
| Multi-reference / pose transfer | Composition Focus | 0.50 | Euler Ancestral | 12 |
| Creative variation | Smooth Warp | 0.75 | Euler | 12 |

For all rows: `scheduler = ideogram_4.6`, `cfg = 1.0`, `denoise = 1.0`, `mu = 1.25`, `std = 2.25`, `alpha = 0.25`, `add_noise = enable`, and `reference_mode = Native`. Use Custom when setting individual values.

**Photography:** Euler Ancestral is a personal preference for some images; Euler is the safe native default. Eight steps are a useful speed-oriented option. Sixteen steps are available for exploration, but did not consistently improve quality.

**Typography:** Typography Focus can produce appealing editorial layouts and clean symbols, but it does not guarantee accurate spelling. Compare against Native or Stage Weighted if text fidelity matters. Specify exact wording in the structured prompt; avoid ambiguous descriptions that the model may render literally. BBoxes and reference conditioning are created upstream, not inside this sampler.

**Multi-reference:** start with Composition Focus and native reference attention. Changing both sigma and reference profiles at once did not consistently improve results. The seed can strongly affect pose, expression and instruction adherence. ER SDE at 8 steps was also promising in one pose-transfer test.

### Second Pass / Upscale

| Parameter | Suggested starting point | Alternative |
|---|---|---|
| Mode | Native | Native |
| Sampler | Euler | Euler |
| Steps | 6 | 4 (fast) or 8 |
| Scheduler | ideogram_4.6 | Same |
| Denoise | 0.30 | 0.20 for more preservation; 0.40 for greater change |
| CFG | 1.0 | Same |
| Mu / Std / Alpha | 1.25 / 2.25 / 0.25 | Same |
| Reference mode | Native | Native |
| Add noise | enable | Same |

Use the original output latent directly, or decode, upscale and VAE Encode again before the second sampler. Keep conditioning consistent with the intended result. Our final second-pass tests used 4xNomosUniDAT2_box, Euler, denoise 0.30 and a fixed second-pass seed of 25. Six steps are a practical compromise, not a measured speed or quality optimum. A second pass may reinterpret details, including lettering; skip it if the first pass already meets your needs.

## Features

- Native Basic Guider behavior at CFG 1; optional negative conditioning for experimental CFG values other than 1.
- Native Ideogram scheduler with automatic resolution detection from a 128-channel, 16× spatially compressed latent.
- Standard ComfyUI samplers and schedulers, plus independent external SAMPLER and SIGMAS inputs.
- Native noise, preview, mask and batch-index handling through SamplerCustomAdvanced.
- Four Smart sigma profiles and independent, optional experimental Reference Scheduling.
- Passes structured conditioning through unchanged, including BBoxes and multiple reference latents.
- Exact effective `used_sigmas` output for inspection or reuse.

## Usage

| Input | Purpose |
|---|---|
| model | Ideogram 4.6 MODEL. |
| positive | Encoded positive conditioning; includes reference conditioning when applicable. |
| latent_image | Empty Flux 2 Latent or compatible VAE-encoded latent. |
| negative (optional) | Required only for CFG other than 1. |
| sampler (optional) | External SAMPLER overrides sampler_name. |
| sigmas (optional) | External SIGMAS override internal scheduler, denoise slicing and Smart sigma profiles. |

For reference editing, feed the native reference-conditioning chain into `positive` and use an appropriate output latent. For traditional img2img, encode the source image and lower denoise. For BBoxes, use the structured prompt builder upstream, then encode the prompt. The sampler does not create or edit bounding boxes.

| Output | Purpose |
|---|---|
| output | Sampled LATENT. |
| denoised_output | Native denoised LATENT from SamplerCustomAdvanced. |
| used_sigmas | Copy of the exact schedule supplied to the sampler. |

## Parameters

| Parameter | Default | Purpose |
|---|---|---|
| seed | 0 | Initial noise seed; supports control after generate. |
| preset | Native 12 | UI shortcut for starting settings. |
| steps | 12 | Number of sampling intervals. |
| cfg | 1.0 | Native guidance; other values require negative conditioning. |
| sampler_name | euler | Internal ComfyUI sampler. |
| scheduler | ideogram_4.6 | Internal noise schedule. |
| denoise | 1.0 | Controls the selected tail of the expanded internal schedule; zero passes through the latent. |
| mu | 1.25 | Native scheduler shift. |
| std | 2.25 | Native scheduler distribution. |
| alpha | 0.25 | Resolution adaptation. |
| add_noise | enable | Select random noise or empty noise. |
| mode | Native | Smart sigma profile. |
| sigma_strength | 0.50 | Blend amount from 0 (native curve) to 1 (full profile). |
| reference_mode | Native | Optional experimental reference attention profile. |
| reference_strength | 0.50 | Attenuation depth, not a direct reference image weight. |

### Presets

| Preset | Steps | Description |
|---|---:|---|
| Native 12 | 12 | Official-style baseline, Euler, CFG 1. |
| Fast 8 | 8 | Reduced interval count. |
| Extended 16 | 16 | Longer schedule for experimentation. |
| Custom | Manual | Explicit settings. |

Presets apply the baseline sampler, scheduler, CFG, Mu, Std, Alpha, sigma mode and strength. They do not reset seed, denoise, noise or reference controls. Explicit widget/API values always determine execution; presets are not backend overrides. The legacy Quality 20 preset has been retired; 20 steps remain available manually.

## Smart Sigma Profiles

| Mode | Description |
|---|---|
| Native | Original internal schedule without Smart remapping. |
| Stage Weighted | Reallocates intervals to the early and late thirds of the original step-index trajectory. |
| Smooth Warp | Smooth sinusoidal remapping favoring the later trajectory; useful for exploring alternative compositions. |
| Composition Focus | Smooth remapping favoring the earlier trajectory; a candidate for spatial arrangement and pose transfer. |
| Typography Focus | Piecewise-linear remapping favoring the middle-to-late trajectory; a candidate for editorial layouts and graphic elements. |

The four profiles interpolate in original step-index space after internal denoise slicing. They preserve endpoints, interval count and non-increasing sigma order. They do not inspect or modify text tokens, BBoxes or reference attention. No extra model evaluations are requested by the remapping itself; different samplers may use different numbers of model evaluations per step.

The Ideogram scheduler adapts its effective shift to the output area: `effective_mu = mu + alpha * ln(width * height / 512^2)`. At fixed resolution, Mu and Alpha are related. Start with native parameters before experimenting.

## Reference Scheduling (Experimental)

This control is independent of sigma remapping. Native is recommended for normal use. The other profiles use a scoped attention override on a cloned model and apply a logit bias to the reference key columns, without changing model weights or reference latents. All references share one factor.

| Reference mode | Behavior |
|---|---|
| Native | Original attention path. |
| Attention Baseline | PyTorch SDPA without bias; diagnostic comparison. |
| Constant | Uniform reference attenuation throughout sampling. |
| Early Focus | Native reference weight early, increasing attenuation toward the end. |
| Late Focus | Early attenuation, returning to native reference weight late. |
| Balanced | Attenuates early and late, preserves native weighting in the middle. |

Try Early Focus at 0.50 for a conservative alternative, or Balanced at 0.25–0.50 for pose/composition variation. Higher `reference_strength` means greater attenuation, not stronger reference influence. At strength zero the active profiles bypass the override. Active reference scheduling requires CFG 1 and the native reference-capable Ideogram 4.6 transformer. It bypasses when no references are present and may conflict with other attention overrides. The SDPA path can change numerical output, speed and VRAM use. Runtime costs were not measured systematically. No per-image reference balancing is provided.

## Experiment Notes

- Stage Weighted was a useful conservative alternative to Native; Smooth Warp produced more visible composition changes in the tested examples.
- Composition Focus was a promising pose-transfer option. Combining it with Balanced reference attention was not consistently beneficial.
- Typography Focus produced attractive layouts, but did not consistently improve exact lettering.
- Euler and Euler Ancestral were preferred in several first-pass comparisons; 8 steps were often usable and 16 did not consistently improve results.
- In the final 24 second-pass runs, Native and Adaptive Refinement were visually very close at matched step counts. Mean absolute RGB differences ranged from 0.227 to 0.690 on the 0–255 scale; this measures change, not quality. Adaptive Refinement was retired from final build. No systematic timing or VRAM benchmark was performed. The standalone first-pass image for the photography case used a different seed than the actual first pass in the second-pass runs; comparisons within the latter remain matched. No separately exported pre-sampling upscale was available for isolating the upscaler's contribution.

## Sources

- [ComfyUI native Ideogram 4.6 support](https://github.com/Comfy-Org/ComfyUI/pull/18322)
- [Ideogram 4.6 official repository](https://github.com/ideogram-oss/ideogram4.6)
- [Ideogram scheduler implementation](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_extras/nodes_ideogram4.py)
- [Native custom sampler and BasicScheduler](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_extras/nodes_custom_sampler.py)
- [ComfyUI latent formats](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy/latent_formats.py)
- [ComfyUI Ideogram transformer and reference token layout](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy/ldm/ideogram4/model.py)
- [ComfyUI attention dispatch and SDPA](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy/ldm/modules/attention.py)
- [ComfyUI scoped wrapper API](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy/patcher_extension.py)
- [ComfyUI sampling and sigma metadata](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy/samplers.py)

## License

See the [VicNodes LICENSE](../../LICENSE).
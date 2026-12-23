<div align="center">

# Hybrid Sampler

**KSampler simplicity with the flexibility of SamplerCustomAdvanced.**

![Hybrid Sampler Workflow](./images/main.png)

</div>

Hybrid Sampler combines standard sampling controls and optional advanced overrides in a single node. Use it like a KSampler, or connect native `SIGMAS`, `SAMPLER`, `GUIDER`, and `NOISE` components when a Workflow needs more control.

## Latest release

### 1.1
- Fixed the precedence of empty external SIGMAs.

### 1.0
- Initial commit.

## Node

**Hybrid Sampler**  
Category: `VicNodes/Hybrid Sampler`

### Standard inputs

| Input | Type | Description |
| --- | --- | --- |
| `model` | `MODEL` | Model used by the internal guider and sigma scheduler. |
| `positive` | `CONDITIONING` | Positive conditioning for the internal guider. |
| `negative` | `CONDITIONING` | Negative conditioning for the internal guider. |
| `latent_image` | `LATENT` | Latent samples to process. |

### Internal controls

| Control | Default | Description |
| --- | --- | --- |
| `seed` | `0` | Seed for the internal noise generator; supports ComfyUI's native **control after generate** options. |
| `steps` | `20` | Sampling steps when sigmas are calculated internally. |
| `cfg` | `1.0` | Guidance scale for the internal CFG guider. |
| `sampler_name` | ComfyUI default | Native sampler selection. |
| `scheduler` | ComfyUI default | Native scheduler used to calculate sigmas. |
| `denoise` | `1.0` | Denoising strength for the internal sigma schedule. |

### Optional overrides

Connected overrides take precedence over the corresponding internal controls.

| Input | Type | Behavior |
| --- | --- | --- |
| `sigmas` | `SIGMAS` | Uses an external sigma schedule instead of internal `steps`, `scheduler`, and `denoise`. |
| `sampler` | `SAMPLER` | Uses an external sampler instead of `sampler_name`. |
| `guider` | `GUIDER` | Uses external guidance, including its own model, conditioning, and CFG behavior. |
| `noise` | `NOISE` | Uses an external noise generator instead of the internal seed-based generator. |

**Important:** When using an external `guider`, the required `model` input is still used to calculate sigmas if `sigmas` is not connected. If the guider uses a different model, supply a compatible external sigma schedule.

### Outputs

| Output | Type | Description |
| --- | --- | --- |
| `output` | `LATENT` | Sampled latent result. |
| `denoised_output` | `LATENT` | Denoised latent estimate when available; otherwise returns the sampled latent. |

## Native preview

Hybrid Sampler uses ComfyUI's native sampling-preview callback. Set **Preview method** to `auto` to view the in-progress latent preview when supported by your model and ComfyUI installation.

The preview is an approximate visualization during sampling, not an additional `IMAGE` output. Connect a **VAE Decode** node to obtain the final decoded image, as shown above.

## Common Workflows

- **Standard generation:** Connect `model`, `positive`, `negative`, and `latent_image`; configure sampling directly in the node.
- **Custom sigmas:** Connect `ManualSigmas` or `BasicScheduler` to `sigmas` to replace the internal schedule.
- **Custom sampler:** Connect a compatible `SAMPLER` node to `sampler`.
- **Custom guidance or noise:** Connect compatible `GUIDER` or `NOISE` nodes only when needed.
- **Masked sampling:** When `latent_image` contains a `noise_mask`, the node passes it to ComfyUI's native sampling system. Masks must be provided by an upstream node.

## Notes

- Sampling uses ComfyUI's native components rather than introducing a new sampling algorithm.
- With external `sigmas`, the sigma sequence determines the number of sampling steps, regardless of the `steps` widget.
- An internal `denoise` value of `0` returns the input latent without sampling. External sigmas take precedence over this setting.
- An external `NOISE` object must provide the native `seed` and `generate_noise(latent)` interface.
- No additional frontend extension or module-specific Settings are required.

## Sources

- [ComfyUI — custom sampling nodes](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_extras/nodes_custom_sampler.py) — `SamplerCustomAdvanced`, `BasicScheduler`, samplers, and guiders.
- [ComfyUI — sampler implementation](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy/samplers.py) — sampler selection and sigma calculations.
- [ComfyUI — sampling utilities](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy/sample.py) — native noise preparation.
- [ComfyUI — latent preview](https://github.com/Comfy-Org/ComfyUI/blob/master/latent_preview.py) — preview callback during sampling.

## License

See the [VicNodes LICENSE](../../LICENSE).
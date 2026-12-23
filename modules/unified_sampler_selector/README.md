<div align="center">

# Unified Sampler Selector

**Native custom samplers. One dynamic interface.**

![Unified Sampler Selector Workflow](./images/main.png)

</div>

Unified Sampler Selector consolidates native ComfyUI custom sampler settings into a single node. It returns a standard `SAMPLER` object and delegates sampler creation to the original ComfyUI factories. No sampling algorithms are modified.

## Latest release

### 1.0.1
- Hardened numeric and JSON settings validation, including oversized and malformed inputs.
- Added early input validation and clearer diagnostics for unavailable native sampler factories.
- Improved SA-Solver model resolution error handling without requiring a MODEL input.
- Improved legacy sampler migration and added warnings when unavailable samplers are replaced.
- Removed unused sampler metadata and verified backend/frontend specification consistency.
- Preserved native defaults, independent sampler settings, smart resizing, and existing Workflow compatibility.
- Expanded regression testing for sampler switching, parameter persistence, and input validation.

### 1.0
- Initial commit.

## Features

- Supports 11 dedicated native custom sampler families, filtered according to the installed ComfyUI version.
- Displays the relevant controls for supported custom sampler families.
- Stores independent parameter values for each sampler, per node instance, in the Workflow. Switching samplers restores that instance's previous settings; a newly added node starts with native defaults.
- Restores only the selected sampler's settings with **Reset to Defaults**.
- Preserves the current width and height when changing samplers. The node grows vertically only if more space is needed; it never automatically shrinks on a sampler change.
- No `MODEL` input: SA-Solver resolves the actual model at sampling time.
- Uses native ComfyUI sampler implementations without additional dependencies.

## Usage

1. Add **Unified Sampler Selector** from `VicNodes/Sampling`.
2. Select a sampler and adjust its available parameters.
3. Connect `SAMPLER` to a compatible consumer such as `SamplerCustom`, `SamplerCustomAdvanced`, or `Hybrid Sampler` with an external sampler input.

The node configures the sampler only; it does not replace the scheduler, seed, CFG, denoise or the initial noise generator.

When using SA-Solver, the model sampling configuration is resolved from the downstream sampler at execution time. No separate `MODEL` connection is required.

## Custom settings

| Family | Controls |
| --- | --- |
| Euler Ancestral / CFG++ | eta, s_noise |
| DPM++ 2S Ancestral | eta, s_noise |
| DPM++ 2M SDE | solver_type, eta, s_noise, noise_device |
| DPM++ 3M SDE | eta, s_noise, noise_device |
| DPM++ SDE | eta, s_noise, r, noise_device |
| ER-SDE | solver_type, max_stage, eta, s_noise |
| SA-Solver | eta, SDE interval, s_noise, predictor/corrector order, use_pece, simple_order_2 |
| SEEDS 2 | solver_type, eta, s_noise, r |
| LMS | order |
| DPM Adaptive | order, tolerances, step size, controller coefficients, eta, s_noise |

GPU/CPU, Heun, PECE and exponential Heun variants are available through their family controls instead of duplicate dropdown entries. For exponential Heun, choose SEEDS 2, phi_2, r=1 and eta=0 (ODE) or eta=1 (SDE). Custom SDE families default to GPU noise, matching the dedicated native custom nodes. `eta` and `s_noise` are sampler-specific and are not equivalent to the Workflow's denoise value.

## Sources

- [ComfyUI — Native custom sampler nodes](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_extras/nodes_custom_sampler.py)
- [ComfyUI — Sampler registry](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy/samplers.py)
- [ComfyUI Frontend — Widget serialization](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/docs/WIDGET_SERIALIZATION.md)
- [ComfyUI Frontend — Widget definitions](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/lib/litegraph/src/types/widgets.ts)
- [ComfyUI — SA-Solver](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy/k_diffusion/sampling.py)

## License

See the [VicNodes LICENSE](../../LICENSE).
"""ComfyUI native sampling, with an optional linear sigma-strength interpolation.

No custom integrators, no model modifications, no model_sampling shift reapplication.
"""

from __future__ import annotations

import logging
import math
import time

import comfy.sample
import comfy.samplers
import comfy.utils
import latent_preview
import torch

from . import sigma_utils, standard_engine, ultrafast_engine
from .model_validation import validate_model, model_info

LOGGER = logging.getLogger("MOSS-Smart-Sampler")
def native_sampler_names():
    """Use the same sampler registry shown by ComfyUI's native KSampler."""
    return list(comfy.samplers.KSampler.SAMPLERS)


def native_scheduler_names():
    """Use the same scheduler registry shown by ComfyUI's native KSampler."""
    return list(comfy.samplers.KSampler.SCHEDULERS)
SIGMA_STRATEGIES = ("Native Reference", "Stage Weighted", "Smooth Warp")


def is_turbo(preset: str) -> bool:
    # Accept the old API preset name as a compatibility alias. The visible
    # ComfyUI dropdown only shows "Turbo"; older UI workflows may need re-selection.
    return preset in (ultrafast_engine.PRESET_NAME, "UltraFast / Turbo")


def resolve_parameters(preset: str, steps: int, cfg: float,
                       custom_base_preset: str = "Balanced"):
    # "Custom" changes only the displayed preset, never the underlying sigma
    # engine. A Turbo customization must continue to use the Turbo curve.
    profile = custom_base_preset if preset == "Custom" else preset
    turbo = is_turbo(profile)
    if not turbo and profile not in standard_engine.PRESET_STEPS:
        raise ValueError(f"Unrecognized MOSS Smart Sampler preset: {preset}")
    if not isinstance(steps, int) or not 0 <= steps <= 150:
        raise ValueError("steps must be 0 (Auto) or between 1 and 150.")
    if not math.isfinite(cfg) or not 0 <= cfg <= 30:
        raise ValueError("cfg must be 0 (Auto) or between 0 and 30.")
    if preset == "Custom" and steps == 0:
        raise ValueError("Custom preset requires a positive number of steps.")
    resolved_steps = steps or (ultrafast_engine.DEFAULT_STEPS if turbo else standard_engine.PRESET_STEPS[profile])
    # Legacy named presets continue to interpret cfg=0 as automatic.
    # Custom is explicit: even CFG 0 is an intentional user choice.
    resolved_cfg = cfg if preset == "Custom" else (cfg or (ultrafast_engine.DEFAULT_CFG if turbo else standard_engine.PRESET_CFG[profile]))
    return turbo, resolved_steps, resolved_cfg


def generate_reference_sigmas(model_sampling, scheduler: str, steps: int, denoise: float,
                              sampler_name: str = "euler"):
    """Native ComfyUI sigmas, including KSampler's special penultimate-sigma rule.

    The optional sampler_name keeps the legacy four-argument call unchanged.
    Existing euler/er_sde/sa_solver schedules remain identical to v1.2.1.
    """
    if scheduler not in native_scheduler_names():
        raise ValueError(f"Unsupported native scheduler: {scheduler}")
    if not 0 < denoise <= 1:
        raise ValueError("denoise must be >0 and <=1 for schedule construction.")
    total_steps = steps if denoise >= 0.9999 else int(steps / denoise)
    discard_penultimate = sampler_name in comfy.samplers.KSampler.DISCARD_PENULTIMATE_SIGMA_SAMPLERS
    native = comfy.samplers.calculate_sigmas(
        model_sampling, scheduler, total_steps + int(discard_penultimate)
    ).detach().cpu()
    if discard_penultimate:
        native = torch.cat((native[:-2], native[-1:]))
    return native[-(steps + 1):].clone()


def build_schedule(reference: torch.Tensor, preset: str, strategy: str,
                   refinement_bias: float = 0.0, sigma_strength: float = 1.0):
    """Return the selected schedule, retaining original formulas at strength 1.

    For 0 < strength < 1, a convex combination in sigma *value* space:
      result = reference + strength * (original_strategy - reference)
    No reapplication of flow shift, no extra denoiser calls and no changes to
    the original sigma formulas. Both endpoints are retained exactly.
    """
    if strategy not in SIGMA_STRATEGIES:
        raise ValueError(f"Unrecognized sigma strategy: {strategy}")
    if not math.isfinite(sigma_strength) or not 0 <= sigma_strength <= 1:
        raise ValueError("sigma_strength must be finite and between 0.0 and 1.0.")
    steps = reference.numel() - 1

    if strategy == "Native Reference" or sigma_strength == 0.0:
        return sigma_utils.validate_sigmas(reference.clone(), steps)

    if strategy == "Stage Weighted":
        weights = (ultrafast_engine.get_weights() if is_turbo(preset)
                   else standard_engine.get_weights(preset))
        weights = sigma_utils.apply_refinement_bias(weights, refinement_bias)
        candidate = sigma_utils.interpolate_sigmas(
            reference, sigma_utils.stage_positions(steps, weights))
    else:  # Smooth Warp, unmodified original formula
        warp_strength = (ultrafast_engine.smooth_strength(refinement_bias)
                         if is_turbo(preset)
                         else standard_engine.smooth_strength(preset, refinement_bias))
        candidate = sigma_utils.interpolate_sigmas(
            reference, sigma_utils.smooth_positions(steps, warp_strength))

    if sigma_strength == 1.0:
        result = candidate  # Exact bitwise compatibility with original schedule.
    else:
        result = reference + sigma_strength * (candidate - reference)
        result[0] = reference[0]
        result[-1] = reference[-1]
    return sigma_utils.validate_sigmas(result, steps)


def execute(model, positive, negative, latent, seed: int, preset: str, steps: int,
            cfg: float, sampler_name: str, scheduler: str, denoise: float,
            mode: str, sigma_strength: float, refinement_bias: float,
            add_noise: bool, sampler_input=None, sigmas_input=None,
            custom_base_preset: str = "Balanced"):
    model_sampling = validate_model(model)
    using_external_sigmas = sigmas_input is not None
    using_external_sampler = sampler_input is not None
    if not using_external_sampler and sampler_name not in native_sampler_names():
        raise ValueError(f"Sampler {sampler_name!r} is unavailable in this ComfyUI build.")

    # External SIGMAS determine the step count. Resolve only the still-active
    # preset/CFG values; do not reject a stale or zero Steps widget.
    turbo, resolved_steps, effective_cfg = resolve_parameters(
        preset, 1 if using_external_sigmas else steps, cfg, custom_base_preset)
    sigma_profile = custom_base_preset if preset == "Custom" else preset

    if not using_external_sigmas and not 0 <= denoise <= 1:
        raise ValueError("denoise must be in the interval [0, 1].")
    if not using_external_sigmas and denoise == 0:
        LOGGER.info("[MOSS Smart Sampler] denoise=0: unchanged input latent returned.")
        return (latent.copy(),)

    if using_external_sigmas:
        if isinstance(sigmas_input, torch.Tensor):
            sigmas = sigmas_input.detach().clone().to(dtype=torch.float32, device='cpu')
        else:
            sigmas = torch.as_tensor(sigmas_input, dtype=torch.float32).detach().clone().cpu()
        effective_steps = int(sigmas.numel()) - 1
        sigmas = sigma_utils.validate_sigmas(sigmas, effective_steps)
        reference = None
        if turbo and effective_steps != 8:
            LOGGER.warning("[MOSS Smart Sampler] Turbo profile with external SIGMAS of %d steps (8 is the validated baseline).", effective_steps)
    else:
        reference = generate_reference_sigmas(
            model_sampling, scheduler, resolved_steps, denoise,
            sampler_name=sampler_name if not using_external_sampler else "euler",
        )
        sigmas = build_schedule(reference, sigma_profile, mode, refinement_bias, sigma_strength)
        effective_steps = resolved_steps
        if turbo and effective_steps != 8:
            LOGGER.warning("[MOSS Smart Sampler] Turbo mode with %d steps (8 is the validated baseline).", effective_steps)

    samples = latent["samples"]
    samples = comfy.sample.fix_empty_latent_channels(
        model, samples,
        latent.get("downscale_ratio_spacial", None),
        latent.get("downscale_ratio_temporal", None),
    )
    if add_noise:
        noise = comfy.sample.prepare_noise(samples, seed, latent.get("batch_index", None))
    else:
        noise = comfy.sample.prepare_empty_noise(samples)
    noise_mask = latent.get("noise_mask", None)
    callback = latent_preview.prepare_callback(model, effective_steps)
    disable_pbar = not comfy.utils.PROGRESS_BAR_ENABLED
    sampler = sampler_input if using_external_sampler else comfy.samplers.sampler_object(sampler_name)

    max_abs_deviation = None if reference is None else float((sigmas - reference).abs().max())
    LOGGER.info(
        "[MOSS Smart Sampler v1.2.2] %s | preset=%s | steps=%d | cfg=%.2f | "
        "sigma_profile=%s | sampler=%s%s | scheduler=%s | mode=%s | sigma_strength=%.2f | bias=%.2f | "
        "denoise=%s | add_noise=%s | seed=%d | external_sigmas=%s | sigma=[%.6f .. %.6f] | max_abs_delta=%s",
        model_info(model, model_sampling), preset, effective_steps, effective_cfg,
        sigma_profile,
        sampler_name if not using_external_sampler else type(sampler_input).__name__,
        " (external)" if using_external_sampler else "",
        scheduler, mode, sigma_strength, refinement_bias,
        "ignored" if using_external_sigmas else f"{denoise:.2f}",
        add_noise, seed, using_external_sigmas,
        float(sigmas[0]), float(sigmas[-1]),
        "n/a" if max_abs_deviation is None else f"{max_abs_deviation:.6f}",
    )
    t0 = time.perf_counter()
    result_samples = comfy.sample.sample_custom(
        model, noise, effective_cfg, sampler, sigmas, positive, negative, samples,
        noise_mask=noise_mask, callback=callback, disable_pbar=disable_pbar, seed=seed,
    )
    elapsed = time.perf_counter() - t0
    LOGGER.info("[MOSS Smart Sampler] sampling complete in %.2f s (includes ComfyUI offload).", elapsed)
    out = latent.copy()
    out.pop("downscale_ratio_spacial", None)
    out.pop("downscale_ratio_temporal", None)
    out["samples"] = result_samples
    return (out,)

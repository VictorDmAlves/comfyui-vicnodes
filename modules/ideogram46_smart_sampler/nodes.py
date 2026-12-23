"""Ideogram 4.6 Smart Sampler v1.0.2 - Smart schedules and native reference conditioning."""
import logging
import math
import torch
import comfy.samplers

LOG = logging.getLogger("VicNodes.Ideogram46")
NATIVE = "ideogram_4.6"
MODES = ["Native", "Stage Weighted", "Smooth Warp", "Composition Focus", "Typography Focus"]
PRESETS = ["Native 12", "Fast 8", "Extended 16", "Custom"]


def resolution(model, latent):
    samples = latent.get("samples") if isinstance(latent, dict) else None
    if not isinstance(samples, torch.Tensor) or samples.ndim != 4 or samples.shape[1] != 128 or any(d == 0 for d in samples.shape):
        raise ValueError("Ideogram 4.6 requires a 4D, 128-channel Flux2-format latent. Use Empty Flux 2 Latent or the native VAE Encode.")
    fmt = model.get_model_object("latent_format")
    ratio = getattr(fmt, "spacial_downscale_ratio", 16)
    if ratio != 16:
        raise ValueError(f"Expected Ideogram 4.6 latent downscale 16, got {ratio}.")
    return int(samples.shape[-1]) * 16, int(samples.shape[-2]) * 16


def internal_sigmas(model, scheduler, steps, denoise, width, height, mu, std, alpha):
    if denoise == 0:
        return torch.empty(0, dtype=torch.float32)
    expanded = steps / denoise
    if not math.isfinite(expanded) or expanded >= 100001:
        raise ValueError("Internal schedule exceeds 100000 steps; increase denoise or reduce steps.")
    total = int(expanded)
    if scheduler == NATIVE:
        try:
            from comfy_extras.nodes_ideogram4 import ideogram4_sigmas
        except ImportError as exc:
            raise ImportError("Ideogram 4.6 Smart Sampler requires ComfyUI with native Ideogram 4.6 scheduler support.") from exc
        full = ideogram4_sigmas(total, width, height, mu, std, alpha)
    else:
        full = comfy.samplers.calculate_sigmas(model.get_model_object("model_sampling"), scheduler, total)
    return full[-(steps + 1):].cpu()


def validate_sigmas(sigmas, *, allow_empty=False):
    if not isinstance(sigmas, torch.Tensor) or sigmas.ndim != 1:
        raise ValueError("SIGMAS must be a one-dimensional tensor.")
    if not sigmas.is_floating_point():
        raise ValueError("SIGMAS must use a real floating-point dtype.")
    if len(sigmas) < 2 and not (allow_empty and len(sigmas) == 0):
        raise ValueError("SIGMAS must contain at least two values.")
    if not torch.isfinite(sigmas).all() or (sigmas < 0).any():
        raise ValueError("SIGMAS must be finite and nonnegative.")
    if len(sigmas) > 1 and (sigmas[1:] > sigmas[:-1]).any():
        raise ValueError("SIGMAS must be in descending order for this sampler.")
    return sigmas


def warp_sigmas(sigmas, mode, strength):
    """Resample the active schedule in native step-index space, not sigma space.

    Stage Weighted assigns 40/22/38 percent of the interval budget to the
    original first/middle/final thirds. Smooth Warp biases toward the later
    part of the native trajectory using a continuous sinusoidal time map.
    Composition Focus biases toward earlier source indices using a smooth
    sinusoidal map. Typography Focus allocates more intervals to the
    middle-to-late source-index window. All profiles preserve active
    endpoints, interval count, dtype and device.
    """
    if mode not in MODES:
        raise ValueError(f"Unknown Smart schedule mode: {mode}")
    if not math.isfinite(strength) or not 0.0 <= strength <= 1.0:
        raise ValueError("sigma_strength must be finite and between 0 and 1.")
    if mode == "Native" or strength == 0.0 or len(sigmas) <= 2:
        return sigmas
    n = len(sigmas) - 1
    # Internal schedules are CPU tensors; double precision avoids index drift.
    u = torch.linspace(0.0, 1.0, n + 1, dtype=torch.float64, device=sigmas.device)
    if mode == "Stage Weighted":
        # Map output time into source time; longer output phases receive more steps.
        target = torch.where(u <= 0.40, u / 0.40 / 3.0,
                 torch.where(u <= 0.62, 1.0 / 3.0 + (u - 0.40) / 0.22 / 3.0,
                             2.0 / 3.0 + (u - 0.62) / 0.38 / 3.0))
    elif mode == "Smooth Warp":
        # Derivative >= 1 - 0.12*pi > 0, including at full strength.
        target = u + 0.12 * torch.sin(math.pi * u)
    elif mode == "Composition Focus":
        # More intervals in the early source trajectory; derivative >= 1 - 0.16*pi.
        target = u - 0.16 * torch.sin(math.pi * u)
    else:  # Typography Focus
        # Source [0,.40], [.40,.85], [.85,1] receive 25/60/15% of output time.
        # Positive slopes 1.6, .75, 1.0 preserve monotonicity.
        target = torch.where(u <= 0.25, 1.6 * u,
                 torch.where(u <= 0.85, 0.40 + (u - 0.25) * 0.75, u))
    index = ((1.0 - strength) * u + strength * target).clamp(0, 1) * n
    left = index.floor().long().clamp(0, n)
    right = (left + 1).clamp(max=n)
    fraction = index - left
    source = sigmas.to(dtype=torch.float64)
    warped = torch.lerp(source[left], source[right], fraction).to(dtype=sigmas.dtype)
    warped[0] = sigmas[0]
    warped[-1] = sigmas[-1]
    return validate_sigmas(warped)


class Ideogram46SmartSampler:
    CATEGORY = "VicNodes/Ideogram 4.6 Smart Sampler"
    RETURN_TYPES = ("LATENT", "LATENT", "SIGMAS")
    RETURN_NAMES = ("output", "denoised_output", "used_sigmas")
    FUNCTION = "sample"
    DESCRIPTION = "Native Ideogram 4.6 sampling, automatic resolution, external SAMPLER/SIGMAS overrides, four Smart profiles, native reference conditioning, and effective sigma output."

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {
            "model": ("MODEL",),
            "positive": ("CONDITIONING",),
            "latent_image": ("LATENT",),
            "seed": ("INT", {"default": 0, "min": 0, "max": 0xffffffffffffffff, "control_after_generate": True}),
            "preset": (PRESETS, {"default": PRESETS[0], "tooltip": "UI shortcut. Explicit widget values always control execution, including Experiment Studio overrides."}),
            "steps": ("INT", {"default": 12, "min": 1, "max": 200}),
            "cfg": ("FLOAT", {"default": 1.0, "min": 0.0, "max": 30.0, "step": 0.05, "tooltip": "1.0 uses the native Basic Guider. Other values require negative conditioning."}),
            "sampler_name": (list(comfy.samplers.SAMPLER_NAMES), {"default": "euler"}),
            "scheduler": ([NATIVE] + [s for s in comfy.samplers.SCHEDULER_NAMES if s != NATIVE], {"default": NATIVE}),
            "denoise": ("FLOAT", {"default": 1.0, "min": 0.0, "max": 1.0, "step": 0.01}),
            "mu": ("FLOAT", {"default": 1.25, "min": -10.0, "max": 10.0, "step": 0.05, "advanced": True}),
            "std": ("FLOAT", {"default": 2.25, "min": 0.1, "max": 5.0, "step": 0.05, "advanced": True}),
            "alpha": ("FLOAT", {"default": 0.25, "min": 0.0, "max": 2.0, "step": 0.05, "advanced": True}),
            "add_noise": (["enable", "disable"], {"default": "enable", "advanced": True}),
            "mode": (MODES, {"default": "Native", "tooltip": "Resampling of the internal active schedule. External SIGMAS bypass all Smart profiles."}),
            "sigma_strength": ("FLOAT", {"default": 0.5, "min": 0.0, "max": 1.0, "step": 0.05, "tooltip": "0 preserves the original schedule; 1 applies the full profile. Native ignores this control."}),
        }, "optional": {
            "negative": ("CONDITIONING",),
            "sampler": ("SAMPLER", {"forceInput": True}),
            "sigmas": ("SIGMAS", {"forceInput": True}),
        }}

    def sample(self, model, positive, latent_image, seed, preset, steps, cfg, sampler_name,
               scheduler, denoise, mu, std, alpha, add_noise, negative=None, sampler=None, sigmas=None,
               mode="Native", sigma_strength=0.5):
        try:
            from comfy_extras.nodes_custom_sampler import (
                Guider_Basic, Noise_RandomNoise, Noise_EmptyNoise, SamplerCustomAdvanced,
            )
        except ImportError as exc:
            raise ImportError("Ideogram 4.6 Smart Sampler requires a compatible ComfyUI native custom sampler API.") from exc
        w, h = resolution(model, latent_image)
        if not all(math.isfinite(v) for v in (cfg, denoise, mu, std, alpha)):
            raise ValueError("Sampler parameters must be finite.")
        if not 0 <= denoise <= 1 or std <= 0 or steps < 1:
            raise ValueError("Invalid denoise, std or steps.")
        external_sigmas = sigmas is not None
        external_sampler = sampler is not None
        if not external_sigmas:
            sigmas = internal_sigmas(model, scheduler, steps, denoise, w, h, mu, std, alpha)
        sigmas = validate_sigmas(sigmas, allow_empty=not external_sigmas and denoise == 0)
        # Warp only the active internal schedule, after denoise slicing, so the
        # actual start/end noise and requested interval count remain unchanged.
        if not external_sigmas:
            sigmas = warp_sigmas(sigmas, mode, sigma_strength)
        effective_mode = "external override" if external_sigmas else ("Native" if sigma_strength == 0 else mode)
        # Snapshot before sampling: expose the exact input schedule.
        used_sigmas = sigmas.detach().clone()
        if len(sigmas) < 2:
            LOG.info("[Ideogram 4.6] No sampling steps; passing latent through.")
            return (latent_image, latent_image, used_sigmas)
        if math.isclose(cfg, 1.0):
            guider = Guider_Basic(model)
            guider.set_conds(positive)
        else:
            if negative is None:
                raise ValueError("Connect negative conditioning to use CFG other than 1.0. Native Ideogram 4.6 uses CFG 1.0.")
            guider = comfy.samplers.CFGGuider(model)
            guider.set_conds(positive, negative)
            guider.set_cfg(cfg)
        if not external_sampler:
            sampler = comfy.samplers.ksampler(sampler_name)
        noise = Noise_RandomNoise(seed) if add_noise == "enable" else Noise_EmptyNoise()
        LOG.info("[Ideogram 4.6] %dx%d | steps=%d | cfg=%.3g | sampler=%s | scheduler=%s | denoise=%s | mu=%.3g std=%.3g alpha=%.3g | mode=%s | strength=%s | seed=%d | add_noise=%s",
                 w, h, len(sigmas)-1, cfg, "external" if external_sampler else sampler_name,
                 "external" if external_sigmas else scheduler, "external override" if external_sigmas else denoise,
                 mu, std, alpha, effective_mode, "ignored" if external_sigmas or effective_mode == "Native" else sigma_strength, seed, add_noise)
        result = SamplerCustomAdvanced.execute(noise, guider, sampler, sigmas, latent_image)
        # Native V3 NodeOutput exposes .result; also accept the legacy tuple.
        outputs = getattr(result, "result", result)
        return (outputs[0], outputs[1], used_sigmas)

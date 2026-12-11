"""Experimental reference-key attention bias for native Ideogram 4.6.

No weight/latent mutation; local diffusion wrapper on a cloned ModelPatcher.
"""
import bisect
import logging
import math
import torch

LOG = logging.getLogger("VicNodes.Ideogram46")
REFERENCE_MODES = ["Native", "Attention Baseline", "Constant", "Early Focus", "Late Focus", "Balanced"]


def reference_factor(mode, strength, progress):
    if mode not in REFERENCE_MODES:
        raise ValueError(f"Unknown reference mode: {mode}")
    if not math.isfinite(strength) or not 0 <= strength <= 1:
        raise ValueError("reference_strength must be between 0 and 1.")
    p = min(1.0, max(0.0, progress))
    depth = {"Native": 0.0, "Attention Baseline": 0.0, "Constant": 1.0,
             "Early Focus": p, "Late Focus": 1.0-p,
             "Balanced": abs(2.0*p-1.0)}[mode]
    return 1.0 - 0.95 * strength * depth


def schedule_progress(active_sigmas, sigma):
    """Continuous index progress, anchored at first and last positive sigma."""
    if len(active_sigmas) < 2:
        return 0.0
    if sigma >= active_sigmas[0]:
        return 0.0
    if sigma <= active_sigmas[-1]:
        return 1.0
    i = bisect.bisect_right(tuple(-v for v in active_sigmas), -sigma)-1
    a, b = active_sigmas[i:i+2]
    f = (a-sigma)/(a-b) if a > b else 0.0
    return (i+f)/(len(active_sigmas)-1)


def reference_span(x, context, refs, assistant_tokens):
    start = 0 if context is None else max(0, context.shape[1]-assistant_tokens)
    count = sum(((r.shape[-2]+1)//2)*((r.shape[-1]+1)//2) for r in refs)
    return start, start+count, start+count+x.shape[-2]*x.shape[-1]


def attention_bias(mask, q, start, end, total, factor):
    if factor == 1.0:
        return mask
    # Broadcast over all query positions and heads; only reference KEY columns.
    bias = torch.zeros((1,1,1,total), device=q.device, dtype=q.dtype)
    bias[..., start:end] = math.log(factor)
    if mask is None:
        return bias
    if mask.dtype == torch.bool:
        raise RuntimeError("Reference Scheduling expects Ideogram's additive attention mask.")
    if mask.shape[-1] != total:
        raise RuntimeError("Reference Scheduling: unexpected attention mask length.")
    return mask + bias.to(dtype=mask.dtype)


def has_references(conditioning):
    return any(bool(meta.get("reference_latents")) for _, meta in conditioning)


def make_wrapper(mode, strength, sigmas, assistant_tokens, attention_pytorch, debug=False):
    active = tuple(float(s) for s in sigmas.detach().cpu().tolist() if s > 0)

    def wrapper(executor, x, timesteps, context=None, attention_mask=None,
                transformer_options=None, ref_latents=None, **kwargs):
        options = transformer_options if transformer_options is not None else {}
        if not ref_latents:
            return executor(x, timesteps, context, attention_mask, options,
                            ref_latents=ref_latents, **kwargs)
        if options.get("optimized_attention_override") is not None:
            raise RuntimeError("Reference Scheduling cannot be combined with another optimized attention override. Use reference_mode Native or remove the other override.")
        raw = options.get("sigmas")
        if not isinstance(raw, torch.Tensor) or raw.numel() == 0:
            raise RuntimeError("Reference Scheduling requires the native ComfyUI sigma in transformer_options.")
        flat = raw.detach().reshape(-1).float().cpu()
        sigma = float(flat[0])
        if not torch.allclose(flat, flat[:1].expand_as(flat)):
            raise RuntimeError("Reference Scheduling does not support mixed sigmas in one model evaluation.")
        p = schedule_progress(active, sigma)
        factor = reference_factor(mode, strength, p)
        start, end, total = reference_span(x, context, ref_latents, assistant_tokens)
        if debug:
            LOG.info("[Ideogram 4.6] Reference | mode=%s | sigma=%.7g | progress=%.3f | key_factor=%.3f | refs=%d | tokens=%d", mode, sigma, p, factor, len(ref_latents), end-start)
        local = dict(options)
        # Cache a single mask per forward, not across model evaluations or GPUs.
        cached_mask = None
        cached_bias = None
        cached_key = None

        def override(_original, q, k, v, heads, mask=None, **attn_kwargs):
            nonlocal cached_mask, cached_bias, cached_key
            if not attn_kwargs.get("skip_reshape", False) or q.ndim != 4 or k.ndim != 4 or q.shape[-2] != total or k.shape[-2] != total:
                raise RuntimeError("Reference Scheduling: unexpected Ideogram attention token layout. Select Native for this model/backend.")
            key = (q.device, q.dtype)
            if cached_key != key or cached_mask is not mask:
                cached_bias = attention_bias(mask, q, start, end, total, factor)
                cached_mask, cached_key = mask, key
            # Explicit SDPA for arbitrary additive bias. Avoid recursively calling
            # the override (the core attention decorator honors this flag).
            attn_kwargs["_inside_attn_wrapper"] = True
            return attention_pytorch(q, k, v, heads, mask=cached_bias, **attn_kwargs)

        local["optimized_attention_override"] = override
        return executor(x, timesteps, context, attention_mask, local,
                        ref_latents=ref_latents, **kwargs)
    return wrapper


def prepare_reference_model(model, positive, cfg, sigmas, mode, strength, debug=False):
    reference_factor(mode, strength, 0.0)  # validate even if bypassed
    if mode == "Native" or (mode != "Attention Baseline" and strength == 0.0):
        return model
    if not has_references(positive):
        LOG.info("[Ideogram 4.6] Reference Scheduling: no references; using native attention.")
        return model
    if not math.isclose(cfg, 1.0):
        raise ValueError("Experimental Reference Scheduling requires CFG 1.0.")
    from comfy.ldm.ideogram4.model import Ideogram4Transformer2DModel, ASSISTANT_PROMPT_TOKENS
    from comfy.ldm.modules.attention import attention_pytorch
    from comfy.patcher_extension import WrappersMP, add_wrapper_with_key
    dm = model.get_model_object("diffusion_model")
    if not isinstance(dm, Ideogram4Transformer2DModel) or dm.ref_latent_proj is None:
        raise ValueError("Reference Scheduling requires the native reference-capable Ideogram 4.6 transformer.")
    clone = model.clone()
    opts = clone.model_options
    if opts.get("transformer_options", {}).get("optimized_attention_override") is not None:
        raise ValueError("Reference Scheduling conflicts with an existing attention override. Select Native or remove the override.")
    add_wrapper_with_key(WrappersMP.DIFFUSION_MODEL, "vic_ideogram46_reference",
                         make_wrapper(mode, strength, sigmas, ASSISTANT_PROMPT_TOKENS, attention_pytorch, debug),
                         opts, is_model_options=True)
    LOG.info("[Ideogram 4.6] Reference Scheduling | mode=%s | strength=%.3f | attention=PyTorch SDPA", mode, strength)
    return clone

"""Ideogram 4 / 4.6 phrase weighting for VicNodes (experimental).

Independent implementation using documented ComfyUI ModelPatcher interfaces.
The mechanism follows the architectural research in KJNodes (GPL-3.0), but
no third-party source implementation is copied. See README Sources.

Unit strength is fixed: <1 scales attention values; >1 adds a text-key
attention score bias. No settings or UI changes are required.
"""

from __future__ import annotations

import logging
from functools import lru_cache
from pathlib import Path

from .phrase_attention import _conditioning_length, _overlap_weights

LOG = logging.getLogger("VicNodes.StyleStringInjector.Ideogram4")
TOKEN_NAME = "qwen3vl_8b"
IDEOGRAM_FEATURES = 4096 * 13
CHAT_PREFIX = "<|im_start|>user\n"
CHAT_SUFFIX = "<|im_end|>\n<|im_start|>assistant\n"
PATCH_MARKER = "_vic_si_ideogram4_attn"
WRAPPER_KEY = "VicStyleInjectorIdeogram4PhraseAttention"
TOKEN_PAD_ID = 151643


def is_ideogram4_model(model) -> bool:
    """Inspect the diffusion module, not the loader, file name or quantizer."""
    if model is None:
        return False
    try:
        dm = model.get_model_object("diffusion_model")
    except (AttributeError, KeyError, ValueError):
        return False
    return (
        any(cls.__name__ == "Ideogram4Transformer2DModel" for cls in type(dm).__mro__)
        and hasattr(dm, "layers")
        and len(dm.layers) == 34
        and all(hasattr(layer, "attention") for layer in dm.layers)
    )


@lru_cache(maxsize=1)
def _offset_tokenizer():
    """Resolve tokenizer assets from the real module path (not comfy.__file__)."""
    from comfy.text_encoders import ideogram4
    from transformers import Qwen2TokenizerFast

    path = getattr(ideogram4, "__file__", None)
    if not path:
        raise ValueError("Ideogram 4 Phrase Weighting: ComfyUI ideogram4 text encoder location is unavailable.")
    assets = Path(path).resolve().parent / "qwen25_tokenizer"
    if not assets.is_dir():
        raise ValueError(f"Ideogram 4 Phrase Weighting: tokenizer assets are missing at {assets}.")
    try:
        return Qwen2TokenizerFast.from_pretrained(str(assets), local_files_only=True)
    except (OSError, TypeError, ValueError) as error:
        raise ValueError("Ideogram 4 Phrase Weighting: unable to load local Qwen fast tokenizer for exact offsets.") from error


def _native_token_ids(tokens):
    if not isinstance(tokens, dict) or set(tokens) != {TOKEN_NAME}:
        raise ValueError("Ideogram 4 Phrase Weighting: expected a text-only ideogram4 CLIP (qwen3vl_8b).")
    batch = tokens[TOKEN_NAME]
    if not isinstance(batch, list) or len(batch) != 1:
        raise ValueError("Ideogram 4 Phrase Weighting: requires exactly one text token batch.")
    import numbers
    ids = []
    for pair in batch[0]:
        if not isinstance(pair, (tuple, list)) or not pair or not isinstance(pair[0], numbers.Integral):
            raise ValueError("Ideogram 4 Phrase Weighting: vision / embedding tokens are not supported in the prompt.")
        ids.append(int(pair[0]))
    return ids


def _mapped_rows(clean_text, spans, tokens, cond, offset_tokenizer):
    """Verify all native token IDs before mapping exact annotated occurrences."""
    if clean_text.startswith("<|im_start|>"):
        raise ValueError("Ideogram 4 Phrase Weighting: explicit chat templates are not supported with weighted spans.")
    ids = _native_token_ids(tokens)
    rendered = CHAT_PREFIX + clean_text + CHAT_SUFFIX
    encoded = offset_tokenizer(rendered, add_special_tokens=False, return_offsets_mapping=True)
    predicted = [int(v) for v in encoded["input_ids"]]
    offsets = list(encoded["offset_mapping"])
    if len(ids) > len(predicted) and all(v == TOKEN_PAD_ID for v in ids[len(predicted):]):
        offsets.extend([(0, 0)] * (len(ids) - len(predicted)))
        predicted.extend([TOKEN_PAD_ID] * (len(ids) - len(predicted)))
    if ids != predicted:
        raise ValueError("Ideogram 4 Phrase Weighting: tokenizer IDs do not match the native CLIP. No patch applied.")
    length = _conditioning_length(cond)
    if length != len(ids):
        raise ValueError("Ideogram 4 Phrase Weighting: encoded text rows do not match the tokenizer layout.")
    for tensor, metadata in cond:
        if int(tensor.shape[2]) != IDEOGRAM_FEATURES:
            raise ValueError("Ideogram 4 Phrase Weighting requires 13 x 4096 CLIP features (Ideogram text encoder).")
        if not isinstance(metadata, dict) or metadata.get("reference_latents") or metadata.get("image_slots"):
            raise ValueError("Ideogram 4 Phrase Weighting requires text-only CLIP; add reference latents after this node.")
    content_start = len(CHAT_PREFIX)
    content_end = content_start + len(clean_text)
    positions = {}
    for index, (a, b) in enumerate(offsets):
        # Do not assign attention to system or assistant template tokens.
        a, b = max(content_start, int(a)), min(content_end, int(b))
        if a < b:
            positions[index] = (a - content_start, b - content_start)
    weights = _overlap_weights(spans, positions, length)
    if all(weight == 1.0 for weight in weights):
        raise ValueError("Ideogram 4 Phrase Weighting: weighted phrases did not map to any active token.")
    return weights


def _rows_for_positive(transformer_options, batch):
    kinds = transformer_options.get("cond_or_uncond")
    if not isinstance(kinds, (list, tuple)) or not kinds or batch % len(kinds):
        raise RuntimeError("Ideogram 4 Phrase Weighting: cannot identify positive CFG rows. Update ComfyUI or disable weighting.")
    group = batch // len(kinds)
    if any(kind not in (0, 1) for kind in kinds):
        raise RuntimeError("Ideogram 4 Phrase Weighting: unsupported cond_or_uncond layout.")
    return tuple(row for block, kind in enumerate(kinds) if kind == 0 for row in range(block * group, (block + 1) * group))


def _attention_override(row_ids, factors, biases, text_length, previous, backend):
    """A per-call closure; no shared tensors or persistent modifications."""
    def override(original, q, k, v, heads, mask=None, **kwargs):
        import torch
        if v.ndim != 4 or q.ndim != 4 or k.ndim != 4:
            raise RuntimeError("Ideogram 4 Phrase Weighting: unknown attention layout.")
        seq_len = int(k.shape[-2])
        if seq_len < text_length or v.shape[-2] != seq_len:
            raise RuntimeError("Ideogram 4 Phrase Weighting: attention sequence is shorter than the text.")
        if q.shape[0] != v.shape[0] or max(row_ids, default=-1) >= q.shape[0] or len(factors[0]) != text_length:
            raise RuntimeError("Ideogram 4 Phrase Weighting: unexpected attention batch shape.")
        v_copy = v
        if any(factor != 1.0 for factor in factors[0]):
            v_copy = v.clone()
            selected = torch.tensor(row_ids, device=v.device, dtype=torch.long)
            scale = torch.tensor([factors[0][i] for i in range(text_length)], device=v.device, dtype=v.dtype)
            # Index select followed by direct assignment avoids mutating shared V.
            v_copy[selected] = v[selected] * torch.cat((scale, scale.new_ones(seq_len - text_length))).view(1, 1, seq_len, 1)
        if any(bias != 0.0 for bias in biases[0]):
            bias_vec = torch.zeros((q.shape[0], 1, 1, seq_len), device=q.device, dtype=q.dtype)
            selected = torch.tensor(row_ids, device=q.device, dtype=torch.long)
            values = torch.tensor(biases[0], device=q.device, dtype=q.dtype)
            bias_vec[selected, 0, 0, :text_length] = values
            if mask is None:
                mask = bias_vec
            elif mask.dtype == torch.bool:
                # Convert the boolean attention mask to its additive equivalent.
                mask = torch.where(mask, torch.zeros_like(mask, dtype=q.dtype), torch.full_like(mask, torch.finfo(q.dtype).min, dtype=q.dtype)) + bias_vec
            else:
                mask = mask.to(dtype=q.dtype) + bias_vec
        if previous is not None:
            return previous(original, q, k, v_copy, heads, mask=mask, **kwargs)
        # Keep a per-layer ComfyAttention preference, where one exists.
        function = getattr(backend, "function", None) or original
        return function(q, k, v_copy, heads, mask=mask, **kwargs)
    return override


def _attention_forward(previous, backend):
    def forward(x, attn_mask, freqs_cis, transformer_options=None):
        options = transformer_options or {}
        packet = options.get("vic_si_ideogram4_weights")
        if packet is None:
            return previous(x, attn_mask, freqs_cis, transformer_options=options)
        row_ids, factors, biases, text_length = packet
        patched_options = dict(options)
        patched_options["optimized_attention_override"] = _attention_override(
            row_ids, factors, biases, text_length, options.get("optimized_attention_override"), backend
        )
        return previous(x, attn_mask, freqs_cis, transformer_options=patched_options)
    setattr(forward, PATCH_MARKER, True)
    return forward


def _diffusion_wrapper(weights, text_length, supports_refs):
    """Attach token data for this invocation, not as persistent MODEL state."""
    small = tuple(i for i, v in enumerate(weights) if v != 1.0)
    # Unit-strength KJ-style mapping: reduction uses value scaling;
    # emphasis adds 2*(weight-1) to the text-key attention logit.
    small_factors = tuple(float(weights[i]) if weights[i] < 1.0 else 1.0 for i in range(text_length))
    small_biases = tuple(2.0 * (float(weights[i]) - 1.0) if weights[i] > 1.0 else 0.0 for i in range(text_length))
    if not small:
        raise ValueError("Ideogram 4 Phrase Weighting: no active token positions found.")

    def wrapper(executor, x, timesteps, context=None, attention_mask=None, transformer_options=None, **kwargs):
        opts = dict(transformer_options or {})
        if context is not None:
            # ComfyUI Ideogram 4.6 drops three assistant tokens inside _forward
            # when real reference latents are present. This wrapper runs before
            # that trim, so infer its effective text length from ref_latents.
            refs = kwargs.get("ref_latents")
            has_refs = supports_refs and isinstance(refs, (list, tuple)) and bool(refs)
            n_text = text_length - 3 if has_refs else text_length
            if int(context.shape[1]) != text_length:
                raise RuntimeError("Ideogram 4 Phrase Weighting: conditioning length changed; use this Injector's positive output.")
            if n_text <= 0 or any(i >= n_text for i in small):
                raise RuntimeError("Ideogram 4 Phrase Weighting: weighted token was removed by reference-image trimming.")
            positive = _rows_for_positive(opts, int(x.shape[0]))
            if positive:
                opts["vic_si_ideogram4_weights"] = (
                    positive, (small_factors[:n_text],), (small_biases[:n_text],), n_text
                )
        return executor(x, timesteps, context, attention_mask, opts, **kwargs)
    setattr(wrapper, PATCH_MARKER, True)
    return wrapper


def apply_ideogram4(model, clip, clean_text, spans):
    """Return (model_clone, conditioning), with native encoding and safeguards."""
    if not is_ideogram4_model(model):
        raise ValueError("Ideogram 4 Phrase Weighting requires the matching Ideogram 4 / 4.6 MODEL.")
    token_data = clip.tokenize(clean_text)
    conditioning = clip.encode_from_tokens_scheduled(token_data)
    weights = _mapped_rows(clean_text, spans, token_data, conditioning, _offset_tokenizer())
    diffusion = model.get_model_object("diffusion_model")
    try:
        import comfy.patcher_extension as extensions
    except ImportError as error:
        raise ValueError("Ideogram 4 Phrase Weighting requires recent ComfyUI model wrapper APIs.") from error
    if not hasattr(model, "add_wrapper_with_key") or not hasattr(model, "add_object_patch"):
        raise ValueError("Ideogram 4 Phrase Weighting: this ComfyUI ModelPatcher lacks safe wrapper APIs.")
    clone = model.clone()
    for idx, layer in enumerate(diffusion.layers):
        key = f"diffusion_model.layers.{idx}.attention.forward"
        original = clone.get_model_object(key)
        if getattr(original, PATCH_MARKER, False):
            raise ValueError("Ideogram 4 Phrase Weighting: MODEL already has this attention patch. Avoid stacking Injectors.")
        clone.add_object_patch(key, _attention_forward(original, getattr(layer.attention, "comfy_attention", None)))
    clone.add_wrapper_with_key(extensions.WrappersMP.DIFFUSION_MODEL, WRAPPER_KEY, _diffusion_wrapper(weights, _conditioning_length(conditioning), getattr(diffusion, "ref_latent_proj", None) is not None))
    return clone, conditioning

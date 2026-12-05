"""Qwen Image 2.1 text-only phrase attention, scoped to positive conditioning.

Uses native ComfyUI Qwen Image 2.1 (qwen3vl_8b) token and transformer
interfaces. Inspired by the MIT-licensed phrase encoder in
capitan01R/ComfyUI-qwen_img_2_1_enhancer; see THIRD_PARTY_NOTICES.md.

No MODEL weight mutation. Only target-image queries receive additive
log(weight) offsets on the selected text keys. A conditioning-scoped
ComfyUI hook keeps the native prefix KV cache and existing MODEL patches.
"""

from __future__ import annotations

import math
import numbers
from functools import lru_cache
from pathlib import Path

HOOK_ID = "vic_si_qwen21_phrase_attention"
TOKEN_KEY = "qwen3vl_8b"
QWEN_WIDTH = 4096
ZERO_WEIGHT_BIAS = -80.0


def is_qwen21_model(model) -> bool:
    if model is None:
        return False
    try:
        from comfy.ldm.qwen_image21.model import QwenImage21Transformer2DModel
        return isinstance(model.get_model_object("diffusion_model"), QwenImage21Transformer2DModel)
    except Exception:
        return False


def is_qwen21_clip(clip) -> bool:
    try:
        result = clip.tokenize("VicNodes architecture check")
        return isinstance(result, dict) and TOKEN_KEY in result and "keep_vision" in result
    except (AttributeError, TypeError, ValueError):
        return False


@lru_cache(maxsize=1)
def _offset_tokenizer():
    from comfy.text_encoders import qwen_image21
    from transformers import Qwen2TokenizerFast

    source = getattr(qwen_image21, "__file__", None)
    if not source:
        raise ValueError("Qwen Image 2.1 Phrase Weighting cannot locate qwen_image21.py in this ComfyUI installation.")
    assets = Path(source).resolve().parent / "qwen25_tokenizer"
    if not assets.is_dir():
        raise ValueError(f"Qwen Image 2.1 tokenizer assets not found: {assets}")
    try:
        return Qwen2TokenizerFast.from_pretrained(str(assets), local_files_only=True)
    except (OSError, TypeError, ValueError) as error:
        raise ValueError("Unable to open the installed Qwen Image 2.1 offset tokenizer; update ComfyUI.") from error


def _weighted_rows(clean_text, spans, tokens, conditioning, tokenizer):
    """Verify exact Qwen token IDs and offsets before producing row/bias pairs.

    This node uses text-only encoding. Editing reference images must use the
    native Qwen Image 2.1 edit encoder, not this CLIPTextEncode-style node.
    """
    from comfy.text_encoders import qwen_image21

    if not isinstance(tokens, dict) or TOKEN_KEY not in tokens or "keep_vision" not in tokens:
        raise ValueError("Qwen Image 2.1 Phrase Weighting requires a qwen3vl_8b CLIP loaded as qwen_image.")
    batches = tokens[TOKEN_KEY]
    if not isinstance(batches, list) or len(batches) != 1:
        raise ValueError("Qwen Image 2.1 Phrase Weighting requires one text token batch.")
    actual = []
    for token in batches[0]:
        if not isinstance(token, (tuple, list)) or not token or not isinstance(token[0], numbers.Integral):
            raise ValueError("Qwen Image 2.1 text-only Phrase Weighting does not support vision or textual inversion tokens.")
        actual.append(int(token[0]))

    template = qwen_image21.T2I_TEMPLATE
    if template.count("{}") != 1:
        raise ValueError("Qwen Image 2.1 chat template format changed; attention mapping disabled.")
    rendered = template.format(clean_text or " ")
    encoded = tokenizer(rendered, add_special_tokens=False, return_offsets_mapping=True)
    predicted = list(map(int, encoded["input_ids"]))
    offsets = list(encoded["offset_mapping"])
    if len(actual) > len(predicted) and actual[len(predicted):] == [151643] * (len(actual) - len(predicted)):
        offsets += [(0, 0)] * (len(actual) - len(predicted))
        predicted += [151643] * (len(actual) - len(predicted))
    if predicted != actual:
        raise ValueError("Qwen Image 2.1 tokenizer output differs from the native CLIP tokens; no attention patch was applied.")
    starts = [i for i, token in enumerate(actual) if token == 151644]
    if len(starts) < 2:
        raise ValueError("Qwen Image 2.1 chat template is missing its user-turn boundary.")
    trim = starts[1]
    if not isinstance(conditioning, list) or not conditioning:
        raise ValueError("Qwen Image 2.1 returned an unexpected CONDITIONING format.")
    token_count = len(actual) - trim
    for tensor, metadata in conditioning:
        if getattr(tensor, "ndim", None) != 3 or tensor.shape[0] != 1 or tensor.shape[2] != QWEN_WIDTH:
            raise ValueError("Qwen Image 2.1 expected an unbatched [1,tokens,4096] CONDITIONING.")
        if tensor.shape[1] != token_count:
            raise ValueError("Qwen Image 2.1 token rows changed after encoding; phrase attention was not applied.")
        if metadata.get("image_slots") or metadata.get("reference_latents"):
            raise ValueError("This Style String Injector version supports Qwen Image 2.1 text-only conditioning, not reference-image editing.")

    prefix_chars = template.index("{}")
    owner = set()
    biases = []
    for span in spans:
        token_rows = []
        for index in range(trim, len(actual)):
            left, right = offsets[index]
            left -= prefix_chars
            right -= prefix_chars
            if left >= span.end or right <= span.start:
                continue
            # Do not assign a token partially belonging to unweighted words.
            outside = clean_text[max(left, 0):max(0, min(right, span.start))]
            outside += clean_text[max(0, max(left, span.end)):min(len(clean_text), right)]
            if outside.strip():
                raise ValueError(f"Qwen Image 2.1 token crosses the boundary of {span.phrase!r}. Include the complete word in the weight annotation.")
            if index in owner:
                raise ValueError("Qwen Image 2.1 weighted phrases share a token. Separate the phrases with ordinary text.")
            owner.add(index)
            token_rows.append(index - trim)
        if not token_rows:
            raise ValueError(f"Qwen Image 2.1 found no encoded token for weighted phrase {span.phrase!r} (possibly truncated).")
        if span.weight != 1.0:
            bias = math.log(span.weight) if span.weight > 0 else ZERO_WEIGHT_BIAS
            biases.extend((row, bias) for row in token_rows)
    return token_count, tuple(biases)


class _QwenTargetAttentionBias:
    """Fuse one row-vector additive bias into target image query attention."""

    def __init__(self, target_count, total_count, weighted_rows, previous=None):
        self.target_count = target_count
        self.total_count = total_count
        self.weighted_rows = weighted_rows
        self.previous = previous
        self.cached_bias = None

    def __call__(self, original, q, k, v, heads, mask=None, **kwargs):
        if k.shape[1] == self.total_count:
            if q.ndim != 3 or q.shape[1] != self.target_count:
                raise ValueError("Qwen Image 2.1 target-image attention changed shape; cannot safely apply phrase weights.")
            if self.cached_bias is None or self.cached_bias.device != q.device or self.cached_bias.dtype != q.dtype:
                self.cached_bias = q.new_zeros((1, 1, 1, self.total_count))
                for index, bias in self.weighted_rows:
                    self.cached_bias[..., index] = bias
            if mask is None:
                mask = self.cached_bias
            else:
                import torch
                if mask.ndim == 2:
                    mask = mask.unsqueeze(0).unsqueeze(0)
                elif mask.ndim == 3:
                    mask = mask.unsqueeze(1)
                if mask.dtype == torch.bool:
                    mask = self.cached_bias.masked_fill(~mask, float("-inf"))
                else:
                    mask = mask + self.cached_bias.to(dtype=mask.dtype)
        if self.previous is not None:
            return self.previous(original, q, k, v, heads, mask=mask, **kwargs)
        return original(q, k, v, heads, mask=mask, **kwargs)


class _QwenPositiveDiffusionWrapper:
    """Install the attention override for one positive conditioning call."""

    def __init__(self, token_count, weighted_rows):
        self.token_count = token_count
        self.weighted_rows = weighted_rows

    def __call__(self, executor, x, timestep, context, ref_latents=None, image_slots=None, transformer_options=None, **kwargs):
        from comfy.ldm.qwen_image21.model import QwenImage21Transformer2DModel

        if not isinstance(executor.class_obj, QwenImage21Transformer2DModel):
            raise ValueError("Qwen Image 2.1 phrase weighting was sampled using a different MODEL architecture.")
        if context.shape[1] != self.token_count:
            raise ValueError("Qwen Image 2.1 conditioning token count changed after Phrase Weighting.")
        refs = list(ref_latents or [])
        slots = (list(image_slots or []) + [self.token_count] * len(refs))[:len(refs)]
        ref_lengths = [r.shape[-2] * r.shape[-1] for r in refs]
        target_count = x.shape[-2] * x.shape[-1]
        total_count = self.token_count + sum(ref_lengths) + target_count
        weighted = tuple(
            (row + sum(length for slot, length in zip(slots, ref_lengths) if slot <= row), bias)
            for row, bias in self.weighted_rows
        )
        opts = dict(transformer_options or {})
        opts["optimized_attention_override"] = _QwenTargetAttentionBias(
            target_count, total_count, weighted, opts.get("optimized_attention_override")
        )
        return executor(x, timestep, context, ref_latents, image_slots, opts, **kwargs)


def attach_positive_hook(conditioning, token_count, weighted_rows):
    if not weighted_rows:
        return conditioning
    import comfy.hooks
    from comfy.patcher_extension import WrappersMP

    hook = comfy.hooks.TransformerOptionsHook(
        {"wrappers": {WrappersMP.DIFFUSION_MODEL: {HOOK_ID: [_QwenPositiveDiffusionWrapper(token_count, weighted_rows)]}}},
        hook_scope=comfy.hooks.EnumHookScope.HookedOnly,
    )
    hook.hook_id = HOOK_ID
    group = comfy.hooks.HookGroup()
    group.add(hook)
    for _, metadata in conditioning:
        prior = metadata.get("hooks")
        if prior is not None and any(getattr(item, "hook_id", None) == HOOK_ID for item in prior.hooks):
            raise ValueError("Qwen Image 2.1 already has a Style String Injector phrase hook; refusing a duplicate.")
    return comfy.hooks.set_hooks_for_conditioning(conditioning, group)


def strip_own_hook(conditioning):
    """Remove only this node's Qwen hook from the Zero Out branch."""
    output = []
    for tensor, metadata in conditioning:
        updated = dict(metadata)
        existing = updated.get("hooks")
        if existing is not None and any(getattr(h, "hook_id", None) == HOOK_ID for h in existing.hooks):
            new_hooks = existing.clone()
            for hook in tuple(new_hooks.hooks):
                if getattr(hook, "hook_id", None) == HOOK_ID:
                    new_hooks.remove(hook)
            if len(new_hooks):
                updated["hooks"] = new_hooks
            else:
                updated.pop("hooks", None)
        output.append([tensor, updated])
    return output


def encode_qwen21(model, clip, clean_text, spans):
    """Return unchanged model and positive conditioning with a scoped hook."""
    if not is_qwen21_model(model):
        raise ValueError("Qwen Image 2.1 Phrase Weighting requires the matching MODEL input.")
    if not is_qwen21_clip(clip):
        raise ValueError("Qwen Image 2.1 Phrase Weighting requires CLIP type qwen_image (qwen3vl_8b).")
    tokens = clip.tokenize(clean_text, prevent_empty_text=True)
    cond = clip.encode_from_tokens_scheduled(tokens)
    token_count, weighted_rows = _weighted_rows(clean_text, spans, tokens, cond, _offset_tokenizer())
    return model, attach_positive_hook(cond, token_count, weighted_rows)

"""Phrase weighting for selected, *verified* ComfyUI encoder/model pairs.

This module is intentionally isolated from the style gallery and imported lazily.
Krea 2 implementation follows the MIT-licensed image-query/text-key attention
odds approach from capitan01R / perfectgf's Krea2 Enhancer (2026), adapted for
VicNodes and guarded against incompatible model/tokenizer layouts.

MOSS uses ComfyUI's native `context_attention_bias` conditioning field when
provided by the diffusion model.  No upstream GPL-licensed code is bundled.
"""

from __future__ import annotations

import inspect
from functools import lru_cache
import logging
import math
import re
from dataclasses import dataclass
from pathlib import Path

LOG = logging.getLogger("VicNodes.StyleStringInjector")
WEIGHT_MARKER = re.compile(r"\((?P<phrase>[^()]+):(?P<weight>[+-]?(?:\d+(?:\.\d*)?|\.\d+))\)")
COLON_GROUP = re.compile(r"\([^()]*:[^()]*\)")
KREA_PREFIX = (
    "<|im_start|>system\n"
    "Describe the image by detailing the color, shape, size, texture, quantity, "
    "text, spatial relationships of the objects and background:"
    "<|im_end|>\n<|im_start|>user\n"
)
KREA_SUFFIX = "<|im_end|>\n<|im_start|>assistant\n"
KREA_TOKEN_KEY = "qwen3vl_4b"
KREA_WIDTH = 12 * 2560
ATTENTION_TAG = "vic_si_phrase_attention"


@dataclass(frozen=True)
class WeightedSpan:
    phrase: str
    weight: float
    start: int
    end: int


def parse_phrases(text: str) -> tuple[str, tuple[WeightedSpan, ...]]:
    """Strip flat annotations and track exact offsets, not fuzzy phrase searches."""
    # Detect weighted annotations inside another group *before* stripping
    # their markers.  Otherwise an inner annotation can be consumed while
    # leaving its outer parentheses behind (e.g. (very (eyes:1.5))).
    # Escaped parentheses are literal and do not change nesting depth.
    depth = 0
    escaped = False
    for index, char in enumerate(text):
        if escaped:
            escaped = False
            continue
        if char == "\\":
            escaped = True
            continue
        if char == "(":
            if depth > 0 and WEIGHT_MARKER.match(text, index):
                raise ValueError("Style String Injector: nested phrase weights are not supported.")
            depth += 1
        elif char == ")":
            depth = max(0, depth - 1)

    out = []
    spans = []
    cursor = 0
    length = 0
    for hit in WEIGHT_MARKER.finditer(text):
        if hit.start() and text[hit.start() - 1] == "\\":
            continue
        plain = text[cursor:hit.start()]
        out.append(plain)
        length += len(plain)
        phrase = hit.group("phrase")
        weight = float(hit.group("weight"))
        if not phrase.strip() or not math.isfinite(weight) or weight < 0.0:
            raise ValueError(f"Style String Injector: invalid phrase weight {hit.group(0)!r}; use a finite number >= 0.")
        spans.append(WeightedSpan(phrase, weight, length, length + len(phrase)))
        out.append(phrase)
        length += len(phrase)
        cursor = hit.end()
    out.append(text[cursor:])
    clean = "".join(out)
    # Reject likely mistyped weight annotations instead of silently treating
    # them as unweighted literal text (including unsupported nested weights).
    for mark in COLON_GROUP.finditer(clean):
        if mark.start() == 0 or clean[mark.start() - 1] != "\\":
            raise ValueError(f"Style String Injector: unsupported/malformed phrase annotation {mark.group(0)!r}.")
    if re.search(r"\([^()]*\([^()]*:[+-]?(?:\d|\.)", clean):
        raise ValueError("Style String Injector: nested phrase weights are not supported.")
    return clean, tuple(spans)


def has_active_weight(spans: tuple[WeightedSpan, ...]) -> bool:
    return any(span.weight != 1.0 for span in spans)


def _single_token_ids(tokens, expected_key=None):
    if not isinstance(tokens, dict) or len(tokens) != 1:
        raise ValueError("Phrase Attention requires a single Qwen text tokenizer, not a multimodal or mixed tokenizer.")
    key = next(iter(tokens))
    if expected_key is not None and key != expected_key:
        raise ValueError(f"Expected Krea 2 token key {expected_key!r}, got {key!r}.")
    batch = tokens[key]
    if not isinstance(batch, list) or len(batch) != 1:
        raise ValueError("Phrase Attention requires a single text token batch.")
    import numbers
    ids = []
    for item in batch[0]:
        if not isinstance(item, (tuple, list)) or not item or not isinstance(item[0], numbers.Integral):
            raise ValueError("Phrase Attention does not support image or custom embedding tokens in the prompt.")
        ids.append(int(item[0]))
    return ids


def _conditioning_length(cond):
    if not isinstance(cond, list) or not cond or not isinstance(cond[0], (list, tuple)):
        raise ValueError("Unexpected CONDITIONING layout for Phrase Attention.")
    tensor = cond[0][0]
    if getattr(tensor, "ndim", None) != 3 or tensor.shape[0] != 1:
        raise ValueError("Phrase Attention expects an unbatched [1, tokens, dimensions] CONDITIONING tensor.")
    length = int(tensor.shape[1])
    if any(int(item[0].shape[1]) != length for item in cond):
        raise ValueError("Phrase Attention does not support scheduled conditionings with varying token lengths.")
    return length


def _overlap_weights(spans, offsets, cond_len):
    """Build weight per conditioning row, refusing ambiguous token overlap."""
    weights = [1.0] * cond_len
    assigned = set()
    for span in spans:
        hit = []
        for pos, (start, end) in offsets.items():
            if start < span.end and end > span.start:
                hit.append(pos)
        if not hit:
            raise ValueError(f"Phrase {span.phrase!r} was not found in the encoded token positions (possibly truncated).")
        for pos in hit:
            if pos in assigned:
                raise ValueError("Two weighted phrases share a tokenizer token. Separate them with ordinary text.")
            assigned.add(pos)
            weights[pos] = span.weight
    return weights


@lru_cache(maxsize=1)
def _qwen_tokenizer_for_krea():
    """Load Krea 2's Qwen tokenizer from the real ComfyUI text-encoder path.

    ``comfy`` is a namespace package on supported ComfyUI installations;
    ``comfy.__file__`` may be None.  Resolve from qwen3vl.py instead.
    """
    from importlib import import_module
    from transformers import Qwen2TokenizerFast

    qwen_module = import_module("comfy.text_encoders.qwen3vl")
    source_file = getattr(qwen_module, "__file__", None)
    if not source_file:
        raise ValueError(
            "Krea 2 Phrase Attention: ComfyUI qwen3vl.py has no filesystem "
            "location; cannot safely locate its native tokenizer assets."
        )
    tokenizer_dir = Path(source_file).resolve().parent / "qwen25_tokenizer"
    if not tokenizer_dir.is_dir():
        raise ValueError(
            f"Krea 2 Phrase Attention: native Qwen tokenizer assets not found "
            f"at {tokenizer_dir}. Check your ComfyUI installation."
        )
    try:
        return Qwen2TokenizerFast.from_pretrained(
            str(tokenizer_dir), local_files_only=True
        )
    except (OSError, ValueError, TypeError) as exc:
        raise ValueError(
            "Krea 2 Phrase Attention: unable to load ComfyUI's local Qwen "
            "fast tokenizer for exact phrase offsets. No weighting was "
            "applied; check that the tokenizer assets are complete."
        ) from exc


def _krea_weights(clip, clean_text, spans, cond):
    """Verify actual CLIP tokens against the local tokenizer before using offsets."""
    ids = _single_token_ids(clip.tokenize(clean_text), KREA_TOKEN_KEY)
    hf = _qwen_tokenizer_for_krea()
    full = KREA_PREFIX + clean_text + KREA_SUFFIX
    encoded = hf(full, add_special_tokens=False, return_offsets_mapping=True)
    actual = [int(i) for i in encoded["input_ids"]]
    if actual != ids:
        raise ValueError("Krea 2 CLIP tokenizer does not match the installed Qwen tokenizer layout. No patch applied.")
    prefix = hf(KREA_PREFIX, add_special_tokens=False)["input_ids"]
    suffix = hf(KREA_SUFFIX, add_special_tokens=False)["input_ids"]
    p, s = len(prefix), len(suffix)
    if ids[:p] != prefix or ids[-s:] != suffix:
        raise ValueError("Krea 2 prompt's chat template does not match the expected format.")
    cond_len = _conditioning_length(cond)
    if cond_len != len(ids) - p:
        raise ValueError("Krea 2 conditioning rows do not align with the verified tokenizer output.")
    for entry in cond:
        if int(entry[0].shape[-1]) != KREA_WIDTH:
            raise ValueError("Krea 2 expected conditioning width 12 x 2560. Check the connected CLIP model.")
    offset = len(KREA_PREFIX)
    positions = {}
    for token_id in range(p, len(ids) - s):
        a, b = encoded["offset_mapping"][token_id]
        a = max(0, int(a) - offset)
        b = min(len(clean_text), int(b) - offset)
        if a < b:
            positions[token_id - p] = (a, b)
    return _overlap_weights(spans, positions, cond_len)


def _krea_model_block_count(model):
    try:
        dm = model.get_model_object("diffusion_model")
    except Exception:
        return None
    if not all(hasattr(dm, name) for name in ("txtfusion", "txtmlp", "blocks", "txtlayers", "txtdim")):
        return None
    if int(dm.txtlayers) != 12 or int(dm.txtdim) != 2560 or not len(dm.blocks):
        raise ValueError("Unsupported Krea 2 text-fusion variant (expected 12 x 2560).")
    return len(dm.blocks)


def _is_moss_model(model):
    try:
        dm = model.get_model_object("diffusion_model")
    except Exception:
        return False
    return hasattr(dm, "text_embedder") and hasattr(dm, "layers")


def _moss_core_available(model):
    if not _is_moss_model(model):
        return False
    dm = model.get_model_object("diffusion_model")
    try:
        return "context_attention_bias" in inspect.signature(type(dm)._forward).parameters
    except (AttributeError, TypeError, ValueError):
        return False


def _moss_weights(clip, clean_text, spans, cond):
    """Align Qwen3.5 BPE bytes to exact character spans, including duplicates."""
    import codecs
    ids = _single_token_ids(clip.tokenize(clean_text))
    empty = _single_token_ids(clip.tokenize(""))
    start = 0
    while start < min(len(ids), len(empty)) and ids[start] == empty[start]:
        start += 1
    end_keep = 0
    while end_keep < min(len(ids) - start, len(empty) - start) and ids[-1-end_keep] == empty[-1-end_keep]:
        end_keep += 1
    end = len(ids) - end_keep
    visible_len = _conditioning_length(cond)
    offset = len(ids) - visible_len
    if not 0 <= offset <= start < end <= len(ids):
        raise ValueError("MOSS tokenizer and conditioning dimensions do not align.")
    try:
        internal = getattr(clip.tokenizer, clip.tokenizer.clip)
        hf = internal.tokenizer
        pieces = hf.convert_ids_to_tokens(ids[start:end])
    except (AttributeError, TypeError, ValueError) as error:
        raise ValueError("MOSS requires its native Qwen3.5 tokenizer for exact phrase mapping.") from error
    # The Qwen tokenizer uses GPT2 byte-level BPE (no third-party token decoder).
    printables = [*range(33, 127), *range(161, 173), *range(174, 256)]
    alphabet = {chr(v): v for v in printables}
    alphabet.update({chr(256 + i): b for i, b in enumerate(v for v in range(256) if v not in printables)})
    dec = codecs.getincrementaldecoder("utf-8")(errors="replace")
    text = ""
    raw_spans = []
    for piece in pieces:
        a = len(text)
        try:
            value = bytes(alphabet[c] for c in piece)
        except KeyError as error:
            raise ValueError("MOSS tokenizer returned an unexpected special token inside the prompt.") from error
        text += dec.decode(value)
        raw_spans.append((a, max(len(text), a + 1)))
    if not text:
        raise ValueError("MOSS tokenizer produced an empty user-text span.")
    # The decoder's text must correspond to exactly one occurrence in the
    # clean source, or there is no safe way to assign attention to its rows.
    found = [m.start() for m in re.finditer(re.escape(text), clean_text)]
    if len(found) != 1:
        raise ValueError("Unable to uniquely align MOSS token bytes to the original prompt. No weighting applied.")
    shift = found[0]
    positions = {}
    for i, (a, b) in enumerate(raw_spans):
        pos = start + i - offset
        if 0 <= pos < visible_len:
            positions[pos] = (a + shift, b + shift)
    return _overlap_weights(spans, positions, visible_len)


def _make_krea_override(row_weights, prior_override, block_count):
    """Bias only image queries reading text keys; retain previous attention mode."""
    import torch
    biases = [(-80.0 if weight == 0.0 else math.log(weight)) for weight in row_weights]

    def call(original, *args, **kwargs):
        return prior_override(original, *args, **kwargs) if prior_override is not None else original(*args, **kwargs)

    def attention(original, q, k, v, heads, *args, **kwargs):
        opts = kwargs.get("transformer_options")
        if not (isinstance(opts, dict) and opts.get("block_type") == "single"
                and isinstance(opts.get("block_index"), int)
                and 0 <= opts["block_index"] < block_count
                and opts.get("total_blocks") == block_count
                and isinstance(opts.get("img_slice"), (tuple, list))
                and len(opts["img_slice"]) == 2 and kwargs.get("skip_reshape") is True):
            return call(original, q, k, v, heads, *args, **kwargs)
        length, total = map(int, opts["img_slice"])
        if length != len(biases) or total != q.shape[-2] or k.shape[-2] != total or v.shape[-2] != total:
            raise RuntimeError("Krea 2 Phrase Attention: sampled conditioning differs from weighted prompt; patch aborted.")
        if q.ndim != 4 or k.ndim != 4 or v.ndim != 4 or q.shape[-1] != k.shape[-1]:
            raise RuntimeError("Krea 2 Phrase Attention: unsupported attention head layout.")
        # ComfyUI samplers label each CFG chunk (0=positive, 1=negative).
        # A missing label must never silently turn into an all-batch patch.
        co = opts.get("cond_or_uncond")
        if not isinstance(co, (list, tuple)) or not co or k.shape[0] % len(co):
            raise RuntimeError(
                "Krea 2 Phrase Attention: cannot identify positive CFG rows "
                "(missing or invalid cond_or_uncond). Disable Phrase Weighting "
                "or use a compatible ComfyUI sampler."
            )
        if any(type(kind) is not int or kind not in (0, 1) for kind in co):
            raise RuntimeError("Krea 2 Phrase Attention: unsupported cond_or_uncond values.")
        row_size = k.shape[0] // len(co)
        text_args = dict(kwargs)
        img_args = dict(kwargs)
        mask = kwargs.get("mask")
        if mask is not None and mask.shape[-2] not in (1, total):
            raise RuntimeError("Krea 2 Phrase Attention: incompatible upstream attention mask.")
        if mask is not None:
            text_args["mask"] = mask if mask.shape[-2] == 1 else mask[..., :length, :]
            img_args["mask"] = mask if mask.shape[-2] == 1 else mask[..., length:, :]
        text_out = call(original, q[..., :length, :], k, v, heads, *args, **text_args)
        orig_dim = int(q.shape[-1])
        padded_dim = (orig_dim + 8) // 8 * 8  # add at least one Q/K/V slot, align to 8
        added = padded_dim - orig_dim
        qi = q[..., length:, :]
        # Extra dimensions implement logit + log(weight) without a dense
        # [query x key] mask, retaining scalable optimized attention backends.
        qe = torch.zeros((*qi.shape[:-1], added), dtype=qi.dtype, device=qi.device)
        qe[..., 0] = 1
        ke = torch.zeros((*k.shape[:-1], added), dtype=k.dtype, device=k.device)
        ve = torch.zeros((*v.shape[:-1], added), dtype=v.dtype, device=v.device)
        bias_tensor = torch.tensor(biases, device=k.device, dtype=k.dtype)
        for i, kind in enumerate(co):
            if kind == 0:
                ke[i * row_size:(i + 1) * row_size, :, :length, 0] = bias_tensor / (orig_dim ** -0.5)
        img_args["scale"] = orig_dim ** -0.5
        result = call(original, torch.cat((qi, qe), dim=-1), torch.cat((k, ke), dim=-1),
                      torch.cat((v, ve), dim=-1), heads, *args, **img_args)
        if kwargs.get("skip_output_reshape", False):
            if result.ndim != 4 or result.shape[-1] != padded_dim:
                raise RuntimeError("Krea 2 Phrase Attention: backend returned incompatible head layout.")
            result = result[..., :orig_dim]
            return torch.cat((text_out, result), dim=-2)
        if result.ndim != 3 or result.shape[-1] != int(heads) * padded_dim:
            raise RuntimeError("Krea 2 Phrase Attention: backend returned incompatible tensor width.")
        result = result.reshape(result.shape[0], result.shape[1], int(heads), padded_dim)[..., :orig_dim]
        result = result.reshape(result.shape[0], result.shape[1], int(heads) * orig_dim)
        return torch.cat((text_out, result), dim=1)

    setattr(attention, ATTENTION_TAG, True)
    return attention


def _apply_krea(model, clip, clean_text, spans):
    blocks = _krea_model_block_count(model)
    if blocks is None:
        raise ValueError("MODEL is not a supported Krea 2 diffusion model.")
    cond = clip.encode_from_tokens_scheduled(clip.tokenize(clean_text))
    if not has_active_weight(spans):
        return model, cond
    weights = _krea_weights(clip, clean_text, spans, cond)
    if not any(w != 1.0 for w in weights):
        return model, cond
    prior = model.model_options.get("transformer_options", {}).get("optimized_attention_override")
    if getattr(prior, ATTENTION_TAG, False) or getattr(prior, "krea2_phrase_attention_weighting", None):
        raise ValueError("MODEL already contains a phrase-attention patch. Remove the duplicate weighting node.")
    patched = model.clone()
    # Do not mutate the source ModelPatcher nested dictionaries, even if clone()
    # is implemented as a shallow copy by a particular ComfyUI release.
    patched.model_options = dict(patched.model_options)
    opts = dict(patched.model_options.get("transformer_options", {}))
    opts["optimized_attention_override"] = _make_krea_override(weights, prior, blocks)
    patched.model_options["transformer_options"] = opts
    return patched, cond


def _apply_moss(model, clip, clean_text, spans):
    if not _moss_core_available(model):
        raise ValueError("MOSS-Image requires ComfyUI core with native context_attention_bias; update ComfyUI or disable Phrase Weighting.")
    tokens = clip.tokenize(clean_text)
    cond = clip.encode_from_tokens_scheduled(tokens)
    if not has_active_weight(spans):
        return model, cond
    weights = _moss_weights(clip, clean_text, spans, cond)
    if not any(w != 1.0 for w in weights):
        return model, cond
    import torch
    bias = torch.tensor([(-80.0 if w == 0.0 else math.log(w)) for w in weights], dtype=torch.float32).unsqueeze(0)
    # Metadata attaches bias to ONLY this positive conditioning. ComfyUI core
    # consumes this in the text-key attention path; MODEL stays unmodified.
    output = []
    for tensor, metadata in cond:
        data = dict(metadata)
        if "context_attention_bias" in data:
            raise ValueError("Positive conditioning already carries a MOSS attention bias: refusing duplicate patch.")
        data["context_attention_bias"] = bias
        output.append([tensor, data])
    return model, output


def native_clip_support(clip) -> bool:
    """Return True only for SDXL CLIP-L+G, not single CLIP or Flux/T5."""
    try:
        keys = set(clip.tokenize("probe phrase weighting"))
    except Exception:
        return False
    return keys == {"l", "g"}


def encode_weighted(model, clip, full_positive: str):
    """Return (MODEL, positive CONDITIONING, architecture name), fail closed."""
    from nodes import CLIPTextEncode
    clean, spans = parse_phrases(full_positive)
    # v1.2.0: Enable is transparent when the combined positive text has
    # no weighted phrases. Do NOT inspect architecture or modify MODEL.
    if not spans:
        return model, CLIPTextEncode().encode(clip, full_positive)[0], "No phrase weights (native passthrough)"
    # (phrase:1.0) is neutral: remove only the markup, without a patch or
    # support check, even with unrelated MODEL types.
    if not has_active_weight(spans):
        return model, CLIPTextEncode().encode(clip, clean)[0], "Neutral phrase weights (native passthrough)"
    from .ideogram4_phrase_attention import is_ideogram4_model, apply_ideogram4
    if model is not None and is_ideogram4_model(model):
        patched, cond = apply_ideogram4(model, clip, clean, spans)
        return patched, cond, "Ideogram 4 / 4.6"
    from .qwen21_phrase_attention import is_qwen21_model, is_qwen21_clip, encode_qwen21
    if model is not None and is_qwen21_model(model):
        patched, cond = encode_qwen21(model, clip, clean, spans)
        return patched, cond, "Qwen Image 2.1"
    if model is None and is_qwen21_clip(clip):
        raise ValueError("Qwen Image 2.1 Phrase Weighting needs the matching MODEL connected to Style String Injector.")
    if model is not None and _krea_model_block_count(model) is not None:
        patched, cond = _apply_krea(model, clip, clean, spans)
        return patched, cond, "Krea 2"
    if model is not None and _is_moss_model(model):
        if not _moss_core_available(model):
            raise ValueError("MOSS-Image detected, but this ComfyUI core lacks native context_attention_bias (merged 2026-10-23). Update ComfyUI or disable Phrase Weighting.")
        patched, cond = _apply_moss(model, clip, clean, spans)
        return patched, cond, "MOSS-Image"
    if native_clip_support(clip):
        if model is not None:
            config = getattr(getattr(model, "model", None), "model_config", None)
            if config is None or type(config).__name__ not in {"SDXL", "SDXLRefiner"}:
                raise ValueError("CLIP-L+G is compatible, but connected MODEL was not verified as SDXL/Illustrious. Disconnect MODEL or use a matching SDXL MODEL.")
        # Leave non-neutral weights in the source text for native CLIP parser.
        # For entirely neutral annotations, use clean text to ensure true 1.0.
        text = full_positive if has_active_weight(spans) else clean
        return model, CLIPTextEncode().encode(clip, text)[0], "Native CLIP"
    raise ValueError(
        "Style String Injector Phrase Weighting: unsupported MODEL/CLIP architecture. "
        "Currently supported: Krea 2 (12x2560), MOSS-Image (native attention bias), "
        "SDXL/Illustrious CLIP-L+G, Qwen Image 2.1 (text-only), and Ideogram 4 / 4.6. "
        "Connect both MODEL and matching CLIP, or disable Phrase Weighting for native passthrough."
    )

"""VicNodes Style String Injector — native conditioning + opt-in Phrase Attention."""

from __future__ import annotations

from .style_library import list_style_names, merged_positive, style_fingerprint


class StyleStringInjector:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "clip": ("CLIP", {"tooltip": "Text encoder for both prompts."}),
                "style": (list_style_names(), {"default": "None", "tooltip": "Paired text/image style, or None."}),
                "inject_position": (["Before", "After"], {"default": "Before", "tooltip": "Inject the style before/after the positive prompt."}),
                "positive": ("STRING", {"multiline": True, "default": "", "dynamicPrompts": True,
                                       "tooltip": "Positive prompt. With Phrase Weighting enabled, use (phrase:1.5)."}),
                "negative": ("STRING", {"multiline": True, "default": "", "dynamicPrompts": True,
                                       "tooltip": "Negative prompt. Never receives style or Phrase Attention."}),
                # Append after v1.0 serialized inputs to preserve old widgets_values.
                "phrase_weighting": (["Disable", "Enable"], {"default": "Disable",
                                     "tooltip": "Enable model-specific Phrase Attention for (phrase:weight). "
                                                "Requires MODEL for Krea 2/MOSS/Qwen 2.1/Ideogram 4 when weights are active. "
                                                "No weights = native passthrough."}),
            },
            "optional": {
                # Keep preview before MODEL: v1.0 frontend finds it by name.
                "preview": ("STRING", {"multiline": True, "default": "",
                                       "tooltip": "Read-only combined positive prompt. Connected STRING inputs show the last executed result."}),
                "model": ("MODEL", {"tooltip": "Optional diffusion MODEL. Required for Krea 2, MOSS, Qwen Image 2.1, Ideogram 4 / 4.6 weighting."}),
            }
        }

    # Original outputs MUST remain in exactly the same order.
    RETURN_TYPES = ("CONDITIONING", "CONDITIONING", "CONDITIONING", "MODEL")
    RETURN_NAMES = ("Conditioning Positive", "Conditioning Negative", "Conditioning Zero Out", "MODEL")
    OUTPUT_TOOLTIPS = (
        "Positive conditioning, with style and optional phrase attention.",
        "Native CLIPTextEncode of untouched negative prompt.",
        "Native ConditioningZeroOut of the positive conditioning, without extra attention-bias metadata.",
        "Model with Phrase Attention if needed, or original MODEL passthrough; None when disconnected.",
    )
    FUNCTION = "encode"
    CATEGORY = "VicNodes/Style String Injector"
    DESCRIPTION = "Visual style injection and native positive/negative/zero conditionings, plus opt-in architecture-aware Phrase Attention."

    @classmethod
    def IS_CHANGED(cls, style="None", **kwargs):
        return style_fingerprint(style)

    def encode(self, clip, style, inject_position, positive, negative, phrase_weighting="Disable", preview="", model=None):
        from nodes import CLIPTextEncode, ConditioningZeroOut

        full_positive = merged_positive(style, inject_position, positive)
        text_encoder = CLIPTextEncode()
        if phrase_weighting == "Enable":
            from .phrase_attention import encode_weighted
            patched_model, pos_conditioning, architecture = encode_weighted(model, clip, full_positive)
        else:
            # Precise v1.0 path: native encoder sees the *unmodified* v1.0 text.
            pos_conditioning = text_encoder.encode(clip, full_positive)[0]
            patched_model = model
        neg_conditioning = text_encoder.encode(clip, negative or "")[0]
        zero_conditioning = ConditioningZeroOut().zero_out(pos_conditioning)[0]
        # The Qwen Image 2.1 phrase hook belongs exclusively to Positive.
        # Native ZeroOut retains metadata, so remove only our hook from it.
        if phrase_weighting == "Enable" and architecture == "Qwen Image 2.1":
            from .qwen21_phrase_attention import strip_own_hook
            zero_conditioning = strip_own_hook(zero_conditioning)
        # Native MOSS encodes key-bias as positive-only metadata. Strip that
        # metadata from zero-out so its result is actually a neutral branch.
        if isinstance(zero_conditioning, list):
            zero_conditioning = [
                [tensor, {k: v for k, v in metadata.items() if k != "context_attention_bias"}]
                for tensor, metadata in zero_conditioning
            ]
        # Frontend-only execution feedback. When `positive` is fed by an external
        # STRING (e.g. Keyword Wildcard Processor), its widget no longer contains
        # the resolved runtime value. ComfyUI's normal `ui` channel lets the
        # preview display the exact combined positive text after execution.
        # Keep all four original result slots and their types unchanged.
        return {
            "ui": {
                "vic_si_preview": [full_positive],
                "vic_si_style": [style],
                "vic_si_inject_position": [inject_position],
            },
            "result": (pos_conditioning, neg_conditioning, zero_conditioning, patched_model),
        }

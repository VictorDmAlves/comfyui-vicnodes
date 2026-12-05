<div align="center">

# Style String Injector
**Browse visual styles, inject their prompts, and encode conditioning with native ComfyUI nodes.**

![Style String Injector Workflow](./images/main.png)

</div>

Style String Injector is a VicNodes module that combines an editable positive prompt with a selected style from a local text-and-image library. The gallery displays the style's reference image and the exact text to be injected before applying it.

Also, it has a optional `(phrase:weight)` attention control (passing a `MODEL` output), positive/negative encoders and zero-conditioning output.

The Phrase feature supports **Krea2, MOSS, Qwen Image 2.1 and SDXL** models.

## Latest release

### 1.1.2
- Qwen Image 2.1 / Turbo (text-only): weights are mapped to verified `qwen3vl_8b` token positions and applied as `log(weight)` to target-image attention scores for selected text keys, using a **positive-conditioning-only** hook. Native prefix KV caching is preserved; the diffusion MODEL is returned unchanged, including quantized variants when their native ComfyUI architecture matches.
- No active weights: with `phrase_weighting = Enable` and no `(phrase:weight)` annotations, the encoder follows the original path and passes the MODEL through without any architecture check. Expressions weighted `1.0` are normalized to plain text without installing patches.
- Zero Out safety: Qwen's phrase hook is removed from the zeroed conditioning (without removing unrelated hooks). Negative conditioning remains untouched and uses native encoding.
- Qwen scope: text-only conditioning inside Style String Injector. Native Qwen Image 2.1 reference-image editing (with `TextEncodeQwenImage21` + images/VAE) is **not** provided by this node. No universal Qwen-family support is claimed.

## Features

- Searchable style selector, with **None** selected by default.
- **Select Style** gallery with reference images, full injected prompt, search, and **Refresh Styles**.
- Style injection **Before** or **After** the positive text; the negative text is independent.
- Live, read-only **Preview** of the combined positive prompt.
- Three original conditioning outputs in their original order, plus an optional `MODEL` output.
- **Phrase Weighting**, opt-in and architecture-aware; otherwise identical to encoding.
- Native ComfyUI `CLIPTextEncode` and `ConditioningZeroOut` where applicable.

## Inputs

| Input | Description |
| --- | --- |
| `clip` | Text encoder for positive and negative conditioning. |
| `style` | Paired local style name; **None** disables injection. |
| `inject_position` | **Before** (default) or **After** the user-written positive text. |
| `positive` | Editable positive prompt. When enabled, supports `(phrase:1.5)` annotations. |
| `negative` | Editable negative prompt; style and phrase weighting never modify this text. |
| `phrase_weighting` | **Disable** (default) / **Enable** (architecture-specific weighting). |
| `preview` | Read-only combined text display managed by the frontend. |
| `model` *(optional)* | Diffusion model for Krea 2, MOSS or Qwen Image 2.1 weighting. Use the same `MODEL` returned by this node for sampling. |

## Outputs

| Output | Description |
| --- | --- |
| `Conditioning Positive` | Encoded positive text including injected style, optionally weighted. |
| `Conditioning Negative` | Native encoding of negative text, without style or phrase weighting. |
| `Conditioning Zero Out` | Native `ConditioningZeroOut` of the positive conditioning; any positive-only MOSS attention bias is removed from the zeroed output. |
| `MODEL` | Patched clone when required (Krea 2); unchanged input MODEL for MOSS, Qwen Image 2.1 and native CLIP weighting. Can be empty if no MODEL is connected. |

## Phrase Attention
Example positive prompt:

```text
A realistic photograph of a woman with
(amber eyes:1.5),
(short curly hair:1.3),
(deep ebony skin:1.4),
natural window lighting.
```

When enabled, the module parses flat `(phrase:weight)` expressions in the **combined positive text**, including the selected style's `.txt` file. Each annotation's parentheses and numerical suffix are removed before encoding on Krea2/MOSS; the original phrase is retained. Exact phrase positions are aligned to tokens, including when a phrase appears multiple times.

The native SDXL encoder receives the annotated text and uses its established CLIP-weighting implementation.

| Weight | Effect |
| --- | --- |
| `1.0` | Neutral. No attention adjustment. |
| `0.0` | Strong suppression of the phrase's text-key attention odds. |
| `0.0`–`1.0` | Reduced attention priority. |
| Above `1.0` | Increased attention priority. |

Weights are **relative attention multipliers**, not guarantees of proportional visual change. Only nonnegative, finite numeric weights are supported. Nested or overlapping weights, unsupported/malformed annotations and ambiguous token alignment cause a descriptive error instead of silently ignoring the requested adjustment.

### Model support
| Architecture | Mechanism | Requirements |
| --- | --- | --- |
| **Krea2 Turbo / RAW** | `log(weight)` on image-query → selected text-key attention odds in shared DiT blocks, preserving unweighted text-query attention. | Connected Krea 2 `MODEL`, matching Qwen3-VL CLIP (12 × 2560), model output wired to sampler. |
| **MOSS-Image** | Per-text-token `log(weight)` via ComfyUI's native `context_attention_bias` conditioning. The `MODEL` itself is not patched. | Native MOSS `MODEL` and Qwen3.5 CLIP, ComfyUI core with `context_attention_bias` support (merged 2026-10-23). |
| **SDXL / Illustrious** | ComfyUI CLIP-L + CLIP-G native prompt-weight encoding. | Compatible SDXL CLIP; `MODEL` optional. If provided, it must be recognized as SDXL. |
| **Qwen Image 2.1 / Turbo (text-only)** | Verified `qwen3vl_8b` token offsets + conditioning-scoped attention-score bias (`log(weight)`) on target-image queries, preserving native KV-prefix caching. | Native Qwen Image 2.1 diffusion `MODEL` and matching `qwen_image` CLIP, no reference-image inputs. |

The displayed `Preview` intentionally shows the combined **editable source text**, including any `(phrase:weight)` markup. Internally, Krea2 and MOSS encode annotation-free text.

**Wiring:** Connect the final MODEL chain (including LoRA loaders) to this node, connect the correct CLIP, then use **both** the node's `MODEL` and `Conditioning Positive` outputs with the sampler. For MOSS or SDXL, the returned MODEL is simply the unchanged connected model. Connect `Conditioning Negative` or `Conditioning Zero Out` as needed.

## Style Library

Add a UTF-8 `.txt` file and a reference image with the **same filename stem** to:

`modules/style_string_injector/styles/`

```text
styles/
├── Vintage Photo.txt
├── Vintage Photo.webp
├── Soft Daylight.txt
└── Soft Daylight.png
```

The filename becomes the name shown in the style selector and gallery. Supported image formats are `.png`, `.jpg`, `.jpeg`, and `.webp`. Only complete text-and-image pairs appear in the library; `None` is always available.

Click **Select Style** to browse styles. Hover over an entry to preview its image and full injection text, then **click a style to apply it immediately**, or use **Apply Style** to apply whichever style is currently previewed. Use the search field to narrow the list, or **Refresh Styles** after adding or editing files in the styles directory. The gallery is read-only: styles are managed directly in the folder.

**Note:** The style is injected only into the positive text. `Before` and `After` control its position relative to that text; the negative text and its conditioning remain independent. A missing or invalid selected style must be corrected in the styles directory before execution.

## Sources

- [ComfyUI Z-Image PowerNodes — martin-rizzo](https://github.com/martin-rizzo/ComfyUI-ZImagePowerNodes) — original style browser and injection inspiration.
- [ComfyUI-Krea2-Enhancer — capitan01R / perfectgf](https://github.com/perfectgf/ComfyUI-Krea2-Enhancer) — MIT-licensed Krea 2 attention-odds weighting design, token offset alignment and validation guidance. See [Third-Party Notices](./THIRD_PARTY_NOTICES.md).
- [ComfyUI-MOSS-PromptWeight — levzzz5154](https://github.com/levzzz5154/ComfyUI-MOSS-PromptWeight) — reference research on Qwen3.5 token weighting and MOSS attention (GPL-3.0 project; no code copied into VicNodes).
- [ComfyUI KJNodes — kijai](https://github.com/kijai/ComfyUI-KJNodes) — architecture-specific Krea 2 and MOSS weighting reference (GPL-3.0; no code copied).
- [ComfyUI core](https://github.com/Comfy-Org/ComfyUI/blob/master/nodes.py) — native `CLIPTextEncode`, `ConditioningZeroOut` and model patching interfaces.
- [Qwen Image 2.1 native model and attention — ComfyUI](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy/ldm/qwen_image21/model.py) — block-causal attention, prefix caching and `optimized_attention_override` interface.
- [Qwen Image 2.1 native text encoder — ComfyUI](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy/text_encoders/qwen_image21.py) — Qwen3-VL tokenization and system/user-template trimming.
- [ComfyUI Qwen Image 2.1 Enhancer — capitan01R](https://github.com/AugmentedRealityCat/ComfyUI-qwen_img_2_1_enhancer) — MIT-licensed reference for Qwen 2.1 phrase alignment and conditioning-scoped attention bias. See [Third-Party Notices](./THIRD_PARTY_NOTICES.md).
- [ComfyUI MOSS attention bias PR #17320](https://github.com/Comfy-Org/ComfyUI/pull/17320) — native `context_attention_bias`, merged October 23, 2026.
- [ComfyUI frontend extension documentation](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/docs/extensions/core.md) — extension and UI integration.
- [ComfyUI widget serialization guidance](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/docs/WIDGET_SERIALIZATION.md) — workflow serialization behavior.

## License

See the [VicNodes LICENSE](../../LICENSE).
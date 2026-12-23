<div align="center">

# Style String Injector
**Browse visual styles, inject their prompts, and encode conditioning with native ComfyUI nodes.**

![Style String Injector Workflow](./images/main.png)

</div>

Style String Injector combines your positive prompt with a selected style from a local text-and-image library. Browse reference images, inspect the exact text to be injected, and choose whether the style appears before or after your prompt.

The node also provides native positive and negative conditioning, a Zero Out output, and optional architecture-aware Phrase Weighting using `(phrase:weight)` syntax. Dedicated implementations are available for Krea 2, MOSS-Image, SDXL/Illustrious, Qwen Image 2.1, and experimental Ideogram 4 / 4.6 support.

## Latest release

### 1.3.1
- Collection of security updates made since version 1.1.4.
- Fixed nested (phrase:weight) expressions being partially parsed instead of rejected, preventing incorrect prompt encoding.
- Hardened the local style library by rejecting symbolic links, directory junctions, and files outside styles/.
- Improved style-library error handling and added clear responses when the gallery cannot access its files.
- Added strict Krea 2 CFG-row validation to prevent phrase weights from being applied to negative/unconditional branches when the sampler does not provide valid conditioning metadata.
- Preserved all existing node identifiers, inputs, outputs, default values, style-gallery behavior, and supported Phrase Weighting architectures.

### 1.1.4
- Ideogram 4 and Ideogram 4.6 optional per-phrase weighting with `(phrase:weight)` in the combined positive text, including selected styles and externally connected prompts.
- For Ideogram 4.6, the attention patch accounts for the three assistant-template tokens removed when reference latents are supplied downstream.

### 1.1.3
- Create a way to connect a `String` input directly to the "Positive" field within the node, ensuring the text preview is displayed correctly; the Workflow must be run first to update the preview.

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
| `positive` | Editable positive prompt or connected `STRING` input from a processor such as Keyword Wildcard Processor; when weighting is enabled, supports `(phrase:1.5)` annotations. |
| `negative` | Editable negative prompt; style and phrase weighting never modify this text. |
| `phrase_weighting` | **Disable** (default, v1.0 behavior) / **Enable** (architecture-specific weighting). |
| `preview` | Read-only combined text display. Local edits update live; connected positive text shows the combined result from the most recent successful execution. |
| `model` *(optional)* | Diffusion model for Krea 2, MOSS, Qwen Image 2.1 or Ideogram 4 / 4.6 weighting. Connect its `MODEL` output to the sampler; without active weights, it is passed through unchanged. |

## Outputs

| Output | Description |
| --- | --- |
| `Conditioning Positive` | Encoded positive text including injected style, optionally weighted. |
| `Conditioning Negative` | Native encoding of negative text, without style or phrase weighting. |
| `Conditioning Zero Out` | Native `ConditioningZeroOut` of the positive conditioning; any positive-only MOSS attention bias is removed from the zeroed output. |
| `MODEL` | Patched clone when required (Krea 2, Ideogram 4 / 4.6); unchanged input MODEL for MOSS, Qwen Image 2.1 and native CLIP weighting. Can be empty if no MODEL is connected. |

## Phrase Attention

Example positive prompt:

```text
A realistic photograph of a woman with
(amber eyes:1.5),
(short curly hair:1.3),
(deep ebony skin:1.4),
natural window lighting.
```

When enabled with active annotations, the module parses flat `(phrase:weight)` expressions in the **combined positive text**, including the selected style's `.txt` file. Each annotation's parentheses and numerical suffix are removed before encoding on Krea 2/MOSS; the original phrase is retained. Exact phrase positions are aligned to tokens, including when a phrase appears multiple times. The native SDXL encoder receives the annotated text and uses its established CLIP-weighting implementation. Ideogram 4 / 4.6 receives annotation-free text after verified token alignment.

| Weight | Effect |
| --- | --- |
| `1.0` | Neutral. No attention adjustment. |
| `0.0` | Strong suppression of the phrase's text-key attention odds. |
| `0.0`–`1.0` | Reduced attention priority. |
| Above `1.0` | Increased attention priority. |

Phrase weights are model-specific attention modifiers, not guarantees of proportional visual changes. Only finite, nonnegative numeric weights are supported.

Use flat `(phrase:weight)` expressions. Nested annotations are not supported and may be parsed incorrectly in the current release. Avoid overlapping weighted phrases until the parser validation is updated. Unsupported or malformed annotations may raise an error.

### Model support

| Architecture | Mechanism | Requirements |
| --- | --- | --- |
| **Krea 2 Turbo / RAW** | `log(weight)` on image-query → selected text-key attention odds in shared DiT blocks, preserving unweighted text-query attention. | Connected Krea 2 `MODEL`, matching Qwen3-VL CLIP (12 × 2560), model output wired to sampler. |
| **MOSS-Image** | Per-text-token `log(weight)` via ComfyUI's native `context_attention_bias` conditioning. The `MODEL` itself is not patched. | Native MOSS `MODEL` and Qwen3.5 CLIP, ComfyUI core with `context_attention_bias` support (merged 2026-10-23). |
| **SDXL / Illustrious** | ComfyUI CLIP-L + CLIP-G native prompt-weight encoding. | Compatible SDXL CLIP; `MODEL` optional. If provided, it must be recognized as SDXL. |
| **Qwen Image 2.1 / Turbo (text-only)** | Verified `qwen3vl_8b` token offsets + conditioning-scoped attention-score bias (`log(weight)`) on target-image queries, preserving native KV-prefix caching. | Native Qwen Image 2.1 diffusion `MODEL` and matching `qwen_image` CLIP, no reference-image inputs. GPU validation required. |
| **Ideogram 4 / 4.6** | Verified Qwen3-VL token offsets, fixed-unit value scaling for weights below 1, additive text-key attention bias for weights above 1, in the Ideogram self-attention layers. Model is cloned. | Native Ideogram 4 / 4.6 MODEL and matching `ideogram4` text-only CLIP, patched MODEL wired to sampler. Experimental; GPU verification pending. |
| **Flux / Flux Klein, original Qwen Image / Edit (non-2.1), Z-Image** | **Not supported.** | Without active weights, Enable passes through normally; with active weights, unsupported architectures raise an error. |

The displayed `Preview` intentionally shows the combined **source text**, including any `(phrase:weight)` markup. When `positive` is connected externally, it shows the last executed runtime text rather than the hidden input widget value. Internally, Krea 2 and MOSS encode annotation-free text.

**Wiring:** Connect the final MODEL chain (including LoRA loaders) to this node, connect the correct CLIP, then use **both** the node's `MODEL` and `Conditioning Positive` outputs with the sampler. For MOSS, Qwen Image 2.1, or SDXL, the returned MODEL is simply the unchanged connected model. For Ideogram 4 / 4.6, it is a clone with attention wrappers on its 34 transformer layers. Connect `Conditioning Negative` or `Conditioning Zero Out` as needed.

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

**Security note:** Style files are stored locally, but the gallery exposes their text and preview images to clients with access to the ComfyUI server. Do not include credentials, private information, or other sensitive content in style files. Use regular files inside the styles directory rather than symbolic links to external locations.

## Sources

- [ComfyUI Z-Image PowerNodes — martin-rizzo](https://github.com/martin-rizzo/ComfyUI-ZImagePowerNodes) — original style browser and injection inspiration.
- [ComfyUI-Krea2-Enhancer — capitan01R / perfectgf](https://github.com/perfectgf/ComfyUI-Krea2-Enhancer) — MIT-licensed Krea 2 attention-odds weighting design, token offset alignment and validation guidance. See [Third-Party Notices](./THIRD_PARTY_NOTICES.md).
- [ComfyUI-MOSS-PromptWeight — levzzz5154](https://github.com/levzzz5154/ComfyUI-MOSS-PromptWeight) — reference research on Qwen3.5 token weighting and MOSS attention (GPL-3.0 project; no code copied into VicNodes).
- [ComfyUI KJNodes — kijai](https://github.com/kijai/ComfyUI-KJNodes) — architecture-specific Krea 2 and MOSS weighting reference (GPL-3.0; no code copied).
- [KJNodes Ideogram 4 Prompt Weight - kijai](https://github.com/kijai/ComfyUI-KJNodes/blob/main/nodes/ideogram4_nodes.py) - GPL-3.0 reference for Ideogram 4 / 4.6 weighting, value scaling, additive bias and CFG-row handling. Behavior studied; no GPL implementation vendored.
- [ComfyUI Ideogram 4 diffusion implementation](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy/ldm/ideogram4/model.py) - 34-layer single-stream transformer and the reference-latent token handling.
- [ComfyUI Ideogram 4 CLIP encoder](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy/text_encoders/ideogram4.py) - 13 x 4096 Qwen3-VL tapped hidden states and tokenizer format.
- [Ideogram 4.6 Dev official architecture](https://ideogram.ai/models/4.6-dev/) - model architecture and reference-image support.
- [ComfyUI core](https://github.com/Comfy-Org/ComfyUI/blob/master/nodes.py) — native `CLIPTextEncode`, `ConditioningZeroOut` and model patching interfaces.
- [Qwen Image 2.1 native model and attention — ComfyUI](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy/ldm/qwen_image21/model.py) — block-causal attention, prefix caching and `optimized_attention_override` interface.
- [Qwen Image 2.1 native text encoder — ComfyUI](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy/text_encoders/qwen_image21.py) — Qwen3-VL tokenization and system/user-template trimming.
- [ComfyUI Qwen Image 2.1 Enhancer — capitan01R](https://github.com/AugmentedRealityCat/ComfyUI-qwen_img_2_1_enhancer) — MIT-licensed reference for Qwen 2.1 phrase alignment and conditioning-scoped attention bias. See [Third-Party Notices](./THIRD_PARTY_NOTICES.md).
- [ComfyUI MOSS attention bias PR #17320](https://github.com/Comfy-Org/ComfyUI/pull/17320) — native `context_attention_bias`, merged October 23, 2026.
- [ComfyUI frontend extension documentation](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/docs/extensions/core.md) — extension and UI integration.
- [ComfyUI frontend `onExecuted` delivery](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/scripts/app.ts) — frontend execution UI payload routing.
- [ComfyUI Discussion #11800](https://github.com/Comfy-Org/ComfyUI/discussions/11800) — reference for returning custom `ui` payloads and receiving them through `onExecuted`.
- [ComfyUI widget serialization guidance](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/docs/WIDGET_SERIALIZATION.md) — workflow serialization behavior.

## License

See the [VicNodes LICENSE](../../LICENSE).

Attribution for MIT-licensed upstream Krea2 techniques is retained in [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).
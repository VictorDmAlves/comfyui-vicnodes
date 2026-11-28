<div align="center">

# Style String Injector
**Browse visual styles, inject their prompts, and encode conditioning with native ComfyUI nodes.**

![Style String Injector Workflow](./images/main.png)

</div>

Style String Injector is a VicNodes module that combines an editable positive prompt with a selected style from a local text-and-image library. The gallery displays the style's reference image and the exact text to be injected before applying it.

## Latest release

### 1.0
- Initial commit.

## Features

- Searchable style selector with **None** selected by default.
- **Select Style** gallery with an image preview, the style's full prompt, search, and **Refresh Styles**.
- Live, read-only **Preview** of the combined positive prompt.
- Style injection **Before** or **After** the positive prompt; the negative prompt is never modified.
- Native ComfyUI conditioning through `CLIPTextEncode` and `ConditioningZeroOut`.

## Inputs

| Input | Description |
| --- | --- |
| `clip` | CLIP encoder used for both positive and negative conditioning. |
| `style` | Style name from the local library; **None** disables injection. |
| `inject_position` | **Before** (default) or **After** the positive prompt. |
| `positive` | Editable positive prompt. |
| `negative` | Editable negative prompt, encoded separately without style injection. |
| `preview` | Read-only display of the final positive text, including the selected style. |

## Outputs

| Output | Description |
| --- | --- |
| `Conditioning Positive` | Encoded positive prompt with the selected style, if any. |
| `Conditioning Negative` | Encoded negative prompt, unchanged by style selection. |
| `Conditioning Zero Out` | Native `ConditioningZeroOut` applied to the positive conditioning. Useful for workflows that require a zeroed conditioning input instead of a negative prompt. |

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

- [ComfyUI Z-Image PowerNodes](https://github.com/martin-rizzo/ComfyUI-ZImagePowerNodes) — original style-injection and style-browser inspiration. Thanks to **martin-rizzo** for the reference concept.
- [ComfyUI native nodes (`nodes.py`)](https://github.com/Comfy-Org/ComfyUI/blob/master/nodes.py) — `CLIPTextEncode` and `ConditioningZeroOut` implementations.
- [ComfyUI frontend extension documentation](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/docs/extensions/core.md) — frontend extension architecture and hooks.
- [ComfyUI widget serialization guidance](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/docs/WIDGET_SERIALIZATION.md) — persistence and prompt-serialization behavior for UI widgets.

## License

See the [VicNodes LICENSE](../../LICENSE).
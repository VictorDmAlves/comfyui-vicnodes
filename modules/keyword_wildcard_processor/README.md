<div align="center">

# Keyword Wildcard Processor

**Reusable wildcard templates with keyword substitution, powered by ComfyUI Impact Pack.**

![Keyword Wildcard Processor Workflow](./images/main.png)

</div>

**Keyword Wildcard Processor** expands Impact Pack wildcards and replaces `<keyword>` placeholders with text supplied in the node. This keeps scene templates reusable while letting you change a subject, outfit, product, or other detail directly in your Workflow.

## Latest release

### 1.0.1
- Improved Impact Pack import error handling.
- Cleaned up failed fallback import paths.
- Updated canvas refresh handling for multiple Workflows.

### 1.0
- Initial commit.

## Features

- Processes plain prompts, `__wildcard__` tokens, or a combination of both using Impact Pack's `impact.wildcards.process` engine.
- Replaces every `<keyword>` placeholder **after** wildcard expansion, regardless of capitalization.
- Provides a wildcard selector that appends the selected token to the `prompt` field.
- Discovers `.txt` wildcard files, including files in nested directories.
- Shows the most recently processed text in a read-only preview.
- Supports ComfyUI's native seed controls: `fixed`, `randomize`, `increment`, and `decrement`.

## Requirements and installation

- [ComfyUI Impact Pack](https://github.com/ltdrdata/ComfyUI-Impact-Pack) (required for wildcard processing).

## Quick start

1. Create a Wildcard file in the Impact Pack Wildcard directory (or copy the included [`examples/casual_cafe.txt`](./examples/casual_cafe.txt)):

   ```text
   ComfyUI/custom_nodes/comfyui-impact-pack/custom_wildcards/casual_cafe.txt
   ```

2. Put one prompt variation on each line. For example:

   ```text
   This is an image of a <keyword> standing in an empty cafe, with warm morning light.
   ```

3. Configure the node:

   ```text
   prompt:  __casual_cafe__
   keyword: 20-year-old man
   ```

4. Queue the Workflow. The processed text will contain the selected wildcard variation with `<keyword>` replaced:

   ```text
   This is an image of a 20-year-old man standing in an empty cafe, with warm morning light.
   ```

Connect **`processed text`** (`STRING`) to a text encoder or another node that accepts string input. You can also add ordinary text before or after wildcard tokens in the same `prompt`.

## Node fields

| Field | Description |
|---|---|
| `prompt` | Multiline text containing a plain prompt, wildcard tokens, or both. |
| `processed_text` | Read-only preview of the result from the latest execution. |
| `seed` | Seed passed to the Impact Pack wildcard engine. |
| `control_after_generate` | Native seed behavior: `fixed`, `randomize`, `increment`, or `decrement`. |
| `wildcard_selector` | Lists available `.txt` wildcards and appends the selected `__name__` token to `prompt`; the selector then returns to `Select Wildcard`. |
| `keyword` | Replaces all `<keyword>` placeholders after wildcard processing. Leading and trailing whitespace is trimmed. |

**Output:** `processed text` (`STRING`).

## Wildcard syntax and keyword replacement

Reference a wildcard file by enclosing its name in double underscores:

```text
__casual_cafe__
```

The token above resolves to `custom_wildcards/casual_cafe.txt`. Subfolders are supported; for example, `custom_wildcards/people/portrait.txt` becomes `__people/portrait__`. File names are normalized to lowercase, with spaces converted to hyphens.

The keyword replacement is case-insensitive: `<keyword>`, `<KEYWORD>`, and `<Keyword>` all work. Every occurrence is replaced:

```text
Prompt:  A <keyword> standing beside another <keyword>.
Keyword: red robot
Result:  A red robot standing beside another red robot.
```

If `keyword` is empty, the replacement step is skipped and literal `<keyword>` text remains in the processed prompt. Wildcards are optional; plain prompts are still processed through the same Impact Pack engine.

## Troubleshooting

| Issue | What to check |
|---|---|
| Node does not appear | Confirm VicNodes is installed and its central loader discovers `modules/keyword_wildcard_processor/`. Restart ComfyUI and inspect the terminal for import errors. |
| Wildcard selector is empty | Check that Impact Pack is enabled and `.txt` files exist in its `custom_wildcards` directory. Reload ComfyUI, or use **Edit > Impact: Refresh Wildcard** when applicable. |
| Selecting a wildcard does not insert text | Check that the VicNodes root `__init__.py` exposes `WEB_DIRECTORY = "./web"`, then restart ComfyUI and refresh the browser. |
| `processed_text` does not update | Queue the Workflow; the preview is updated when the node executes. |
| `<keyword>` remains in the output | Provide a nonempty value in `keyword` and check the angle-bracket placeholder spelling. |

## Compatibility

The module uses Impact Pack's internal `impact.wildcards.process` API rather than its own wildcard parser. Changes to that API in future Impact Pack releases may require a compatibility update.

## Sources

- [ComfyUI](https://github.com/comfyanonymous/ComfyUI) - Core node system, Workflow execution, and native seed controls.
- [ComfyUI Impact Pack](https://github.com/ltdrdata/ComfyUI-Impact-Pack) - Wildcard processing engine used by this module. Thanks to its maintainers and contributors.
- [rgthree-comfy](https://github.com/rgthree/rgthree-comfy) - `Display Any (rgthree)` node used in the example screenshot only.

## License

See the [VicNodes LICENSE](../../LICENSE).
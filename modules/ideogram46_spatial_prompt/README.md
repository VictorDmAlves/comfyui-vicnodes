<div align="center">

# Ideogram 4.6 Spatial Prompt

**Build native spatial captions with a visual bounding-box editor.**

![Ideogram 4.6 Spatial Prompt Workflow](./images/main.png)

</div>

This node builds the native Ideogram 4.6 TXT2IMG JSON caption. Arrange objects and literal text on a canvas, describe each element, and connect the resulting STRING to the model's text encoder. No model patches, regional LoRAs, masks, or additional model dependencies are required.

The generated prompt is always a **TXT2IMG caption**. It may also be connected to Image Edit (single image) or IMG2IMG Workflows as text conditioning, but it does **not** produce Ideogram's native reference-editing **Instruction Caption** or apply image editing on its own. Editing behavior depends on the receiving model and Workflow.

For now, and due to the lack of successful generations with multiple references (and the lack of examples from the company that made Ideogram 4.6), this node does not include Image Edit with multiple images.

## Latest release

### 1.0.1
- Improved reference-image preview memory efficiency by resizing before transferring large images to the CPU.
- Added defensive handling for malformed saved editor state, preventing preview crashes without silently overwriting Workflow data.
- Clarified the distinction between native TXT2IMG captions and reference-editing Instruction Captions.
- Maintained existing node identifiers, inputs, outputs, JSON schema and editor behavior.

### 1.0
- Initial commit.

## Usage

1. Add **Ideogram 4.6 Spatial Prompt** and set the canvas width and height. Connect the same dimensions to your latent generator (e.g. through Latent Size Picker).
2. Click **Open Spatial Editor**. Use Global Settings to describe the scene, background, and optional photographic or artistic style.
3. Drag on an empty canvas to create an object, or choose + Object / + Text and drag anywhere. Select a region, then enter its description. Text regions require literal text, kept separate from the appearance description.
4. Move or resize regions with the mouse. Use the list to select, reorder, duplicate, or remove regions. Alt-click cycles overlapping regions; Ctrl/Cmd-drag forces a new object. Delete removes the selected element; Ctrl/Cmd+D duplicates it. Snap uses a 1% normalized grid.
5. For reproducible placement, edit the four native grid coordinates under **BBox**, then click **Apply BBox** (or press Enter). Inspect **JSON Preview**, copy formatted or compact JSON, then Apply. Connect `prompt` to the Ideogram CLIP Text Encode text input (convert to input if needed). Bypass Magic Prompt rewriting for controlled comparisons.

| Input | Type | Description |
| --- | --- | --- |
| width / height | INT | Canvas dimensions; no latent is created. |
| global_prompt | STRING (optional) | External plain text appended to the editor's global prompt at execution. |
| reference_image | IMAGE (optional) | First batch image, used only for the editor's temporary background preview. |
| editor_state | STRING (internal) | Serialized editor data; hidden in the frontend, available through the API. |

Output: `prompt` (STRING), compact UTF-8 JSON.

## Import, export and reset

- **Import JSON:** paste a native caption or open a `.json` file, then select **Import & Replace**. This replaces the editor draft, not the saved Workflow until Apply. Unsupported fields, invalid BBoxes and Reference Editing captions are rejected rather than silently discarded. Elements without a BBox are preserved; select one and use Add BBox if positioning is desired.
- **Export JSON:** download a standalone, formatted native TXT2IMG caption of the local composition. External linked text is excluded so reimporting into the same Workflow does not duplicate it. JSON Preview and Copy JSON / Copy Compact JSON still include the available linked prompt. To export the combined caption, copy from JSON Preview.
- Native captions do not contain editor-only names, region colors, image backgrounds or canvas dimensions. Imported elements get generated names and colors; the current canvas size and reference image stay unchanged. Any connected external prompt is appended normally, so remove duplicated global text when importing a combined caption.
- **Reset Composition:** clears local global text, background description, style and regions, after confirmation. Linked inputs, dimensions and the visual reference remain unchanged. Cancel discards all draft changes, including imports and resets.

## Notes

- The editor stores normalized `[x,y,width,height]` regions and exports `[ymin,xmin,ymax,xmax]` on a 0–1000 grid. Changing aspect ratio preserves relative geometry.
- Editor names and region colors are UI-only; element palettes are separate and have a five-color limit. Global palette supports sixteen colors when a photographic or artistic style is selected.
- There is no fixed region count. Model token budget and spatial adherence still limit practical composition complexity. Overlap and list order are allowed. The top item is drawn in front in the editor and node preview; JSON preserves the list sequence from top to bottom.
- In user testing, an explicit instruction in a Text element's Description successfully placed a headline in front of a portrait where changing JSON order and the global prompt did not. For example, describe a flat graphic overlay in front of the photographic subject, with every letter fully visible and unobstructed. Keep the actual headline in Text content. This is semantic guidance, not a guaranteed occlusion control.
- Linked dimensions are read from common upstream widgets where possible. Computed values become available after execution. The backend does not resize the generation or silently modify dimensions.
- If a saved `editor_state` is malformed, the node preview displays a warning and the editor opens a fresh draft. The stored Workflow value is not changed unless you press Apply.

## Sources

- [Ideogram 4.6 — official prompting guide](https://github.com/ideogram-oss/ideogram4.6/blob/main/docs/prompting.md)
- [Ideogram 4.6 — CaptionVerifier](https://github.com/ideogram-oss/ideogram4.6/blob/main/src/ideogram4/caption_verifier.py)
- [Ideogram 4.6 — inference reference](https://github.com/ideogram-oss/ideogram4.6/blob/main/docs/inference.md)
- [KJNodes — Ideogram prompt builder](https://github.com/kijai/ComfyUI-KJNodes/blob/main/nodes/ideogram4_nodes.py)
- [ComfyUI-Spatial-LoRA](https://github.com/VictorDmAlves/comfyui-spatial-lora) — interaction design reference.
- [VicNodes loader](https://github.com/VictorDmAlves/comfyui-vicnodes/blob/main/__init__.py)

## License

See the [VicNodes LICENSE](../../LICENSE).
<div align="center">

# Workflow Capture

**Capture complete ComfyUI Workflows and turn them into high-resolution images, detailed presentations, and GitHub previews.**

![Workflow Capture interface](images/main.png)

</div>

Workflow Capture is a **VicNodes** module for documenting and sharing ComfyUI Workflows. It captures the entire active graph—including nodes outside the visible canvas—and can create a full-resolution screenshot, a presentation image, or a compact README cover.

Access it through **ComfyUI → Edit → Capture Workflow** or the canvas context menu. It does **not** add a processing node to the graph.

## Latest release

### 0.2.0
- Added GitHub Preview export with Compact, Balanced, and Detailed layouts for README presentations.
- Added workflow type, model information, and short description fields for customized previews.
- Improved full-workflow capture to include distant nodes, large groups, and connections outside the visible canvas.
- Fixed uneven top and bottom padding for consistent workflow framing.
- Improved capture quality with configurable zoom, resolution, padding, and background settings.
- Added automatic plugin and node detection, with simplified dependency summaries for GitHub previews.

## Features

| Feature | Description |
| --- | --- |
| **Complete graph capture** | Includes nodes and groups beyond the current viewport, including isolated nodes and negative coordinates. |
| **High-resolution output** | Adjustable zoom, 1×–3× pixel density, padding, and background. Defaults to **60% zoom** and **2× High**. |
| **Consistent framing** | Preserves space around groups and node titles, including the symmetric-padding correction in v0.2.0. |
| **Dependency detection** | Lists the node packages, node names, and usage counts detected in the active Workflow. |
| **Presentation details** | Optional title, author, description, and up to six example images with captions. |
| **Non-destructive capture** | Does not execute, move, or save the Workflow; the original canvas state is restored after rendering. |
| **Optional PNG metadata** | Can embed Workflow JSON in PNG exports when explicitly enabled. |

## Export formats

| Format | Contents | Best for |
| --- | --- | --- |
| **Workflow PNG** | Full-resolution graph capture without additional text or example images | Inspecting nodes, connections, and parameters |
| **Presentation PNG** | Workflow image, descriptions, detected dependencies, and up to six examples | Detailed documentation and showcases |
| **GitHub Preview PNG** | Horizontal cover with summary, key dependencies, and up to three examples | README introductions and quick previews |
| **Workflow JSON** | Serialized Workflow data | Sharing or reusing the graph |

The **Workflow PNG** retains the capture's original pixel dimensions. Presentation and GitHub Preview images use their own layouts and may scale down the graph for readability at normal viewing sizes.

### GitHub Preview layouts

| Density | Resolution | Purpose |
| --- | --- | --- |
| **Compact** *(default)* | 2000 × 880 px | Short, horizontal README cover |
| **Balanced** | 2000 × 1060 px | Additional room for examples |
| **Detailed** | 2000 × 1220 px | More space for description and images |

The GitHub Preview editor includes optional **Workflow type**, **Model / backend**, and **Short README summary** fields. Known custom-node packages are prioritized in the cover; less useful frontend and unknown entries remain available in the detailed presentation instead.

## How to use

1. Open a Workflow and select **Edit → Capture Workflow**.
2. Choose the zoom, resolution, padding, and background. Select **Capture / Refresh** to render the graph.
3. Review detected plugins and nodes, then add presentation details or result images as needed.
4. Open the **GitHub Preview** tab to inspect the compact layout, or remain on **Workflow** to inspect the capture.
5. Select **Workflow PNG**, **Presentation PNG**, **Export GitHub Preview**, or **Workflow JSON**.

Changes to zoom, resolution, or padding require another **Capture / Refresh**. Editing GitHub Preview text does not require a new graph capture.

## Example (GitHub Preview)

![GitHub Preview Screenshot](./images/example.png)

## Technical notes

- **Canvas compatibility:** Designed for the classic LiteGraph canvas. Nodes 2.0, HTML-based widgets, live previews, and third-party canvas modifications may need additional testing.
- **Active graph only:** Captures the current graph view, not the contents of every nested subgraph. Open a subgraph to capture it separately.
- **Browser limits:** Exports exceeding **16,384 px** on either side or **48 megapixels** are rejected rather than silently cropped. Lower the zoom or resolution multiplier for especially large Workflows.
- **Dependency detection:** Package names are resolved through the local `/vic_workflow_capture/node_map` endpoint with `/object_info` as a fallback. Nonstandard or frontend-only nodes may appear as unknown entries.
- **Temporary details:** Titles, notes, captions, and uploaded examples remain in the editor session; export them before closing the dialog.
- **PNG metadata:** Embedding Workflow JSON may expose prompts, model names, file paths, and settings. Keep this option disabled for public images unless you intend to share that information.

## Sources

- [ComfyUI](https://github.com/Comfy-Org/ComfyUI) — Backend architecture, node registration, and server integration.
- [ComfyUI Frontend](https://github.com/Comfy-Org/ComfyUI_frontend) — Frontend application and extension system.
- [ComfyUI Frontend — Extension Development](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/docs/extensions/development.md) — Extension development and frontend integration.
- [ComfyUI Frontend — Core Extensions](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/docs/extensions/core.md) — Extension registration and lifecycle patterns.
- [ComfyUI Frontend — LiteGraph](https://github.com/Comfy-Org/ComfyUI_frontend/tree/main/src/lib/litegraph) — Graph geometry, canvas rendering, and viewport behavior.
- [ComfyUI Frontend — LiteGraph API](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/lib/litegraph/API.md) — LiteGraph API and compatibility reference.
- [MDN — Canvas API](https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API) — Browser drawing, image composition, and export.
- [PNG Specification (W3C)](https://www.w3.org/TR/png-3/) — PNG structure and optional `iTXt` metadata.

## License

See the [VicNodes LICENSE](../../LICENSE).
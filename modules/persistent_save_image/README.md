<div align="center">

# Persistent Save Image

**A persistent image gallery for ComfyUI's native Save Image Workflow.**

![Persistent Save Image Workflow](images/main.png)

</div>

Persistent Save Image extends ComfyUI's native **Save Image** behavior with a gallery that keeps recent results visible across executions, Workflow tabs, page reloads, and ComfyUI restarts. It is especially useful when generating one image per queued prompt with different seeds or dynamic prompts.

## Latest release

### 1.1.3
- Fixed gallery restoration when a JSON manifest contains an invalid `images` structure, preventing unexpected errors while preserving normal gallery behavior.
- Clarified the API `gallery_id` fallback and how to keep galleries independent across Workflows.
- Documented how to preserve custom `config.py` values when updating the module.

### 1.1.2
- Updated Download All to download images individually, without creating ZIP files or folders.
- Added support for browser-managed multiple downloads, including permission requests and filename conflicts.
- Improved download handling by skipping missing images from the gallery.
- Fixed the preview layout to prevent images from overlapping the Reset Gallery and Download All buttons.
- Preserved the side-by-side button layout with dedicated spacing above the image gallery.

## Features

- **Native image saving:** preserves `filename_prefix`, output subfolders, and the usual prompt and Workflow metadata behavior of ComfyUI's Save Image node.
- **Persistent previews:** restores the most recent images for each gallery, with a default limit of **10**.
- **Flexible generation:** supports multi-image batches and repeated single-image queue executions.
- **Native viewer:** uses ComfyUI's image grid and viewer to browse saved results.
- **Gallery controls:** **Reset Gallery** clears the current preview history; **Download All** downloads its available images individually.
- **Lightweight storage:** stores image references in JSON manifests rather than duplicating PNG data.

## Usage

Find the node under **`VicNodes > Persistent Save Image > Persistent Save Image`** and connect its `images` input to your generated image output. The node saves images to ComfyUI's output directory and displays the latest results in its preview.

| Control | Description |
| --- | --- |
| `images` (input) | Images to save and add to the persistent gallery. |
| `filename_prefix` | Native Save Image filename prefix; may include an output subfolder. |
| `images` (output) | Passes image data to downstream nodes. |
| **Reset Gallery** | Clears this gallery's stored references and preview without deleting saved PNG files. |
| **Download All** | Downloads each available image in this gallery as an individual file. |

**Download All** does not create a ZIP or subfolders on your computer. It uses the original filenames, and your browser controls the destination, duplicate-name handling, and any permission request for multiple downloads. Files missing from ComfyUI's `output` directory are skipped. The button downloads only the images currently retained in this gallery, not older results that have rolled out of its history.

## Configuration

The module's existing settings are defined in `config.py`:

| Setting | Default | Purpose |
| --- | --- | --- |
| `MAX_GALLERY_IMAGES` | `10` | Maximum number of recent image references stored **per gallery**. |
| `GALLERY_STORAGE_DIR_NAME` | `"persistent_save_image"` | Subdirectory used to store gallery manifests inside the ComfyUI user directory. |

Edit `modules/persistent_save_image/config.py` and **restart ComfyUI** to apply changes. These settings are currently configured in Python rather than through ComfyUI Settings.

Custom settings stored in `config.py` may be overwritten when replacing the entire module directory during an update. Back up any modified values before updating the module.

## How persistence works

Each node maintains a `gallery_id`, saved in its Workflow data. After an execution, the backend updates a small JSON manifest referencing the PNG files already stored in ComfyUI's output directory. The Workflow stores the gallery identifier, **not** the gallery images.

By default, the manifest files are located at:

```text
ComfyUI/user/persistent_save_image/
```

If ComfyUI uses a custom user directory, the manifests follow that directory instead. They are stored separately from the plugin installation so ordinary module updates do not replace gallery history.

This allows a saved Workflow to reopen with the current gallery contents without requiring a new Workflow save for each generation. The original PNGs must still exist in the output directory for previews and downloads to work.

### Multiple galleries and duplicated nodes

Newly created Persistent Save Image nodes receive their own `gallery_id` and independent history. **Copying a node or duplicating a Workflow may also copy its identifier**, making the copies share one gallery. To start an independent gallery, add a fresh node from the node menu.

When running Workflows through the ComfyUI API without the frontend extension, provide a unique `gallery_id` for each independent gallery. If omitted, the backend uses a fallback based on the node's `unique_id`, which may be shared by unrelated Workflows.

### Restoring a Workflow from a PNG

When ComfyUI saves Workflow metadata in a generated PNG, importing that PNG can reconnect the node to its existing gallery. It reconnects to the **current** manifest rather than restoring a historical snapshot from the moment the PNG was saved.

Depending on the ComfyUI frontend version, the gallery may initially appear empty after a PNG import. Running the Workflow once can trigger the preview refresh; the stored gallery is not necessarily lost.

## Troubleshooting

| Issue | What to check |
| --- | --- |
| Node does not appear | Confirm the VicNodes installation, restart ComfyUI, and hard-refresh the browser (`Ctrl+F5`). |
| Gallery does not restore | Check that the output PNGs still exist and the ComfyUI user directory is writable. |
| Two nodes display the same gallery | They may share a copied `gallery_id`; create a new node for a separate gallery. |
| Deleted images remain visible | Browser caching may retain thumbnails. Reload the page or use **Reset Gallery** to clear stale references. |
| Download All does not download every image | Allow multiple downloads for your ComfyUI site in the browser, and check whether any original PNGs were removed. |

**Reset Gallery does not delete output images.** It only removes the corresponding gallery manifest/history. Conversely, deleting the PNGs from `output` does not automatically remove their JSON references until they are reset or replaced by newer entries.

## Acknowledgment

Persistent Save Image builds on ComfyUI's native Save Image behavior. Credit to the ComfyUI project and its contributors for the underlying backend and frontend functionality.

## Sources

- [ComfyUI — official repository](https://github.com/Comfy-Org/ComfyUI) — native `SaveImage` implementation, output paths, and Workflow metadata handling.
- [ComfyUI Frontend — official repository](https://github.com/Comfy-Org/ComfyUI_frontend) — native node UI, preview grid, and image viewer integration.

## License

See the [VicNodes LICENSE](../../LICENSE).
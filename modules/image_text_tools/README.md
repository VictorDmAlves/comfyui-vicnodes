<div align="center">

# Image and Text Tools

**Bulk image processing, synchronized dataset export, and universal Workflow utilities.**

![Image and Text Tools Workflow](./images/main.png)

</div>

Image and Text Tools provides seven complementary nodes for loading and resizing images, exporting images and text, preparing captioned datasets, photographic blur and noise with resolution-aware control, and inspecting or switching data in ComfyUI. Mixed-resolution image lists are supported without forcing all images into a single batch.

## Latest release

### 1.1.0
- Added Smart Photo Finish, a resolution-aware photographic finishing node.
- Added eight photographic presets and a fully customizable mode.
- Added optical blur, sensor noise, film grain, high ISO noise, and additional noise models.
- Added stage-specific processing for first-pass, second-pass, and final upscaled images.
- Added adaptive grain sizing, detail preservation, shadow weighting, and chrominance controls.
- Added deterministic per-image seeds and CPU/GPU processing.
- Supports image batches and mixed-resolution lists without changing image dimensions.
- Updated documentation and parameter tooltips.
- Preserved backward compatibility with all existing nodes.
- No additional dependencies required.

### 1.0.1
- Fixed Any Switch dynamic input expansion, automatic socket removal, and output type propagation.
- Improved Any Switch connection handling and graph update scheduling.
- Improved file integrity and backup recovery when export operations fail.
- Strengthened directory permission checks and temporary preview path validation.
- Added source image size safeguards and memory usage warnings for large datasets.
- Added interruption checks between image loading and export operations.
- Added automatic cleanup of outdated module-generated previews.
- Fixed unnecessary filename validation when using Sequential naming.
- Added .md and .caption extension recognition for original filename handling.
- Added warnings for ambiguous image filenames in Captions Only mode.
- Improved Display Any formatting limits and handling of complex objects.
- Updated documentation, including directory permissions, memory management, dependencies, and Workflow metadata privacy.
- Preserved existing node identifiers, inputs, outputs, default values, and Workflow compatibility.

### 1.0
- Initial commit.

## Requirements

- A working ComfyUI installation with the standard PyTorch, NumPy, and Pillow dependencies.
- The classic node interface for the custom Any Switch and Display Any frontend extensions.

ComfyUI-Inspire-Pack, WAS Node Suite, and rgthree-comfy are not required. They are credited as references and inspiration for the independent implementations included in this module.

## Directory permissions (.config)

> [!IMPORTANT]
> **Configure the whitelist before using external directories.** By default, the module can read the standard ComfyUI input directory and read/write its output directory. Other directories must be explicitly authorized.

1. Open the local configuration file (generated automatically on startup if missing):

   ```text
   ComfyUI/custom_nodes/comfyui-vicnodes/modules/image_text_tools/.config
   ```

   The distributed `.config.example` is a reference only. Edit `.config` itself and replace any illustrative paths with your own absolute directories.
2. Add the absolute source folders to `allowed_read_paths` and the absolute destination folders to `allowed_write_paths` (a folder used for both must be in both lists).
3. Save the JSON file and run the Workflow again. A restart is not required.

Example configuration on Windows:

```json
{
  "security": {
    "allowed_read_paths": ["D:/Datasets", "E:/Images"],
    "allowed_write_paths": ["D:/Datasets", "E:/Exports"],
    "allow_comfyui_input": true,
    "allow_comfyui_output": true
  }
}
```

Use forward slashes in Windows paths or escape each backslash (`D:\\Datasets`). Do not add a trailing comma or comments; the file is JSON. Keep `.config` local and do not commit it to Git.

| Setting | Default | Purpose |
|---|---|---|
| `allowed_read_paths` | `[]` | External directories that the loader may read, including their subdirectories. |
| `allowed_write_paths` | `[]` | External directories that the savers may write to, including their subdirectories. |
| `allow_comfyui_input` | `true` | Allow reading from the standard ComfyUI input directory. |
| `allow_comfyui_output` | `true` | Allow reading and writing in the standard ComfyUI output directory. |

For example, if images are in `C:/Users/YourName/Desktop/Dataset` and exports go to its `OK` subfolder, add the Dataset path to `allowed_read_paths` and `C:/Users/YourName/Desktop/Dataset/OK` to `allowed_write_paths`. Keep `include_subfolders` disabled (or export outside the source tree) to avoid reprocessing previous exports.

Authorize only directories you intend to expose. Read and write permissions are independent, except that the built-in output permission grants both. Resolved paths must remain within an allowed root; paths that escape the permitted roots and linked output files are rejected.

This is a local safeguard, not a sandbox for malicious concurrent filesystem modifications or other ComfyUI custom nodes.

## Nodes

| Node | Purpose |
|---|---|
| Load Images From Directory | Load images of different dimensions as a list; optionally resize each one. |
| Save Images | Save lists or standard image batches to a permitted directory. |
| Save Text File | Export one UTF-8 text file per string. |
| Save Image Dataset | Export image/caption pairs with matching filenames. |
| Any Switch | Forward the first available value with a dynamically typed output. |
| Display Any | Inspect any connected value as read-only text. |
| Smart Photo Finish | Apply photographic blur and noise with resolution-aware control. |

### Load Images From Directory

Loads each image at its own resolution and returns both the processed and original-resolution versions. Use `IMAGE` for resized processing and `ORIGINAL_IMAGE` when the original dimensions are needed for export.

| Parameter | Description |
|---|---|
| `directory` | An allowed absolute path, or a path relative to ComfyUI's input directory. |
| `image_load_cap` | Maximum number of images to load; 0 loads all. |
| `start_index` | Zero-based starting position after sorting. |
| `sort_method` | Natural, alphabetical, modification time, ascending/descending, or None. |
| `load_always` | Reload each execution. When disabled, cache invalidation uses file sizes, modification timestamps, selected paths and the policy file. |
| `include_subfolders` | Include nested folders. |
| `resize_mode` | Independent resize operation for every image. |
| `scale_factor` | Factor for Scale/Multiply or divisor for Divide. Default 2.0. |
| `target_width`, `target_height` | Target dimensions; use target_width as side length for Longest/Shortest Side. |
| `keep_aspect_ratio` | Exact Resolution fits within the target when true; otherwise stretches. Fit Resolution always preserves aspect ratio before alignment. |
| `multiple_of` | Align resized dimensions to 1, 8, 16, 32 or 64 pixels. Original ignores alignment. Alignment may slightly alter aspect ratio. |
| `interpolation` | Nearest, Bilinear, Bicubic or Lanczos. |

#### Resize modes

| Mode | Behavior |
|---|---|
| Original | Preserve pixel dimensions; ignore alignment. |
| Scale / Multiply | Multiply dimensions by `scale_factor`. |
| Divide | Divide dimensions by `scale_factor` (2 halves the dimensions, rounded to pixels). |
| Longest Side / Shortest Side | Set the selected side using `target_width`. |
| Fit Resolution | Fit within the target dimensions while preserving aspect ratio before alignment. |
| Exact Resolution | Fit or stretch to the target according to `keep_aspect_ratio`. |

Supported formats: PNG, JPEG, WebP, BMP, TIFF and GIF. Animated and multi-page files use the first frame/page. EXIF orientation is applied. Unsupported extensions are excluded; corrupt or unreadable selected images cause an explicit error rather than silently skipping an item.

#### Outputs

| Output | Description |
|---|---|
| IMAGE | Resized RGB image list. |
| MASK | Inverted alpha mask matching IMAGE; zero if opaque. |
| ORIGINAL_IMAGE | Original-resolution RGB image list, after orientation correction. |
| FILE_PATH | Original absolute file paths. |
| FILENAME | Original filenames including extension. |
| WIDTH / HEIGHT | Processed image dimensions, in corresponding lists. |
| COUNT | Total selected images (single integer). |
| ORIGINAL_MASK | Inverted alpha mask matching ORIGINAL_IMAGE. |

### Shared export settings

All three use the same naming and collision options. `Sequential` is the default and does not require a filename connection. Connect the loader's `FILENAME` to the optional `filename` input when using original names. To enter a literal filename, convert the socket to a widget if necessary. A single literal name is valid only for one item; no implicit broadcasting occurs. Use Sequential for many generated images.

| Naming mode | Example |
|---|---|
| Sequential | `IMG_0001.png` |
| Original Filename | `photo.png` (original base name, selected output extension) |
| Prefix + Original | `EDIT_photo.png` |
| Original + Suffix | `photo_EDIT.png` |
| Custom Filename | `My Image.png` (provide `My Image` without extension) |

`filename_prefix`, `filename_delimiter`, `filename_suffix`, `number_padding`, and `start_index` control naming. Prefix + Original and Original + Suffix concatenate the supplied prefix/suffix literally. Sequential indices restart for each node execution; Rename avoids overwrites rather than continuing the previous index automatically.

| Existing files | Behavior |
|---|---|
| Rename | Reserve another name by adding `_1`, `_2`, etc. |
| Skip | Skip the conflicting item (both members for a pair). |
| Overwrite | Replace existing files; duplicate destination names in the same run are rejected. |
| Error | Reject the conflicting name before writing any items. |

`output_path` is absolute or relative to ComfyUI's output directory; an empty value uses the output directory itself. Missing permitted subfolders are created automatically. Save outputs contain only successfully written paths and COUNT excludes skipped items.

### Save Images

Exports generated images, standard IMAGE batches, or mixed-resolution lists. Connect the image output to `images`; connect `filename` only when using a naming mode that requires it.

| Parameter | Purpose |
|---|---|
| `image_format` | PNG, JPEG (`.jpeg`), or WebP. |
| `quality` | JPEG/WebP encoding quality. |
| `dpi` | PNG/JPEG resolution metadata; does not change pixel dimensions. |
| `optimize_image` | Optimize encoding. |
| `lossless_webp` | Enable lossless WebP encoding. |
| `embed_workflow` | Embed Workflow metadata in PNG only. |
| `show_previews` | Show temporary image thumbnails. |
| `alpha_mask` | Optional inverted alpha mask matching each image. |

Connect `ORIGINAL_MASK` with `ORIGINAL_IMAGE`, or `MASK` with `IMAGE`, to preserve alpha in PNG/WebP. JPEG composites transparency on white. The original output preserves pixel dimensions, not source file bytes or EXIF/ICC metadata. The loader returns standard RGB tensors, so 16-bit originals are reduced to 8-bit RGB.

When `embed_workflow` is enabled, PNG metadata may contain prompts, node settings, local directory paths, and other serialized Workflow information. Disable this option when exporting images for public distribution if the Workflow contains private information.

### Save Text File

Exports text independently of images, such as prompts, captions, or notes. Enter text manually or convert the `text` widget into an input and connect a STRING output.

| Parameter | Purpose |
|---|---|
| `text` | Literal text or one string per item in a connected list. |
| `file_extension` | `.txt`, `.md`, or `.caption`; all use UTF-8. |
| `allow_empty_text` | Allow empty or whitespace-only text; disabled by default. |

For a standalone prompt, use `Sequential`, set `filename_prefix` to `Prompt`, and leave `filename` disconnected. With the default delimiter, padding and start index, the result is `Prompt_0001.txt`.

For existing images, connect one caption and one corresponding filename per file and use `Original Filename`. A single text is **not** automatically repeated across multiple filenames. Empty text is rejected before writing unless explicitly allowed.

### Save Image Dataset

**Do not insert Save Text File into a paired export Workflow.** Save Image Dataset writes both files itself. Connect the captioner directly to `captions`; a separate saver can create conflicting names or empty files.

| Save mode | Output |
|---|---|
| Images + Captions | One image and one `.txt` caption per item, sharing a base name. |
| Images Only | Images without captions. |
| Captions Only | Captions without re-exporting images. |

Connect `images`, `captions`, and (when using original names) `filename` as needed. Empty or whitespace-only source captions are rejected before any files are written by default; enable `allow_empty_captions` only when intentional. Missing caption input or mismatched list lengths are still rejected. Optional `caption_prefix` and `caption_suffix` are applied literally. An image and caption share a single generated base name. Pair collisions are resolved together. Different image extensions with the same base name are treated as conflicts when exporting dataset images.

The node consumes whole ComfyUI lists (`INPUT_IS_LIST=True`) and flattens IMAGE batches. It checks matching list lengths, names and masks before writing. It does not repeat the last caption. It cannot detect reordering by another node, so preserve the order from the loader to the captioner and saver. Each pair is staged before writing, with best-effort rollback on ordinary write failures; this is not a crash-proof multi-file transaction. A later failure can leave previously completed pairs in place.

### Any Switch

A general-purpose priority switch for selecting between alternative Workflow branches, including a single image versus a folder of images. Starts with `any_01` and `any_02`; a new socket appears when the last socket is connected. Unused trailing sockets are removed on disconnect, retaining at least two inputs. Existing connected slots are not renumbered.

- The first available input in numeric order wins. `None` and empty rgthree-style context dictionaries are treated as unavailable. A zero, `false`, empty string, black image or empty mask is still valid data. With no available value, the node returns `None`.
- Socket types and the output label follow the connected type (IMAGE, MASK, STRING, LATENT, MODEL, etc.). Connect alternatives of the same type; the node does not convert values. A downstream connection can establish the type when no concrete upstream type is available.
- Supports standard ComfyUI list mapping and batches without merging images or resizing them. For a single-image / folder Workflow, enable only the intended branch; when both are active, the first available input wins. This is not a lazy execution gate and does not prevent connected upstream nodes from running.
- The frontend extension is installed at `web/image_text_tools/vic_image_text_tools_any_switch.js` in the VicNodes root. Restart ComfyUI and refresh the browser after installation. Existing rgthree Any Switch nodes are not replaced automatically; add the VicNodes node and reconnect the links.

### Display Any

Connect any output to `source` and queue the Workflow. The node displays the result in a read-only, selectable, scrollable text field. It has no output socket and does not change the source data.

| Input | Display |
|---|---|
| STRING | Text, prompt, or caption (line breaks preserved). |
| INT, FLOAT, BOOLEAN | Value as text (including zero and false). |
| IMAGE, MASK, LATENT | Tensor shape, data type and device; nested latent dictionaries are summarized. |
| Other types | Structured data or a bounded textual representation. |
| ComfyUI list | Numbered results in their original order. |

The display is text-only, not an image preview. Large or deeply nested results are truncated to keep the interface responsive; tensors are summarized without transferring their contents to the CPU. The last displayed text is stored in node properties when saving a Workflow, so avoid sharing Workflows containing private text. PNG metadata saved by another node during the same execution may contain an earlier value. Display Any is an output node and can cause connected upstream branches to execute. The frontend extension is under `web/image_text_tools/`; restart ComfyUI and refresh the browser after installation. Designed for the classic node interface.

### Smart Photo Finish

Adds controlled optical softness, sensor-like noise, or film grain to decoded images. Use it after VAE Decode, after a second sampler's VAE Decode, or after an image upscaler. It does not run a diffusion model, alter the framing, resize the image, or synthesize new photographic details.

#### Workflow controls

| Parameter | Default | Purpose |
|---|---|---|
| `image` | — | Decoded IMAGE tensor, batch, or mixed-resolution list. |
| `preset` | Natural Photo | Apply a named photographic look or select Custom for manual controls. |
| `processing_stage` | Auto | Adjust blur and noise intensity for the selected stage. |
| `strength` | 1.0 | Global blend with the input, from 0 (unchanged) to 1 (full effect). |
| `resolution_adaptive` | true | Scale optical radius and grain size with the shorter image side. |
| `seed` | 0 | Noise seed, with ComfyUI's standard fixed/randomize control. |
| `device` | Auto | Auto uses the input CUDA/ROCm device if present, otherwise CPU. CPU or GPU can be selected explicitly. |

Named presets populate the effect widgets in the classic interface. Editing an effect widget manually selects Custom; changing stage, global strength, resolution adaptation, seed, or device does not. Named presets also apply their defined effect values on the backend, including API-only execution. **Select Custom before connecting or sweeping individual effect parameters** with external nodes, Experiment Studio, or the API. Presets affect only the optical and noise controls; global controls remain independent.

#### Photographic presets

| Preset | Intended look |
|---|---|
| Natural Photo | Subtle lens softness and sensor noise. |
| Amateur Smartphone | Slightly reduced digital sharpness and visible sensor texture. |
| Compact Camera | Softer optics and mixed noise reminiscent of a compact camera. |
| Low Light | More pronounced shadow and high-ISO texture. |
| Analog Film | Correlated, two-scale film grain. |
| Editorial Photo | Restrained grain and stronger detail preservation. |
| Subtle Realism | Minimal intervention for already convincing images. |
| Upscale Finish | Restore a fine photographic texture after upscaling. |
| Custom | Configure each effect independently. |

These are starting points rather than calibrated profiles of specific cameras, sensors, film stocks, or lenses.

#### Optical controls

| Parameter | Natural Photo | Purpose |
|---|---|---|
| `blur_type` | Lens Softness | Select an optical effect or None. |
| `blur_strength` | 0.35 | Base optical sigma, in pixels at a 1024-pixel short side (0–3). |
| `detail_preservation` | 0.80 | Reduce blur around high-contrast details (0–1). |
| `motion_angle` | 0° | Motion Blur direction; 0° horizontal, 90° vertical (−180° to 180°). Ignored by other modes. |

| Blur mode | Behavior |
|---|---|
| None | Disable optical processing. |
| Lens Softness | Combine two Gaussian scales for an approximate optical point-spread effect. |
| Gaussian Blur | Apply uniform Gaussian softness, with optional detail protection. |
| Motion Blur | Simulate a symmetric directional exposure of approximately six times the effective sigma. |
| Edge Softness | Gradually soften the image periphery while retaining the central area. |
| Adaptive Softness | Use stronger local contrast protection to retain high-contrast details. |

Detail preservation is based on local luminance differences, not face detection, segmentation, or sharpening. The node does not add synthetic depth-of-field or reconstruct out-of-focus detail.

#### Noise controls

| Parameter | Natural Photo | Purpose |
|---|---|---|
| `noise_type` | Sensor Noise | Select the noise or grain model. |
| `noise_strength` | 0.015 | Approximate normalized amplitude before luminance weighting and blending (0–0.150). |
| `grain_size` | 1.00 | Base grain spacing in pixels at a 1024-pixel short side (0.50–4.00). |
| `shadow_noise` | 0.65 | Increase noise toward darker areas (0–1). |
| `color_noise` | 0.10 | Relative chrominance contribution (0–1). |

| Noise mode | Behavior |
|---|---|
| None | Disable noise. |
| Sensor Noise | Approximate signal-dependent camera noise, with extra shadow weighting. |
| Film Grain | Correlated two-scale grain with midtone response. |
| High ISO Noise | Stronger sensor-like noise and chroma contribution. |
| Gaussian Noise | Gaussian noise with the selected size and shadow weighting. |
| Poisson Noise | Centered, signal-dependent Poisson shot noise. Grain size affects its optional chroma, not the pixel-level shot noise itself. |
| Luminance Noise | Shared RGB noise without added chroma. Ignores `color_noise`. |
| Chrominance Noise | Color deviations designed to preserve Rec.709 luma before clipping. Uses `noise_strength` directly and ignores `color_noise`. |
| Mixed Noise | Two-scale grain combined with a sensor-like luminance response. |

The grain field uses globally aligned interpolation for correlated noise. Effective grain spacing of one pixel or less uses independent pixel samples; Film Grain and Mixed Noise additionally use a coarser component. The seed is local to the node. Successive frames receive different deterministic seeds in their original batch/list order. Fixed seeds are reproducible on the same device and runtime; exact results can differ across hardware or PyTorch versions.

#### Stage and resolution adaptation

| Processing stage | Blur multiplier | Noise multiplier | Usage |
|---|---:|---:|---|
| Auto | 1.00× | 1.00× | General use, including single-sampler Workflows. |
| First Sampler | 0.65× | 0.50× | Gentle processing after the initial decode. |
| Second Sampler | 0.85× | 0.80× | Intermediate treatment following a second sampler. |
| Final / Upscale | 1.00× | 1.00× | Full treatment after the final decode or upscaler. |

Auto does not inspect upstream nodes or guess the stage from image dimensions. When resolution adaptation is enabled, optical sigma and grain spacing scale with the shorter side divided by 1024, limited to 0.25–4×. For example, a 0.60-pixel optical sigma becomes 1.20 pixels on a 2048-pixel short side before stage weighting. Noise amplitude does not increase merely because resolution increases. Disabling adaptation uses pixel values directly.

#### Output and memory

Returns IMAGE with the same dimensions, batch grouping, list order, device, and floating-point dtype as the input. RGBA alpha is copied unchanged; only RGB is processed. Active effects work in float32 and clamp RGB to the normalized range. A global strength of zero or both effects disabled returns the original tensor without copying it.

Processing uses overlapping tiles for blur and globally aligned grain to avoid visible tile boundaries. Coarse noise maps are allocated on CPU, and GPU mode transfers image patches instead of uploading an entire CPU image. Full output batches are still retained in memory. CPU is a reliable option when the diffusion model or upscaler already occupies VRAM; GPU mode requires the CUDA/ROCm device selected by ComfyUI. MPS and other non-CUDA devices use CPU with Auto. Images above 100 million pixels or 32,768 pixels on either side are rejected; available memory may impose lower practical limits.

#### Recommended Settings

Smart Photo Finish can be used as a final photographic effect or as an intermediate image preparation step before generative refinement.

Based on comparative tests using Krea 2 and SeedVR2, the following configurations provide practical starting points:

| Workflow | Preset | Processing Stage | Strength |
|---|---|---|---:|
| Single Sampler | Amateur Smartphone | First Sampler | 0.80 |
| Second Sampler | Amateur Smartphone | Second Sampler | 0.30 |
| Final Upscale | Amateur Smartphone | Final / Upscale | 0.30 |
| Stronger Photographic Finish | Amateur Smartphone | Final / Upscale | 0.50 |

Keep `resolution_adaptive` enabled when working across different image resolutions.

#### Hybrid Workflow (Recommended)

The hybrid approach provided the best overall balance between photographic realism, natural texture, and detail preservation in our comparative tests.

| Stage | Smart Photo Finish | Strength |
|---|---|---:|
| First Sampler | Enabled | 0.80 |
| Second Sampler | Disabled | — |
| After SeedVR2 | Enabled | 0.30 |

Use the **Amateur Smartphone** preset in both instances, selecting the corresponding processing stage.

The first instance introduces subtle photographic imperfections that may influence the subsequent generative refinement. The final instance restores controlled photographic grain after upscaling.

#### Practical Recommendations

- Apply the final photographic finish after SeedVR2 or any other restoration-based upscaler, as these models may attenuate previously applied grain.
- Use moderate strengths when combining multiple instances to avoid excessive noise and loss of fine details.
- Applying Smart Photo Finish at every stage is supported, but does not necessarily produce better results.
- Use lower strengths for daylight photography and clean editorial images.
- Use higher strengths or Low Light and Analog Film presets when a more pronounced photographic character is desired.
- Keep sampler and noise seeds fixed when comparing configurations.

These recommendations are based on visual comparisons using Krea 2 and SeedVR2. Optimal settings may vary depending on the model, denoise strength, resolution, lighting, and desired photographic aesthetic.

## Example Workflows

### Bulk image processing

1. Connect `Load Images From Directory → IMAGE` to your image processing nodes.
2. Connect the processed images to `Save Images → images`.
3. Choose `Sequential` for new names, or connect the loader's `FILENAME` to `filename` and choose `Original Filename`.

### Captioned dataset export

| From | To |
|---|---|
| Load Images From Directory: `IMAGE` | Captioning node: image input |
| Load Images From Directory: `ORIGINAL_IMAGE` | Save Image Dataset: `images` |
| Captioning node: STRING caption | Save Image Dataset: `captions` |
| Load Images From Directory: `FILENAME` (optional) | Save Image Dataset: `filename` |

Choose `Images + Captions`. For example, with `Sequential`, the output is:

```text
IMG_0001.png
IMG_0001.txt
IMG_0002.png
IMG_0002.txt
```

Use `Divide` with `scale_factor = 2` on the loader to reduce the captioning input while exporting original-resolution images. Preserve the order of images and captions throughout the Workflow. Use `Display Any` to inspect the generated captions; no separate Save Text File is required.

### Save a prompt independently

Enter a prompt directly in Save Text File, set `naming_mode = Sequential`, choose `filename_prefix = Prompt`, and leave `filename` disconnected. Set an authorized `output_path` or leave it blank to use ComfyUI's output directory. Keep `allow_empty_text = false` unless empty files are intentional.

## Notes

- Source images above 100 million pixels or 32,768 pixels on either side are rejected before full decoding; Pillow may impose additional limits.
- The loader warns when retained tensors reach 2 GiB. Resizing does not eliminate original tensor memory.
- Interrupt is checked between items; completed exports remain saved.
- Module-generated previews older than seven days may be removed during preview creation.
- PNG Workflow metadata may contain private prompts and local paths; disable `embed_workflow` before public sharing if needed.
- Captions Only warns about ambiguous existing image stems.
- If rollback fails, recovery backups are retained where possible and their paths are logged.
- The loader materializes the complete selected list in RAM (including original images and masks). Use `image_load_cap` and `start_index` for large datasets.
- Resizing images for inference does not eliminate the memory required by `ORIGINAL_IMAGE` and `ORIGINAL_MASK`. For large or high-resolution datasets, process smaller ranges using `image_load_cap` and `start_index`.
- `Original` preserves loader dimensions, but a downstream VAE or image-processing node may change them.
- All parameters have English tooltips. Widgets remain visible in this release; options that do not apply to the selected mode are ignored where documented.
- The console reports saved, skipped and renamed items per execution, and warns when a conflict causes an item to be skipped. `COUNT` counts successfully saved items or pairs.

## Sources

- [PyTorch — Tensor operations and functional image filtering](https://docs.pytorch.org/docs/stable/nn.functional.html)
- [PyTorch — Random number generation](https://docs.pytorch.org/docs/stable/generated/torch.Generator.html)
- [ComfyUI — Data Lists and List Processing](https://docs.comfy.org/custom-nodes/backend/lists)
- [ComfyUI — Custom Node Properties](https://docs.comfy.org/custom-nodes/backend/server_overview)
- [ComfyUI-Inspire-Pack](https://github.com/ltdrdata/ComfyUI-Inspire-Pack) — inspiration for mixed-resolution list loading.
- [WAS Node Suite](https://github.com/ltdrdata/was-node-suite-comfyui) — inspiration for configurable image/text export and directory permissions.
- [rgthree-comfy — Any Switch](https://github.com/rgthree/rgthree-comfy/blob/main/py/any_switch.py) — reference for priority-based universal switching. [Frontend behavior](https://github.com/rgthree/rgthree-comfy/blob/main/src_web/comfyui/any_switch.ts).
- [rgthree-comfy — Display Any](https://github.com/rgthree/rgthree-comfy/blob/main/py/display_any.py) — reference for universal text inspection. [Frontend behavior](https://github.com/rgthree/rgthree-comfy/blob/main/src_web/comfyui/display_any.ts).
- [ComfyUI-Florence2](https://github.com/kijai/ComfyUI-Florence2) — reference for STRING caption output compatibility.

## License

See the [VicNodes LICENSE](../../LICENSE).
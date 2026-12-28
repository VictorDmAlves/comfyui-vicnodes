<div align="center">

**Load, process, refine, export, and inspect images and text in ComfyUI.**

![Image and Text Tools Workflow](./images/main.png)

</div>

Eight independent nodes for everyday image processing, dataset preparation, photographic finishing, and Workflow utilities. Use only the nodes you need, or combine them in a single Workflow.

## Nodes at a glance

| Category | Node | Purpose |
|---|---|---|
| Loading | [Load Images From Directory](#load-images-from-directory) | Load and resize a folder of images. |
| Export | [Save Images](#save-images) | Save generated or processed images. |
| Export | [Save Text File](#save-text-file) | Export prompts, captions, or other text. |
| Dataset | [Save Image Dataset](#save-image-dataset) | Export images and matching captions together. |
| Utility | [Any Switch](#any-switch) | Select the first available input from alternative branches. |
| Utility | [Display Any](#display-any) | Inspect connected data as readable text. |
| Finishing | [Smart Photo Finish](#smart-photo-finish) | Add photographic softness, sensor noise, or film grain. |
| Upscaling | [SeedVR2 Adaptive Settings](#seedvr2-adaptive-settings) | Recommend image-aware settings for SeedVR2. |

**Useful references:** [Shared export settings](#shared-export-settings) · [Directory permissions](#directory-permissions) · [Requirements](#requirements) · [Latest release](#latest-release) · [Sources](#sources)

## Getting started

- Add the desired node to your Workflow and connect its inputs and outputs.
- For external folders, configure [directory permissions](#directory-permissions) first. The standard ComfyUI input/output directories are already allowed by default.
- The loader and compatible processing/export nodes support mixed-resolution image lists, without forcing them into a single image batch.
- No SeedVR2 installation is needed to load this module. See the [SeedVR2 node guide](#seedvr2-adaptive-settings) for its optional integrations.

---

## Load Images From Directory

![Load Images From Directory](./images/load_images_from_directory.png)

Load a folder of images, optionally resize them, and retain their original dimensions and filenames for later export.

**How to use**

1. Enter the source directory in `directory`.
2. Choose the sorting order, and optionally set `image_load_cap` and `start_index`.
3. Choose a resize mode, or leave it on `Original`.
4. Connect the image output to your processing or captioning nodes.

| Output | Use |
|---|---|
| `IMAGE` | Images after the selected resize operation. |
| `ORIGINAL_IMAGE` | Original-resolution images, useful for dataset export. |
| `MASK` / `ORIGINAL_MASK` | Corresponding transparency masks. |
| `FILENAME` | Original filenames for synchronized naming. |
| `FILE_PATH`, `WIDTH`, `HEIGHT`, `COUNT` | Source paths, processed dimensions, and image count. |

**Example — captioning a dataset:** select `Divide` with `scale_factor = 2` to send smaller images to a captioning node, while connecting `ORIGINAL_IMAGE` to Save Image Dataset to retain the original image dimensions.

**Tip:** use a load cap and starting index for large folders. The loader retains both original and processed images in memory.

<details>
<summary><strong>Full settings, resize modes and outputs</strong></summary>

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

**Resize modes**

| Mode | Behavior |
|---|---|
| Original | Preserve pixel dimensions; ignore alignment. |
| Scale / Multiply | Multiply dimensions by `scale_factor`. |
| Divide | Divide dimensions by `scale_factor` (2 halves the dimensions, rounded to pixels). |
| Longest Side / Shortest Side | Set the selected side using `target_width`. |
| Fit Resolution | Fit within the target dimensions while preserving aspect ratio before alignment. |
| Exact Resolution | Fit or stretch to the target according to `keep_aspect_ratio`. |

Supported formats: PNG, JPEG, WebP, BMP, TIFF and GIF. Animated and multi-page files use the first frame/page. EXIF orientation is applied. Unsupported extensions are excluded; corrupt or unreadable selected images cause an explicit error rather than silently skipping an item.

**Outputs**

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

**Memory and file handling**

- Source images above 100 million pixels or 32,768 pixels on either side are rejected before full decoding; Pillow may impose additional limits.
- The loader warns when retained tensors reach 2 GiB. Resizing does not eliminate original tensor memory.

The loader materializes the complete selected list in RAM, including original images and masks. Original mode preserves dimensions, but downstream VAE or image-processing nodes can change them.

</details>

---

## Save Images

![Save Images](./images/save_images.png)

Save generated or processed images, including standard image batches and mixed-resolution image lists, to an authorized directory.

**How to use**

1. Connect the processed image output to `images`.
2. Select the destination and image format.
3. Choose `Sequential` to create new filenames, or connect the loader's `FILENAME` to `filename` and use `Original Filename`.

| Main control | Use |
|---|---|
| `output_path` | Destination folder; leave blank for ComfyUI's output directory. |
| `image_format` | PNG, JPEG, or WebP. |
| `quality` | JPEG/WebP encoding quality. |
| `embed_workflow` | Store Workflow metadata in PNG files. |
| `show_previews` | Display temporary thumbnails. |

For transparent images, connect the matching alpha mask from the loader if you want to preserve transparency in PNG or WebP. PNG Workflow metadata may include private prompts and local paths; disable it before public sharing when needed.

See [shared export settings](#shared-export-settings) for naming, existing-file handling, and path behavior.

<details>
<summary><strong>Full image export settings and transparency notes</strong></summary>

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

</details>

---

## Save Text File

![Save Text File](./images/save_text_file.png)

Export text independently of images. Useful for prompts, captions, notes, and text generated by other nodes.

**How to use**

1. Enter the text manually or connect a STRING output to `text`.
2. Choose `.txt`, `.md`, or `.caption`.
3. Set the destination and naming mode.

**Example — save a prompt:** use `Sequential`, set `filename_prefix = Prompt`, and leave `filename` disconnected. With the default numbering, the result is `Prompt_0001.txt`.

Use `Original Filename` and connect the original filenames when exporting separate captions for existing images. Each item needs its own text; one string is not automatically repeated for every filename.

See [shared export settings](#shared-export-settings) for naming and file collisions.

<details>
<summary><strong>Full text export settings and validation</strong></summary>

| Parameter | Purpose |
|---|---|
| `text` | Literal text or one string per item in a connected list. |
| `file_extension` | `.txt`, `.md`, or `.caption`; all use UTF-8. |
| `allow_empty_text` | Allow empty or whitespace-only text; disabled by default. |

All extensions use UTF-8. Empty or whitespace-only text is rejected before writing unless `allow_empty_text` is enabled.

</details>

---

## Save Image Dataset

![Save Image Dataset](./images/save_image_dataset.png)

Export images and their captions together with matching base filenames. Designed for training datasets and organized image/caption collections.

| Save mode | Result |
|---|---|
| Images + Captions | Image and matching `.txt` caption. |
| Images Only | Images without captions. |
| Captions Only | Captions without re-exporting images. |

**Example Workflow — caption a folder of images**

| From | To |
|---|---|
| Load Images From Directory: `IMAGE` | Captioning node: image input |
| Load Images From Directory: `ORIGINAL_IMAGE` | Save Image Dataset: `images` |
| Captioning node: STRING caption | Save Image Dataset: `captions` |
| Load Images From Directory: `FILENAME` (with original naming) | Save Image Dataset: `filename` |

Choose `Images + Captions`. Sequential naming produces:

```text
IMG_0001.png
IMG_0001.txt
IMG_0002.png
IMG_0002.txt
```

> [!TIP]
> Connect the captioning node directly to `captions`. Save Image Dataset writes both files itself; a separate Save Text File node is not required.

Preserve the order of images and captions throughout the Workflow. Empty captions are rejected by default; enable `allow_empty_captions` only if they are intentional. See [shared export settings](#shared-export-settings) for naming and paired collisions.

<details>
<summary><strong>Dataset validation, caption options and write behavior</strong></summary>

Connect `images`, `captions`, and (when using original names) `filename` as needed. Empty or whitespace-only source captions are rejected before any files are written by default; enable `allow_empty_captions` only when intentional. Missing caption input or mismatched list lengths are still rejected. Optional `caption_prefix` and `caption_suffix` are applied literally. An image and caption share a single generated base name. Pair collisions are resolved together. Different image extensions with the same base name are treated as conflicts when exporting dataset images. Captions Only warns about ambiguous existing image stems.

The node consumes whole ComfyUI lists (`INPUT_IS_LIST=True`) and flattens IMAGE batches. It checks matching list lengths, names and masks before writing. It does not repeat the last caption. It cannot detect reordering by another node, so preserve the order from the loader to the captioner and saver. Each pair is staged before writing, with best-effort rollback on ordinary write failures; this is not a crash-proof multi-file transaction. A later failure can leave previously completed pairs in place.

</details>

---

## Any Switch

![Any Switch](./images/any_switch.png)

A priority switch for routing alternative inputs. Useful when a Workflow can use either a single image, a folder of images, or another source.

**How to use**

- Connect alternative inputs of the same type.
- The first available connected value, in numeric input order, is forwarded.
- Additional input sockets appear automatically as needed.

For example, connect a single-image branch to the first input and a folder-loading branch to the second. Enable only the branch you intend to use; if both are available, the first wins.

The output type follows the connected data. Any Switch is not a lazy execution gate and does not prevent upstream nodes from running.

<details>
<summary><strong>Input behavior, list support and interface compatibility</strong></summary>

Starts with `any_01` and `any_02`; a new socket appears when the last socket is connected. Unused trailing sockets are removed on disconnect, retaining at least two inputs. Existing connected slots are not renumbered.

- The first available input in numeric order wins. `None` and empty rgthree-style context dictionaries are treated as unavailable. A zero, `false`, empty string, black image or empty mask is still valid data. With no available value, the node returns `None`.
- Socket types and the output label follow the connected type (IMAGE, MASK, STRING, LATENT, MODEL, etc.). Connect alternatives of the same type; the node does not convert values. A downstream connection can establish the type when no concrete upstream type is available.
- Supports standard ComfyUI list mapping and batches without merging images or resizing them.
- The frontend extension is installed at `web/image_text_tools/vic_image_text_tools_any_switch.js` in the VicNodes root. Restart ComfyUI and refresh the browser after installation. Existing rgthree Any Switch nodes are not replaced automatically; add the VicNodes node and reconnect the links.

</details>

---

## Display Any

![Display Any](./images/display_any.png)

Inspect any connected value as readable text, without modifying the original data.

Connect a value to `source` and queue the Workflow. The result appears in a read-only, selectable text field.

| Input | What you see |
|---|---|
| STRING | Prompts, captions, analysis reports, or other text. |
| INT / FLOAT / BOOLEAN | The connected value. |
| IMAGE / MASK / LATENT | Tensor information, rather than an image preview. |
| Lists | Numbered results in their original order. |

Use Display Any to review captions before export or to display the SeedVR2 Adaptive Settings analysis report.

<details>
<summary><strong>Display limits, execution and privacy</strong></summary>

Other input types use a structured or bounded text representation. Connected tensors are summarized by shape, dtype and device. Strings preserve line breaks, zero and false are displayed normally. The node has no output socket.

The display is text-only, not an image preview. Large or deeply nested results are truncated to keep the interface responsive; tensors are summarized without transferring their contents to the CPU. The last displayed text is stored in node properties when saving a Workflow, so avoid sharing Workflows containing private text. PNG metadata saved by another node during the same execution may contain an earlier value. Display Any is an output node and can cause connected upstream branches to execute. The frontend extension is under `web/image_text_tools/`; restart ComfyUI and refresh the browser after installation. Designed for the classic node interface.

</details>

---

## Smart Photo Finish

![Smart Photo Finish](./images/smart_photo_finish.png)

Apply controlled optical softness, sensor-like noise, or film grain to decoded images for a more photographic appearance. It does not use a diffusion model or resize the image.

**How to use**

Connect a decoded IMAGE, choose a photographic preset, and adjust `strength` to taste. The node works with individual images, batches, and mixed-resolution lists.

| Main control | Recommended starting point |
|---|---|
| `preset` | Natural Photo |
| `processing_stage` | Auto |
| `strength` | 1.0; reduce for a subtler effect |
| `resolution_adaptive` | Enabled |
| `seed` | Fixed when comparing results |
| `device` | Auto; use CPU when VRAM is limited |

### Photographic presets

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

### Recommended placement in a Workflow

| Situation | Suggested preset and processing stage |
|---|---|
| After a single sampler's VAE Decode | Natural Photo · Auto |
| After a Second Sampler's VAE Decode | Subtle Realism · Second Sampler |
| After SeedVR2 or another final image upscaler | Upscale Finish · Final / Upscale |
| Low-light photography | Low Light · Final / Upscale |

For final grain, place Smart Photo Finish **after the last generative or restoration step**. A later VAE encode, sampler, or upscaler may remove or exaggerate the effect. Avoid stacking full-strength finishes unless the cumulative effect is intentional.

> [!NOTE]
> Select `Custom` before connecting or sweeping individual optical/noise controls in Experiment Studio (XY Studio) or through the API. Named presets apply their own defined effect settings.

<details>
<summary><strong>Workflow controls and preset behavior</strong></summary>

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

</details>

<details>
<summary><strong>Optical controls and blur types</strong></summary>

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

</details>

<details>
<summary><strong>Noise and grain controls</strong></summary>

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

</details>

<details>
<summary><strong>Stage adaptation, resolution scaling, output and memory</strong></summary>

| Processing stage | Blur multiplier | Noise multiplier | Usage |
|---|---:|---:|---|
| Auto | 1.00× | 1.00× | General use, including single-sampler Workflows. |
| First Sampler | 0.65× | 0.50× | Gentle processing after the initial decode. |
| Second Sampler | 0.85× | 0.80× | Intermediate treatment following a second sampler. |
| Final / Upscale | 1.00× | 1.00× | Full treatment after the final decode or upscaler. |

Auto does not inspect upstream nodes or guess the stage from image dimensions. When resolution adaptation is enabled, optical sigma and grain spacing scale with the shorter side divided by 1024, limited to 0.25–4×. For example, a 0.60-pixel optical sigma becomes 1.20 pixels on a 2048-pixel short side before stage weighting. Noise amplitude does not increase merely because resolution increases. Disabling adaptation uses pixel values directly.

**Output and memory**

Returns IMAGE with the same dimensions, batch grouping, list order, device, and floating-point dtype as the input. RGBA alpha is copied unchanged; only RGB is processed. Active effects work in float32 and clamp RGB to the normalized range. A global strength of zero or both effects disabled returns the original tensor without copying it.

Processing uses overlapping tiles for blur and globally aligned grain to avoid visible tile boundaries. Coarse noise maps are allocated on CPU, and GPU mode transfers image patches instead of uploading an entire CPU image. Full output batches are still retained in memory. CPU is a reliable option when the diffusion model or upscaler already occupies VRAM; GPU mode requires the CUDA/ROCm device selected by ComfyUI. MPS and other non-CUDA devices use CPU with Auto. Images above 100 million pixels or 32,768 pixels on either side are rejected; available memory may impose lower practical limits.

</details>

---

## SeedVR2 Adaptive Settings

![SeedVR2 Adaptive Settings](./images/seedvr2_adaptive_settings.png)

Analyze the image and recommend SeedVR2 upscale, noise, color correction, and VAE settings. The node does not upscale or modify the image or load SeedVR2 models. Image analysis runs on CPU.

### Quick start

1. Connect the decoded image to `image`.
2. Select `Fidelity`, `Scene Type = Auto`, and `Adaptive Scale` as a starting point.
3. Keep `protect_small_faces` enabled and `vae_profile = Balanced`.
4. Connect the recommended settings to SeedVR2 and run the Workflow.
5. Review the analysis panel to see the selected factor, output resolution, scene, facial risk, settings, and decision.

**Typical placement:**

```text
Second Sampler → VAE Decode → SeedVR2 Adaptive Settings → SeedVR2 → Save Image
```

A Second Sampler is optional. The node also accepts images from loaders or other processing branches. When combining both finishing nodes, place Smart Photo Finish after SeedVR2 for final photographic texture.

### Main controls

| Control | Default | What it does |
|---|---|---|
| Preset | Fidelity | Chooses the quality objective. |
| Scene Type | Auto | Estimates framing or uses a manually selected scene. |
| Resolution Mode | Adaptive Scale | Chooses adaptive amplification or a target short/long edge. |
| Max Upscale Factor | 2.00 | Sets a hard upper scale limit. |
| Max Resolution Limit | 4096 | Limits the longest output edge. |
| Protect Small Faces | Enabled | Limits adaptive scale for small faces or uncertain framing. |
| Face Detection | Auto | Uses an available local detector. |
| VAE Profile | Balanced | Manages encode/decode tiling independently of the quality preset. |

### Quality presets

| Preset | Behavior |
|---|---|
| Fidelity | Conservative amplification, zero added noise, and LAB correction. |
| Balanced | Moderate image-aware amplification, zero added noise, and LAB correction. |
| Detail Enhancement | Higher amplification within the limits, zero added noise, and wavelet correction. |
| Soft Restoration | Experimental restoration; may recommend minimal noise under specific conditions. |
| Custom | Manual scale/target, noise, and color settings; analysis and risk warnings remain available. |

### Connecting SeedVR2

**Custom SeedVR2 Video Upscaler — primary integration**

| Adaptive Settings outputs | Destination |
|---|---|
| `IMAGE` | SeedVR2 Video Upscaler image input |
| `resolution`, `max_resolution` | SeedVR2 Video Upscaler resolution controls |
| `input_noise_scale`, `latent_noise_scale`, `color_correction`, `batch_size` | Matching Video Upscaler inputs |
| `encode_*`, `decode_*` | Matching inputs of SeedVR2 (Down)Load VAE Model |
| `analysis` | Display Any (optional) |

Convert destination widgets to inputs when necessary. See the expandable connection reference below for every output and type.

**Native ComfyUI SeedVR2 — initial integration**

Keep the official native Workflow. Connect `upscale_factor` to the resize multiplier and `native_color_correction` to Post-Process SeedVR2 Output. Keep the official KSampler baseline of 1 step, CFG 1.0, Euler, Simple, and denoise 1.00. The native Workflow does not expose equivalent noise-scale widgets; do not connect the noise outputs to KSampler denoise.

Native VAE tiling must be selected manually. Full wiring instructions and differences are in the expandable reference below.

### Optional face detection

The analyzer runs on CPU and works even without OpenCV. For better facial detection when compatible OpenCV is available, install the optional **YuNet** model locally using the instructions in the expandable reference below.

No models or packages are downloaded automatically. Face detection locates faces; it does not identify people.

### Recommended settings and practical guidelines

These recommendations are based on experimental image comparisons using the custom SeedVR2 Video Upscaler. They are starting points, not fixed rules or a guarantee of visual quality.

#### Which preset should I use?

| Scene Type | Suggested preset | Initial adaptive scale range* |
|---|---|---:|
| Extreme Close-up | Fidelity / Balanced | 1.50–2.00× |
| Close-up | Balanced / Detail Enhancement | 1.50–1.75× |
| Medium Shot | Balanced | 1.40–1.60× |
| Full Body | Fidelity / Balanced | 1.25–1.50× |
| Long Shot | Fidelity | 1.15–1.35× |
| Extreme Long Shot | Fidelity | 1.10–1.25× |
| Landscape | Balanced / Detail Enhancement | 1.50–2.00× |
| Architecture | Detail Enhancement | 1.50–2.00× |
| General / Other | Fidelity / Balanced | 1.15–1.40× |

\* These are the policy's initial scene ranges, not mandatory output limits. The selected preset, measured image quality, facial protection, user limits, and resolution alignment influence the final recommendation. Manual Landscape is a suggested starting point, not yet independently validated in our tests.

**Fidelity** is the recommended default. Balanced is a good alternative for everyday processing; Detail Enhancement is useful when the image has sufficient source detail and reconstruction risk is acceptable.

#### Protect small faces

Keep `protect_small_faces` enabled for images containing people. The smallest relevant detected face helps determine the protection limit; the scene classification also considers the largest detected face.

Lower scale reduces the amount of requested reconstruction, but does not guarantee anatomical accuracy. In Custom, protection is advisory and does not override manual settings.

#### When to select the scene manually

- Use Auto for general-purpose images, particularly when faces are clearly detectable.
- Select Extreme Long Shot for scenes with very distant people or tiny faces.
- Select Landscape or Architecture for known non-portrait compositions.
- Use a manual scene if the report indicates low confidence or the estimated framing does not match the image.

> [!IMPORTANT]
> No detected faces does not establish the absence of people. The Auto mode estimates framing from detected faces, not full semantic scene recognition. When face information is unavailable, it uses a conservative general profile.

#### Resolution and detail

- Start with conservative scale factors on images containing distant people or small facial features.
- Use higher amplification for well-defined textures and non-portrait subjects when the image and hardware allow it.
- Higher output resolution is not necessarily better visual quality.

#### Noise and color correction

| Setting | Recommended starting point |
|---|---|
| `input_noise_scale` | 0.000 |
| `latent_noise_scale` | 0.000 |
| `color_correction = lab` | General use and fidelity-oriented Workflows |
| `color_correction = wavelet` | Detail Enhancement |
| `color_correction = none` | Optional baseline for color comparisons |

For images already refined by a Second Sampler, start with zero added noise. Soft Restoration may recommend `0.010` input noise and `0.005` latent noise under specific conditions, but initial portrait comparisons did not establish a clear visual advantage over zero noise. Treat these values as experimental, not mandatory.

Keep color correction consistent when comparing other parameters, since it may affect the final appearance. No method is universally superior. A connected output supplies its value to the destination widget; to isolate noise in an experiment, disconnect both noise outputs and set the custom upscaler's noise inputs directly to zero.

#### VAE profiles

| Profile | Tile size | Overlap | Suggested use |
|---|---:|---:|---|
| Low VRAM | 256 | 64 | Memory-constrained systems |
| Balanced | 512 | 128 | Recommended starting point |
| High Quality | 1024 | 256 | Larger tiles when VRAM allows |
| No Tiling | — | — | Untiled encode/decode when memory allows |
| Custom | Manual | Manual | Hardware-specific settings |

Tile size and overlap are primarily memory and processing decisions. Larger tiles are not a guarantee of better facial details. Keep `batch_size = 1` for independent still images; temporal processing requires explicitly chosen settings.

#### How to compare results

1. Use the same input image, SeedVR2 seed, DiT and VAE models.
2. Compare at equivalent display scales and inspect important regions at full resolution.
3. Examine eyes, teeth, hands, hair, textures and straight lines.
4. Change one parameter at a time to isolate its influence. A preset comparison can change several parameters together.
5. Review the analysis report, and use Experiment Studio (XY Studio) or Visual Compare for systematic testing.

If unwanted borders appear, inspect intermediate images before SeedVR2. In one tested Workflow, the border originated in the earlier VAE round-trip and disappeared when using VAE Encode (Resize), with automatic input dimensions. It was not introduced by SeedVR2 in that test.

<details>
<summary><strong>What we observed in practical tests</strong></summary>

These comparisons used the custom SeedVR2 Video Upscaler with a fixed SeedVR2 seed. They illustrate the policy's behavior, not a calibrated quality benchmark.

**Long Shot — small faces**

The smallest of two detected faces measured approximately 29 × 43 pixels.

| Face protection | Upscale factor | Recommended output |
|---|---:|---|
| Enabled | 1.117× | 1786 × 1394 |
| Disabled | 1.346× | 2154 × 1680 |

**Extreme Long Shot — people below the detector's resolution**

In a beach scene with very distant people, no faces were detected. Using Detail Enhancement with face protection enabled, changing Auto to manual Extreme Long Shot reduced the recommendation from approximately 1.35× to 1.25× (1994 × 1556). The report retained Unknown facial risk.

**Architecture — manual scene and Detail Enhancement**

A 1248 × 1600 input (2.00 MP) was enlarged to 2486 × 3186 (7.92 MP), approximately 1.99× per side. The overall perspective and major structures remained visually consistent in the preview comparison.

**Landscape — preliminary**

The mountain scene produced encouraging conservative results in Auto. A follow-up run selected Extreme Long Shot manually instead of Landscape, so the 1.50–2.00× manual Landscape range remains a suggested starting point rather than an independently validated result.

**Soft Restoration — experimental noise**

The initial large-face portrait test recommended 0.010 input noise and 0.005 latent noise. A follow-up with both noise inputs set to zero showed no clear visual advantage from adding noise in this particular comparison. This is not a general conclusion about restoration of degraded inputs.

</details>

### Technical reference

Open the sections below for complete parameter definitions, optional setup, backend-specific connections, and known limitations.

<details>
<summary><strong>All analysis and resolution parameters</strong></summary>

| Parameter | Default | Purpose |
|---|---|---|
| `image` | — | A floating-point RGB/RGBA IMAGE or a same-resolution IMAGE batch. |
| `preset` | Fidelity | Quality objective; independent of the selected composition. |
| `scene_type` | Auto | Estimate framing from face size, or select the composition manually. |
| `resolution_mode` | Adaptive Scale | Adaptive recommendation, Target Short Edge, or Target Long Edge. |
| `target_resolution` | 2048 | Requested edge in target modes; ignored in Adaptive Scale. |
| `min_upscale_factor` | 1.00 | Preferred minimum amplification; hard limits, the requested target and facial protection take priority. |
| `max_upscale_factor` | 2.00 | Hard upper factor; accepted range is 1.00–4.00. |
| `max_resolution_limit` | 4096 | Hard longest-edge cap, aligned down to an even value. Set 0 to use a module ceiling of 16384 px. |
| `protect_small_faces` | true | Limit automatic recommendations using absolute face pixels, proportional face size and image quality. Advisory only in Custom. |
| `face_detection` | Auto | Prefer a user-supplied local YuNet model, otherwise use OpenCV Haar if available. Also supports OpenCV Haar, YuNet (Local) and Disabled. |
| `vae_profile` | Balanced | Independent encoding/decoding tiling profile. |
| `batch_size` | 1 | SeedVR2 custom frame grouping; valid values follow 4n+1. Keep 1 for independent still images. |

Measurements include resolution, aspect ratio, megapixels, contrast, gradient-based sharpness and blur proxies, noise estimated from lower-detail samples, edge density and detail complexity. Low contrast or insufficient samples can produce an Unknown estimate rather than a false quality classification. The input is not modified. For RGBA, transparent pixels are composited against neutral gray **for measurement only**; the original channels are passed through.

</details>

<details>
<summary><strong>Scene analysis, protection policy and preset behavior</strong></summary>

The largest detected face informs Auto framing; the smallest relevant face limits the recommended scale. Auto falls back to General / Other when framing is uncertain. Small, profile, occluded, or unsampled faces may be missed.

Soft Restoration may recommend 0.010 input noise and 0.005 latent noise for a clean, highly detailed image with low estimated facial risk, or a manually selected Landscape/Architecture scene with a successful scan. Otherwise both remain zero. These values are experimental.

In Custom, set `custom_upscale_factor` (default 1.50) for Adaptive Scale, or use the selected target mode. `custom_input_noise_scale` and `custom_latent_noise_scale` default to 0.000, and `custom_color_correction` defaults to lab. These advanced controls are ignored outside Custom. Manual resolution conflicts with hard limits are rejected rather than silently replacing the requested setting; even-pixel alignment may cause a small reported adjustment.

</details>

<details>
<summary><strong>Resolution limits and alignment</strong></summary>

The custom SeedVR2 upscaler interprets `resolution` as the shortest edge and `max_resolution` as the longest-edge cap. This controller emits an even shortest-edge value between 16 and 16384, with an even hard cap. `upscale_factor`, `target_width` and `target_height` describe the same planned geometry, accounting for rounding.

No downscaling is requested. If a target is below the input dimensions, non-Custom mode retains at least the original dimensions where legal. If the hard limits or minimum backend dimensions make preservation impossible, the node raises a descriptive error. Target sizes are goals rather than guarantees; even-pixel alignment, aspect ratio and backend-specific alignment may cause small differences. Overrides and conflicts are reported.

</details>

<details>
<summary><strong>VAE settings and custom tile restrictions</strong></summary>

No Tiling sets both tiling booleans to false; size 512 and overlap 128 are then ignored.

In VAE Profile Custom, `encode_tiled`, `encode_tile_size`, `encode_tile_overlap`, `decode_tiled`, `decode_tile_size` and `decode_tile_overlap` are independent. Each tile size uses multiples of 64 (64–4096) for a shared valid subset of native and custom schemas; each overlap uses multiples of 32 and must be smaller than its tile. The default custom values are enabled, 512 and 128 for both stages. Some native VAE nodes further adjust overlap internally. Tiling primarily controls memory, throughput and seams, not facial fidelity. No Tiling can increase VRAM requirements considerably.

</details>

<details>
<summary><strong>Install and configure local face detection (YuNet / Haar)</strong></summary>

No additional dependency is mandatory. With OpenCV already installed, Auto can use its packaged frontal-face Haar cascade. For the optional lightweight YuNet detector, obtain the trusted model from the [OpenCV Zoo](https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet) yourself and place the compatible 2023 model in:

```text
ComfyUI/models/seedvr2_adaptive/face_detection_yunet_2023mar.onnx
```

Use an OpenCV build supporting FaceDetectorYN and this model (the 2023 model is intended for compatible OpenCV 4.x builds). The node never downloads a model or installs OpenCV. Restart ComfyUI after installing the detector/model. If it cannot be initialized, Auto attempts Haar; if neither is available or a scan fails, the report warns and the recommendation stays conservative. Manual Scene Type works without either detector.

The overview scan is bounded to 1280 px per side; larger images receive additional bounded tile scans to improve small-face coverage. On very large images, the scan may leave gaps. Detection confidence and estimated reconstruction risk are heuristic, not calibrated probabilities.

</details>

<details>
<summary><strong>Full custom SeedVR2 connection reference</strong></summary>

Connect the following outputs to the corresponding widgets/sockets. Expose widget inputs if needed by your ComfyUI frontend version.

| Output | Type | Destination |
|---|---|---|
| IMAGE | IMAGE | SeedVR2 Video Upscaler image input; original image/batch unchanged. |
| resolution | INT | Video Upscaler: resolution |
| max_resolution | INT | Video Upscaler: max_resolution |
| input_noise_scale | FLOAT | Video Upscaler: input_noise_scale |
| latent_noise_scale | FLOAT | Video Upscaler: latent_noise_scale |
| color_correction | COMBO | Video Upscaler: color_correction (lab, wavelet, wavelet_adaptive, hsv, adain, none) |
| batch_size | INT | Video Upscaler: batch_size |
| encode_tiled | BOOLEAN | SeedVR2 (Down)Load VAE Model: encode_tiled |
| encode_tile_size | INT | VAE Model: encode_tile_size |
| encode_tile_overlap | INT | VAE Model: encode_tile_overlap |
| decode_tiled | BOOLEAN | VAE Model: decode_tiled |
| decode_tile_size | INT | VAE Model: decode_tile_size |
| decode_tile_overlap | INT | VAE Model: decode_tile_overlap |
| upscale_factor | FLOAT | Recommended multiplier (also used for native resize). |
| analysis | STRING | Display Any or another text node. |
| target_width | INT | Estimated even target width. |
| target_height | INT | Estimated even target height. |
| native_color_correction | COMBO | Native post-processing method; separate from the custom COMBO. |

The COMBO outputs use ComfyUI's actual COMBO socket type, not STRING or a wildcard. They only emit members of their respective known option sets. Model selection, attention, BlockSwap, offload, seed and compilation remain under user control.

</details>

<details>
<summary><strong>Full native ComfyUI SeedVR2 connection reference</strong></summary>

Keep the official native SeedVR2 Workflow intact and connect the adaptive outputs at the following points.

| Adaptive output | Native destination |
|---|---|
| IMAGE | Original image path, retaining the Workflow's alpha join if needed. |
| upscale_factor | Resize Image/Mask → scale by multiplier → multiplier |
| target_width + target_height | Alternative: Resize Image/Mask → scale dimensions (crop disabled) |
| native_color_correction | Post-Process SeedVR2 Output → color_correction_method |
| encode_tile_size / encode_tile_overlap | VAE Encode (Tiled) → tile_size / overlap, if that node is used |
| decode_tile_size / decode_tile_overlap | VAE Decode (Tiled) → tile_size / overlap, if that node is used |

The native color choices are lab, wavelet, adain and none. For a manual custom choice of hsv or wavelet_adaptive, the separate native output recommends lab and reports the difference; the custom output remains unchanged.

The native Workflow uses SeedVR2 preprocessing, VAE Encode, Apply SeedVR2 Conditioning, KSampler, VAE Decode and SeedVR2 post-processing. Keep the official one-step baseline: **1 step, CFG 1.0, Euler, Simple, denoise 1.00**. Native SeedVR2 does not expose the same input/latent noise scale widgets; do not connect either noise output to KSampler denoise. The tiled/untiled VAE nodes must be chosen manually in the native Workflow. No external node is patched. The shared geometry and typed outputs are based on the official schemas; verify live connections against the installed ComfyUI and SeedVR2 versions.

</details>

<details>
<summary><strong>Analysis report, lists, batches and video limitations</strong></summary>

The read-only report appears in the classic node after execution and is also returned as `analysis`. It includes input/estimated output dimensions, factor, scene and confidence, detector status, face count and smallest face, sharpness, noise, complexity, risk, settings and reasons for any limits. The inline report is runtime-only and is not saved as a Workflow widget value.

A same-resolution IMAGE batch is analyzed frame by frame; a single scalar settings tuple uses the most conservative recommendation and highest relevant risk across all frames. The entire IMAGE batch is passed through unchanged. Mixed-resolution ComfyUI IMAGE **lists** follow normal ComfyUI list mapping: each list element is processed separately and has its own recommendation. This is not temporal tracking or video scene analysis. For videos, select the downstream temporal configuration explicitly; the adapter never increases batch_size automatically.

</details>

> [!NOTE]
> Image statistics, scene confidence and reconstruction risk are experimental heuristics, not calibrated quality scores or a prediction of anatomy. Detection may miss small or occluded faces. The node does not perform facial recognition, inpainting or Face Detailer processing.

---

## Shared export settings

The three export nodes — Save Images, Save Text File, and Save Image Dataset — follow the same file naming and destination rules.

### Naming files

| Naming mode | Example |
|---|---|
| Sequential (default) | `IMG_0001.png` |
| Original Filename | `photo.png` |
| Prefix + Original | `EDIT_photo.png` |
| Original + Suffix | `photo_EDIT.png` |
| Custom Filename | `My Image.png` |

Use Sequential for generated files, or connect the loader's `FILENAME` to preserve existing names. Each dataset image and its caption share the same base filename.

### Existing files

| Option | Behavior |
|---|---|
| Rename | Add a numbered suffix and keep existing files. |
| Skip | Skip a conflicting item or image/caption pair. |
| Overwrite | Replace existing files. |
| Error | Stop on a naming conflict before writing. |

The default output directory is ComfyUI's output directory. External destinations must be explicitly authorized.

<details>
<summary><strong>Advanced naming and export behavior</strong></summary>

Connect the loader's `FILENAME` to the optional `filename` input when using original names. To enter a literal filename, convert the socket to a widget if necessary. A single literal name is valid only for one item; no implicit broadcasting occurs. Use Sequential for many generated images.

`filename_prefix`, `filename_delimiter`, `filename_suffix`, `number_padding`, and `start_index` control naming. Prefix + Original and Original + Suffix concatenate the supplied prefix/suffix literally. Custom Filename takes a base name without an extension. Sequential indices restart for each node execution; Rename avoids overwrites rather than continuing the previous index automatically.

Overwrite rejects duplicate destination names within the same run. For dataset export, Rename and Skip apply to both members of a pair.

`output_path` is absolute or relative to ComfyUI's output directory. Missing permitted subfolders are created automatically. Save outputs contain only successfully written paths; COUNT excludes skipped items. The console reports saved, skipped and renamed items.

Interrupt is checked between items; completed exports remain saved. Module-generated previews older than seven days may be removed during preview creation. PNG Workflow metadata may contain private prompts and local paths; disable `embed_workflow` before public sharing if needed. If rollback fails, recovery backups are retained where possible and their paths are logged.

</details>

## Directory permissions

> [!IMPORTANT]
> External source and destination folders must be authorized before the directory loader or savers can access them.

The module creates a local `.config` file on startup if it does not exist. Edit that file, not the distributed `.config.example`.

```text
ComfyUI/custom_nodes/comfyui-vicnodes/modules/image_text_tools/.config
```

Example (Windows):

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

Replace the example paths with your own absolute directories. A folder used for both loading and exporting should be included in both lists. Save the JSON and run the Workflow again; no restart is necessary.

Keep `.config` local and do not commit it to Git. Authorize only directories that are intended for use.

<details>
<summary><strong>Directory policy details and examples</strong></summary>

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

</details>

## Requirements

- A working ComfyUI installation with PyTorch, NumPy, and Pillow.
- The classic node interface for the Any Switch and Display Any frontend features, Smart Photo Finish preset controls, and the SeedVR2 Adaptive Settings report.
- Optional: an existing compatible OpenCV installation and local detector for facial analysis.

The module does not require Inspire Pack, WAS Node Suite, rgthree-comfy or SeedVR2 to load. Restart ComfyUI and refresh the browser after installation or updating frontend extensions.

All parameters have English tooltips. Widgets remain visible in this release; controls that do not apply to the selected mode are ignored where documented.

## Latest release

**Version 1.2.0 — SeedVR2 Adaptive Settings**

<details>
<summary><strong>Release highlights</strong></summary>

- Added SeedVR2 Adaptive Settings, a CPU-based image analyzer and settings controller with unmodified IMAGE passthrough.
- Added composition-aware scale recommendations, optional local face detection, small-face protection, five quality presets and independent VAE tiling profiles.
- Added typed outputs for the SeedVR2 custom upscaler and VAE loader, plus dedicated native resize and color-correction outputs.
- Added a read-only analysis report and conservative shared-batch recommendations with explicit warnings and resolution limits.
- Preserved all seven existing node IDs, inputs, outputs, defaults and directory permissions. SeedVR2 and OpenCV remain optional.

</details>

## Sources

**SeedVR2 and face detection**

- [SeedVR2 Video Upscaler — original custom node](https://github.com/numz/ComfyUI-SeedVR2_VideoUpscaler) — upscale implementation and parameter definitions.
- [SeedVR2 custom upscaler schema](https://github.com/numz/ComfyUI-SeedVR2_VideoUpscaler/blob/main/src/interfaces/video_upscaler.py) and [VAE loader schema](https://github.com/numz/ComfyUI-SeedVR2_VideoUpscaler/blob/main/src/interfaces/vae_model_loader.py) — typed outputs, resolution semantics, noise scales and tiling.
- [ComfyUI — native SeedVR2 tutorial](https://docs.comfy.org/tutorials/utility/seedvr2) and [official 7B Workflow template](https://github.com/Comfy-Org/workflow_templates/blob/main/templates/utility_seedvr2_7b_int8_upscale_image.json) — native one-step Workflow and resize/conditioning/post-processing.
- [ComfyUI — native resize implementation](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_extras/nodes_post_processing.py), [native post-processing documentation](https://github.com/Comfy-Org/embedded-docs/blob/main/comfyui_embedded_docs/docs/SeedVR2PostProcessing/en.md), and [backend connection validation](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_execution/validation.py) — geometry and COMBO compatibility.
- [OpenCV Zoo — YuNet face detector](https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet) and [OpenCV Haar cascade data](https://github.com/opencv/opencv/tree/4.x/data/haarcascades) — optional local detection.

**Image processing and ComfyUI**

- [PyTorch — Tensor operations and functional image filtering](https://docs.pytorch.org/docs/stable/nn.functional.html)
- [PyTorch — Random number generation](https://docs.pytorch.org/docs/stable/generated/torch.Generator.html)
- [ComfyUI — Data Lists and List Processing](https://docs.comfy.org/custom-nodes/backend/lists)
- [ComfyUI — Custom Node Properties](https://docs.comfy.org/custom-nodes/backend/server_overview)
**Node design references**

- [ComfyUI-Inspire-Pack](https://github.com/ltdrdata/ComfyUI-Inspire-Pack) — inspiration for mixed-resolution list loading.
- [WAS Node Suite](https://github.com/ltdrdata/was-node-suite-comfyui) — inspiration for configurable image/text export and directory permissions.
- [rgthree-comfy — Any Switch](https://github.com/rgthree/rgthree-comfy/blob/main/py/any_switch.py) — reference for priority-based universal switching. [Frontend behavior](https://github.com/rgthree/rgthree-comfy/blob/main/src_web/comfyui/any_switch.ts).
- [rgthree-comfy — Display Any](https://github.com/rgthree/rgthree-comfy/blob/main/py/display_any.py) — reference for universal text inspection. [Frontend behavior](https://github.com/rgthree/rgthree-comfy/blob/main/src_web/comfyui/display_any.ts).
- [ComfyUI-Florence2](https://github.com/kijai/ComfyUI-Florence2) — reference for STRING caption output compatibility.

## License

See the [VicNodes LICENSE](../../LICENSE).

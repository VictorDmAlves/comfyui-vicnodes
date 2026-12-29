<div align="center">

# Smart Tile Upscaler

**Flexible tile preparation and seamless image reconstruction for ComfyUI.**

![Smart Tile Upscaler Workflow](./images/main.png)

</div>

**Smart Tile Upscaler** simplifies tile-based image enhancement with two nodes: one prepares overlapping tiles, and the other reconstructs the processed image. Designed and tested for use with **SeedVR2**, it also works as a preparation-and-reassembly pipeline around compatible external image processors.

The module **does not perform AI upscaling itself**. Your chosen upscaler processes each tile; Smart Tile Upscaler handles the resizing, tile geometry, preview gallery, and final assembly.

## Latest release

### 1.0.2
- Added tile_scale to the existing VIC_TILE_INFO metadata for seamless integration with SeedVR2 Native Upscaler's Smart Tile resolution mode.
- Improved RGB/RGBA compatibility in Reassemble, automatically detecting processed tile channels and normalizing mixed outputs.
- Preserved existing alpha channels, added opaque alpha when necessary, and introduced warnings when original transparency is lost.
- Updated memory preflight calculations to account for the actual output channel count.
- Expanded regression tests for channel normalization, transparency handling, metadata compatibility, and resized tiles.
- Updated documentation with the recommended SeedVR2 Native Upscaler Workflow and Adaptive Settings integration.
- Preserved backward compatibility with v1.0.1, including node IDs, inputs, outputs, defaults, tiling geometry, blending methods, and existing Workflows.

### 1.0.1
- Added memory preflight checks before large tile and reconstruction allocations, without changing existing resolution or tile-count limits.
- Strengthened `tile_info` validation to reject corrupted dimensions, tile coordinates, indices, and processing order before reconstruction.
- Expanded regression tests, with optional integration checks for ComfyUI's native Lanczos resize.
- Updated technical limitations and removed an outdated experimental code description.

### 1.0
- Initial stable release of Smart Tile Upscaler for VicNodes.
- Added Smart Tile | Prepare and Smart Tile | Reassemble.
- Added customizable image scaling, tile grids, overlap, and automatic reconstruction.
- Added four clean, individual tile preview modes and four blending methods.
- Designed for independent tile processing with external upscalers such as SeedVR2.

## Nodes

| Node | Internal ID | Purpose |
|---|---|---|
| **Smart Tile \| Prepare** | `VicSmartTilePrepare` | Upscale and split an image into overlapping tiles; output an ordered `IMAGE` list, reconstruction metadata, and a preview gallery. |
| **Smart Tile \| Reassemble** | `VicSmartTileReassemble` | Resize, align, blend, and reconstruct the processed tiles using the metadata from Prepare. |

## Workflow

```text
Input image
    |
    v
Smart Tile | Prepare
    |-- tiles (IMAGE list) --> SeedVR2 Video Upscaler --+--> Smart Tile | Reassemble --> Save Image
    |                                                  |
    |-- tile_info (VIC_TILE_INFO) -----------------------+
    |
    +-- preview (IMAGE list) --> Preview Image
```

Connect the **VAE** and **DiT** loaders directly to SeedVR2 as usual. The preview output is optional and does not affect the images sent for processing.

> **Recommended:** Refine your image with a second sampler pass before Smart Tile + SeedVR2 when you want additional detail. This is optional if the source image is already high-resolution and visually clean.

**Important:** Connect Prepare's `tiles` directly to the SeedVR2 `image` input, and connect SeedVR2's `IMAGE` output to `Reassemble.tiles`. **Do not convert the IMAGE list into a batch.** Each tile should be processed independently, in its original order. For the illustrated SeedVR2 Workflow, `batch_size = 1` is recommended.

## Native SeedVR2 Workflow (recommended for native models)

The **SeedVR2 Native Upscaler** supports a dedicated Smart Tile resolution mode. It uses Prepare's metadata to apply the same multiplier (1 / tile_scale) to each tile. The original external-upscaler Workflow above remains supported.

- Analyze the complete image with SeedVR2 Adaptive Settings **before** Prepare, not after splitting it. Connect Adaptive Settings.IMAGE → Prepare.image and Adaptive Settings.upscale_factor → Prepare.upscale_by.
- Connect Prepare.tiles → Native Upscaler.image, and Prepare.tile_info → both Native Upscaler.tile_info and Reassemble.tile_info.
- Select Smart Tile in Native Upscaler.resolution_mode; connect Adaptive Settings.color_correction (optional) and the native MODEL/VAE loaders. Connect Native Upscaler.IMAGE → Reassemble.tiles.
- Start with a 3 × 3 grid, overlap 0.20, tile_scale 1.00, fixed seed, Balanced VAE, cosine blending, color_match off, and output_scale 1.00. Adaptive Settings can be bypassed if you prefer a manually selected global upscale_by (e.g. 2.00).

For this native mode, use tile_scale between 0.125 and 1.00. The native multiplier is derived from the metadata rather than chosen independently for each tile. A tile_scale of 1.00 avoids downsampling the prepared tiles before generative processing. Reassemble retains the canvas dimensions (unless output scaling or restoration is enabled). If a tile would exceed the Native Upscaler's max_resolution cap, increase the grid density or cap before running. Shared settings help consistency but cannot guarantee identical details across tiles.

See [Image and Text Tools — Smart Tile Workflow](../image_text_tools/README.md#smart-tile-workflow) for complete native connections and setup recommendations.

## Example: Smart Tile + SeedVR2 Workflow

<div align="center">

![Smart Tile Upscaler with SeedVR2 VAE and DiT loaders](./images/example.png)

</div>

## Smart Tile | Prepare

The first resize (`upscale_by`) acts on the complete input image. Prepare then divides the resized canvas into overlapping regions and optionally resizes each tile (`tile_scale`) before sending it to the external upscaler. Reconstruction coordinates are preserved independently of this second resize.

| Setting | Default | Description |
|---|---|---|
| `upscale_by` | `2.00` | Scale factor applied to the entire image before tiling. |
| `upscale_method` | `lanczos` | Interpolation used for the initial resize. |
| `rows` / `cols` | `4` / `4` | Number of tile rows and columns. |
| `overlap` | `0.10` | Overlap fraction relative to each base tile's dimensions. |
| `tile_scale` | `0.25` | Resize factor for each tile after splitting. |
| `tile_resize_method` | `lanczos` | Interpolation used for tile resizing. |
| `preview_mode` | `Grid` | Choose the images displayed in the preview gallery. |
| `layout_mode` | `Preserve full image` | Tile placement strategy; see **Layout modes** below. |
| `overlap_x` / `overlap_y` | `0` / `0` | Optional pixel adjustments to horizontal/vertical overlap. |

### Outputs

| Output | Type | Use |
|---|---|---|
| `tiles` | `IMAGE` list | Ordered tiles sent to SeedVR2; one image per list entry. |
| `tile_info` | `VIC_TILE_INFO` | Original/prepared sizes, tile and core coordinates, grid layout, overlaps, tile_scale, and ordering needed for reconstruction. |
| `preview` | `IMAGE` list | Individual clean images for the native `Preview Image` gallery. |

### Preview modes

Connect `preview` to ComfyUI's **Preview Image** node. You can select and inspect each image directly in its native gallery; no additional frontend extension is required.

| Mode | What the gallery displays |
|---|---|
| `Grid` | Each tile's core area, excluding overlap margins. |
| `Grid + Overlap` | Each complete tile, including its overlap area, before `tile_scale`. |
| `Original` | The complete prepared image, without overlays. |
| `SeedVR2 Input` | The actual resized tiles sent to SeedVR2, after `tile_scale`. |

All four modes display **clean images without drawn grid lines**. With a `4 × 4` grid, the tile-based modes show **16 images** per source image; `Original` shows one. Preview settings do not change the `tiles` or `tile_info` outputs.

### Layout modes

- **`Preserve full image`** (default) includes every border pixel, even when image dimensions do not divide evenly into rows and columns. Resulting edge tiles may differ slightly in size.
- **`Essentials compatible`** follows the placement scheme of ComfyUI Essentials' Image Tile node for closer comparisons with existing Workflows. On nondivisible dimensions, small strips at the right and bottom edges may be omitted, as in the reference algorithm.

The `overlap` value refers to the **base tile size**, not the final intersection width. Neighboring tiles expand toward each other, so their shared area can be larger than the entered fraction.

The effective overlap is limited to half the smallest base tile dimension on each axis. Additional `overlap_x` and `overlap_y` values are included in this calculation, but cannot exceed the effective limit. This prevents excessively expanded tile regions.

## Smart Tile | Reassemble

Reassemble reads `tile_info`, returns processed tiles to their recorded coordinates, and combines the overlapping regions. No separate tile count or overlap configuration is needed in this node.

| Setting | Default | Description |
|---|---|---|
| `blend_mode` | `feather` | `feather` for linear weighted transitions; `cosine` for smoother ramps; `legacy` for sequential Essentials-style blending; `hard` for core-only joins. |
| `blend_strength` | `1.00` | Proportion of the available overlap used for `feather`/`cosine` blending. |
| `resize_method` | `lanczos` | Resize each processed tile to its recorded reconstruction dimensions. |
| `output_scale` | `1.00` | Optional resize after assembly. |
| `color_match` | `off` | Optional overlap color correction; use carefully, as it can shift tones. |
| `color_match_strength` | `0.35` | Strength of the optional color correction. |
| `restore_original_size` | `false` | Restore the size before `upscale_by`, prior to applying `output_scale`. |

For comparisons with an existing ComfyUI Essentials tiling Workflow, try **`Essentials compatible`** in Prepare and **`legacy`** in Reassemble. Even then, results processed by SeedVR2 are not necessarily pixel-identical to the original chain.

## Notes and limitations

- **Minimum tile size:** Each tile must be at least 16 × 16 pixels after `tile_scale` is applied. Smaller tiles are rejected before processing.
- **Prepared canvas limit:** Prepare rejects resized canvases larger than 256 megapixels. This is a basic safety limit, not a guarantee that the image will fit in available RAM or VRAM.
- **Memory preflight:** Prepare and Reassemble estimate temporary memory needs before large allocations and can reject a run if the estimated requirement exceeds available memory. This is a best-effort safeguard, not an exact prediction or a guarantee against out-of-memory errors. On devices without a supported memory query, no memory-based rejection is applied.
- **Keep tile order unchanged.** Reordering or batching intermediate images can cause incorrect reconstruction or unintended interaction between tiles.
- **Memory usage scales with tile count and image size.** A maximum of 256 tiles across all input images is enforced. Previewing many full-resolution tiles can also use considerable memory.
- **RGB/RGBA compatibility:** Reassemble uses the actual processed tile format, independently of the source format. RGB-only outputs remain RGB; RGBA outputs retain their alpha. Mixed tiles are reconstructed as RGBA, with opaque alpha added to RGB tiles. If the external processor discards source alpha, Reassemble logs a warning; lost transparency cannot be restored.
- **Blending reduces visible seams; it cannot guarantee identical details** when an external model produces inconsistent content across adjacent tiles.

## Sources and credits

- [ComfyUI — List Processing](https://docs.comfy.org/custom-nodes/backend/lists) — `OUTPUT_IS_LIST` / `INPUT_IS_LIST`, and list-versus-batch behavior.
- [ComfyUI Frontend — ImagePreview.vue](https://github.com/Comfy-Org/ComfyUI_frontend/blob/main/src/renderer/extensions/vueNodes/components/ImagePreview.vue) — native image gallery/preview behavior.
- [ComfyUI — Native ImageScaleBy](https://github.com/Comfy-Org/ComfyUI/blob/master/nodes.py) — resize methods and implementation reference.
- [ComfyUI Essentials — Image Tile / Image Untile](https://github.com/cubiq/ComfyUI_essentials/blob/main/image.py) — tiling, overlap conventions, and reference blending behavior. Thanks to **cubiq** for the original nodes.
- [SeedVR2 Video Upscaler](https://github.com/numz/ComfyUI-SeedVR2_VideoUpscaler) — external model integration in the illustrated Workflow. Thanks to **numz** and its contributors; SeedVR2 is not bundled with Smart Tile Upscaler.
- [ComfyUI issue #16129](https://github.com/Comfy-Org/ComfyUI/issues/16129) — related report concerning batched SeedVR2 image processing; included as background context, not as a compatibility guarantee.
- [VicNodes](https://github.com/VictorDmAlves/comfyui-vicnodes) — parent repository and module collection.

## License

See the [VicNodes LICENSE](../../LICENSE).

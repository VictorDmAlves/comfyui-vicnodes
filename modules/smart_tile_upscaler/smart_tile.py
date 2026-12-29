"""VicNodes Smart Tile - stable, SeedVR2-agnostic two-node tiling bridge.

ComfyUI images are BHWC tensors. IMAGE list outputs are deliberately separate
one-frame tensors, allowing video upscalers to process each tile independently.
"""
from __future__ import annotations

import logging
import math
from typing import Any

import torch

_LOG = logging.getLogger("VicNodes.SmartTile")
_FORMAT = "VIC_TILE_INFO"
_VERSION = 1
_METHODS = ["lanczos", "bicubic", "bilinear", "area", "nearest-exact"]
_MAX_TILES = 256
_MAX_PREPARED_PIXELS = 16000 * 16000
_MIB = 1024 * 1024


def _available_memory_bytes(device: torch.device) -> int | None:
    """Best-effort local memory availability; never require an extra package."""
    if device.type == "cuda":
        try:
            free, _ = torch.cuda.mem_get_info(device)
            # PyTorch can reuse unallocated blocks in its caching allocator.
            cached = torch.cuda.memory_reserved(device) - torch.cuda.memory_allocated(device)
            return max(0, int(free) + max(0, int(cached)))
        except (RuntimeError, AssertionError, ValueError):
            return None
    if device.type == "cpu":
        try:
            import psutil  # Optional: ComfyUI environments commonly include psutil.
            return int(psutil.virtual_memory().available)
        except (ImportError, OSError, AttributeError):
            return None
    # MPS/DirectML and other backends: no portable, reliable free-memory API.
    return None


def _check_memory_budget(estimated_extra_bytes: int, device: torch.device, stage: str) -> None:
    """Preflight major allocations without imposing new fixed resolution caps.

    Estimates are deliberately approximate: external processors and allocator
    fragmentation may still use additional RAM/VRAM. No new required dependency.
    """
    available = _available_memory_bytes(device)
    if available is None:
        if estimated_extra_bytes > 1024 * _MIB:
            _LOG.warning("Smart Tile %s: unable to check available %s memory; estimated extra allocation %.1f GiB.",
                         stage, device.type, estimated_extra_bytes / (1024 * _MIB))
        return
    # Leave 10% headroom for ComfyUI, the memory allocator, and other nodes.
    if estimated_extra_bytes > int(available * 0.90):
        raise ValueError(
            f"Smart Tile {stage}: estimated additional memory "
            f"{estimated_extra_bytes / _MIB:.0f} MiB exceeds the available "
            f"{available / _MIB:.0f} MiB safety budget on {device.type}. "
            "Reduce image size, tile count, or process one image at a time."
        )


def _estimate_prepare_bytes(image: torch.Tensor, width: int, height: int,
                            placements: list[dict], tile_scale: float) -> int:
    """Estimate peak extra space for resized canvas, tiles, and resize scratch."""
    count, old_h, old_w, channels = image.shape
    bytes_per_pixel = image.element_size() * channels
    prepared_pixels = count * width * height
    prepared_bytes = prepared_pixels * bytes_per_pixel if (width, height) != (old_w, old_h) else 0
    tiled_scaled_pixels = 0
    largest_tile_pixels = 0
    for region in placements:
        w, h = region["x1"] - region["x0"], region["y1"] - region["y0"]
        largest_tile_pixels = max(largest_tile_pixels, w * h,
                                  max(1, round(w * tile_scale)) * max(1, round(h * tile_scale)))
        tiled_scaled_pixels += max(1, round(w * tile_scale)) * max(1, round(h * tile_scale))
    # One tile can be resized at a time; tiles already produced remain resident.
    tile_bytes = count * tiled_scaled_pixels * bytes_per_pixel
    scratch_bytes = 2 * largest_tile_pixels * bytes_per_pixel
    # Native Lanczos may use extra CPU copies; this is a conservative preflight,
    # not an exact memory accounting of PIL or the external upscaler.
    return prepared_bytes + tile_bytes + scratch_bytes


def _validate_tile_info(info: dict, tile_count: int) -> None:
    """Reject incomplete, reordered or forged metadata before allocating canvases."""
    regions = info.get("regions")
    if not isinstance(regions, list) or len(regions) != tile_count:
        raise ValueError(f"Smart Tile Reassemble: expected {len(regions) if isinstance(regions,list) else '?'} "
                         f"processed tiles, received {tile_count}. Ensure SeedVR2 returns exactly one image per tile, "
                         "and do not insert Image List to Image Batch before this node.")

    def integer(key: str, minimum: int = 0) -> int:
        value = info.get(key)
        if type(value) is not int or value < minimum:
            raise ValueError(f"Smart Tile Reassemble: invalid tile_info '{key}'.")
        return value

    integer("original_width", 1)
    integer("original_height", 1)
    prepared_w, prepared_h = integer("prepared_width", 1), integer("prepared_height", 1)
    canvas_w, canvas_h = integer("canvas_width", 1), integer("canvas_height", 1)
    rows, cols = integer("rows", 1), integer("cols", 1)
    image_count, channels = integer("image_count", 1), integer("channels", 1)
    ox, oy = integer("overlap_x"), integer("overlap_y")
    layout = info.get("layout_mode")
    if channels not in (3, 4) or rows > 32 or cols > 32 or layout not in (
            "Preserve full image", "Essentials compatible"):
        raise ValueError("Smart Tile Reassemble: invalid tile_info channels, grid or layout mode.")
    if prepared_w * prepared_h > _MAX_PREPARED_PIXELS:
        raise ValueError("Smart Tile Reassemble: tile_info prepared canvas exceeds 256 megapixels.")
    if rows * cols * image_count > _MAX_TILES or rows * cols * image_count != tile_count:
        raise ValueError("Smart Tile Reassemble: tile_info grid/image count does not match processed tiles.")
    # The v1.0 producer stores *effective*, clamped overlap. Recreate the
    # original placement with that same effective overlap (fraction set to 0).
    try:
        expected, expected_w, expected_h, expected_ox, expected_oy = _make_layout(
            prepared_w, prepared_h, rows, cols, 0.0, ox, oy, layout)
    except (ValueError, ZeroDivisionError) as exc:
        raise ValueError("Smart Tile Reassemble: invalid tile_info geometry.") from exc
    if (canvas_w, canvas_h, ox, oy) != (expected_w, expected_h, expected_ox, expected_oy):
        raise ValueError("Smart Tile Reassemble: tile_info canvas or overlap is inconsistent.")
    for index, region in enumerate(regions):
        if not isinstance(region, dict):
            raise ValueError(f"Smart Tile Reassemble: tile_info region #{index} is not an object.")
        expected_region = expected[index % (rows * cols)]
        expected_source = index // (rows * cols)
        for key, value in (*expected_region.items(), ("source_index", expected_source), ("tile_index", index)):
            if type(region.get(key)) is not int or region[key] != value:
                raise ValueError(f"Smart Tile Reassemble: tile_info region #{index} has invalid '{key}'.")
        seed_width, seed_height = region.get("seed_width"), region.get("seed_height")
        tile_w, tile_h = region["x1"] - region["x0"], region["y1"] - region["y0"]
        if (type(seed_width) is not int or type(seed_height) is not int or
                seed_width < 16 or seed_height < 16 or
                seed_width > max(1, round(tile_w * 4)) or
                seed_height > max(1, round(tile_h * 4))):
            raise ValueError(f"Smart Tile Reassemble: tile_info region #{index} has invalid SeedVR2 input size.")


def _estimate_reassemble_bytes(info: dict, output_scale: float,
                               restore_original: bool, channels: int | None = None) -> int:
    """Estimate extra accumulators, tiles, full outputs and final batch copy."""
    width, height = info["canvas_width"], info["canvas_height"]
    count = info["image_count"]
    channels = info["channels"] if channels is None else channels
    canvas_pixels = width * height
    resized_pixels = (info["original_width"] * info["original_height"]
                      if restore_original else canvas_pixels)
    if abs(output_scale - 1.0) > 1e-6:
        base_w = info["original_width"] if restore_original else width
        base_h = info["original_height"] if restore_original else height
        resized_pixels = max(1, round(base_w * output_scale)) * max(1, round(base_h * output_scale))
    # Accumulated images and final torch.cat coexist at peak.
    outputs_bytes = count * resized_pixels * channels * 4 * 2
    working_bytes = canvas_pixels * (channels + 1) * 4
    scratch_pixels = max((r["x1"] - r["x0"]) * (r["y1"] - r["y0"])
                         for r in info["regions"])
    return outputs_bytes + working_bytes + scratch_pixels * channels * 4 * 2


def _resize(image: torch.Tensor, width: int, height: int, method: str) -> torch.Tensor:
    """Match ComfyUI's native ImageScaleBy where possible, without extra packages."""
    if width < 1 or height < 1:
        raise ValueError(f"Smart Tile: invalid resize target {width}x{height}.")
    if image.shape[1:3] == (height, width):
        return image
    import comfy.utils
    nchw = image.movedim(-1, 1)
    result = comfy.utils.common_upscale(nchw, width, height, method, "disabled")
    return result.movedim(1, -1).clamp(0, 1)


def _validate_image(image: torch.Tensor, label: str) -> None:
    if not isinstance(image, torch.Tensor) or image.ndim != 4:
        raise ValueError(f"Smart Tile: {label} must be an IMAGE tensor [B,H,W,C].")
    if image.shape[0] < 1 or image.shape[1] < 1 or image.shape[2] < 1:
        raise ValueError(f"Smart Tile: {label} has an empty batch or dimensions.")
    if image.shape[3] not in (3, 4):
        raise ValueError(f"Smart Tile: {label} must have RGB or RGBA channels.")


def _one(value: Any, name: str):
    if not isinstance(value, list) or not value:
        raise ValueError(f"Smart Tile: invalid list input '{name}'.")
    return value[0]


def _partitions(length: int, count: int) -> list[tuple[int, int]]:
    """Unequal but gapless partitions; no pixels discarded."""
    return [(i * length // count, (i + 1) * length // count) for i in range(count)]


def _make_layout(width: int, height: int, rows: int, cols: int,
                 overlap: float, extra_x: int, extra_y: int,
                 layout_mode: str) -> tuple[list[dict], int, int, int, int]:
    """Return placements, output size and overlap in pixels."""
    legacy = layout_mode == "Essentials compatible"
    if legacy:
        tw, th = width // cols, height // rows
        canvas_w, canvas_h = tw * cols, th * rows
        parts_x = [(i * tw, (i + 1) * tw) for i in range(cols)]
        parts_y = [(i * th, (i + 1) * th) for i in range(rows)]
    else:
        canvas_w, canvas_h = width, height
        parts_x = _partitions(width, cols)
        parts_y = _partitions(height, rows)

    min_w = min(b-a for a, b in parts_x)
    min_h = min(b-a for a, b in parts_y)
    if min_w <= 0 or min_h <= 0:
        raise ValueError("Smart Tile: grid is larger than the image. Reduce rows or cols.")
    ox = min(min_w // 2, int(min_w * overlap) + extra_x) if cols > 1 else 0
    oy = min(min_h // 2, int(min_h * overlap) + extra_y) if rows > 1 else 0
    placements = []
    for row, (core_y0, core_y1) in enumerate(parts_y):
        for col, (core_x0, core_x1) in enumerate(parts_x):
            if legacy:
                # Reproduce Image Tile from ComfyUI Essentials for divisible canvases.
                tw, th = width // cols, height // rows
                x0 = core_x0 - (ox if col > 0 else 0)
                y0 = core_y0 - (oy if row > 0 else 0)
                x1 = min(canvas_w, x0 + tw + ox)
                y1 = min(canvas_h, y0 + th + oy)
                if x1 - x0 < tw + ox:
                    x0 = x1 - tw - ox
                if y1 - y0 < th + oy:
                    y0 = y1 - th - oy
                # When a grid has one column/row, corresponding overlap == 0.
            else:
                x0 = max(0, core_x0 - ox)
                y0 = max(0, core_y0 - oy)
                x1 = min(canvas_w, core_x1 + ox)
                y1 = min(canvas_h, core_y1 + oy)
            placements.append({
                "row": row, "col": col,
                "x0": x0, "y0": y0, "x1": x1, "y1": y1,
                "core_x0": core_x0, "core_y0": core_y0,
                "core_x1": core_x1, "core_y1": core_y1,
            })
    return placements, canvas_w, canvas_h, ox, oy


def _ramp(length: int, kind: str, strength: float, dtype, device):
    if length <= 0:
        return torch.empty((0,), dtype=dtype, device=device)
    t = (torch.arange(length, dtype=dtype, device=device) + .5) / length
    t = ((t - .5) / max(strength, 0.0001) + .5).clamp(0, 1)
    if kind == "cosine":
        return .5 - .5 * torch.cos(t * math.pi)
    return t


def _weight(tile: dict, kind: str, strength: float, dtype, device) -> torch.Tensor:
    width = tile["x1"] - tile["x0"]
    height = tile["y1"] - tile["y0"]
    wx = torch.ones(width, dtype=dtype, device=device)
    wy = torch.ones(height, dtype=dtype, device=device)
    l = tile["core_x0"] - tile["x0"]
    r = tile["x1"] - tile["core_x1"]
    t = tile["core_y0"] - tile["y0"]
    b = tile["y1"] - tile["core_y1"]
    if l:
        wx[:l] = _ramp(l, kind, strength, dtype, device)
    if r:
        wx[-r:] = _ramp(r, kind, strength, dtype, device).flip(0)
    if t:
        wy[:t] = _ramp(t, kind, strength, dtype, device)
    if b:
        wy[-b:] = _ramp(b, kind, strength, dtype, device).flip(0)
    return wy[:, None, None] * wx[None, :, None]


def _legacy_mask(tile: dict, overlap_x: int, overlap_y: int, dtype, device):
    h = tile["y1"] - tile["y0"]
    w = tile["x1"] - tile["x0"]
    m = torch.ones((h,w,1), dtype=dtype, device=device)
    if tile["row"] > 0 and overlap_y:
        k = min(overlap_y, h)
        m[:k] *= torch.linspace(0, 1, k, device=device, dtype=dtype)[:,None,None]
    if tile["col"] > 0 and overlap_x:
        k = min(overlap_x, w)
        m[:,:k] *= torch.linspace(0, 1, k, device=device, dtype=dtype)[None,:,None]
    return m


class VicSmartTilePrepare:
    """Resize, partition, and emit ordered one-frame IMAGE list + metadata."""

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {
            "image": ("IMAGE", {"tooltip": "Source IMAGE, normally the second sampler's VAE Decode output."}),
            "upscale_by": ("FLOAT", {"default": 2.0, "min": 0.05, "max": 8.0, "step": .05,
                                   "tooltip": "First resize of the entire image, before tiling (same as native ImageScaleBy)."}),
            "upscale_method": (_METHODS, {"default": "lanczos"}),
            "rows": ("INT", {"default": 4, "min": 1, "max": 32, "step": 1}),
            "cols": ("INT", {"default": 4, "min": 1, "max": 32, "step": 1}),
            "overlap": ("FLOAT", {"default": .10, "min": 0.0, "max": .50, "step": .01,
                                 "tooltip": "Fraction of the base tile dimensions, plus overlap_x/y pixels (maximum 50% of tile)."}),
            "tile_scale": ("FLOAT", {"default": .25, "min": .05, "max": 4.0, "step": .05,
                                    "tooltip": "Second resize, of each tile individually, immediately before SeedVR2."}),
            "tile_resize_method": (_METHODS, {"default": "lanczos"}),
            "preview_mode": (["Grid", "Grid + Overlap", "Original", "SeedVR2 Input"], {
                "default": "Grid",
                "tooltip": "Clean, clickable image gallery in Preview Image. Grid shows core crops; "
                           "Grid + Overlap shows full overlap tiles; Original shows prepared full image; "
                           "SeedVR2 Input shows the reduced tiles fed to SeedVR2. No grid lines are painted."
            }),
            "layout_mode": (["Preserve full image", "Essentials compatible"], {
                "default": "Preserve full image", "advanced": True,
                "tooltip": "Preserve all border pixels, or match Essentials Image Tile placement (truncates trailing pixels when not divisible)."}),
            "overlap_x": ("INT", {"default": 0, "min": 0, "max": 2048, "step": 1, "advanced": True,
                                 "tooltip": "Extra horizontal overlap pixels, before tile_scale; added to fractional overlap."}),
            "overlap_y": ("INT", {"default": 0, "min": 0, "max": 2048, "step": 1, "advanced": True,
                                 "tooltip": "Extra vertical overlap pixels, before tile_scale; added to fractional overlap."}),
        }}

    RETURN_TYPES = ("IMAGE", "VIC_TILE_INFO", "IMAGE")
    RETURN_NAMES = ("tiles", "tile_info", "preview")
    # The preview is also a *real* IMAGE list: each tile keeps its own native
    # dimensions. The stock Preview Image node shows these as a clickable gallery.
    OUTPUT_IS_LIST = (True, False, True)
    FUNCTION = "execute"
    CATEGORY = "VicNodes/Smart Tile Upscaler"
    DESCRIPTION = "Prepare individual tiles for SeedVR2; the preview output is a clickable IMAGE gallery (no drawn guides)."

    def execute(self, image, upscale_by=2.0, upscale_method="lanczos", rows=4, cols=4,
                overlap=.10, tile_scale=.25, tile_resize_method="lanczos", preview_mode="Grid",
                layout_mode="Preserve full image", overlap_x=0, overlap_y=0):
        _validate_image(image, "input image")
        rows, cols = int(rows), int(cols)
        num = rows * cols * image.shape[0]
        if num > _MAX_TILES:
            raise ValueError(f"Smart Tile: {num} tiles exceeds safety limit of {_MAX_TILES}. Reduce rows/cols or batch size.")
        original_h, original_w = image.shape[1:3]
        new_w = max(1, round(original_w * float(upscale_by)))
        new_h = max(1, round(original_h * float(upscale_by)))
        if new_w * new_h > _MAX_PREPARED_PIXELS:
            raise ValueError("Smart Tile: resized canvas is too large (more than 256 megapixels).")
        placements, w, h, ox, oy = _make_layout(
            new_w, new_h, rows, cols, float(overlap), int(overlap_x), int(overlap_y), layout_mode)
        _check_memory_budget(_estimate_prepare_bytes(image, new_w, new_h, placements, float(tile_scale)),
                             image.device, "Prepare")
        prepared = _resize(image, new_w, new_h, upscale_method)
        # No resize to the cropped area: keep the exact original prepared image but
        # emit the cropped preview in the compatibility case.
        effective_canvas = prepared[:, :h, :w, :]
        # A native ComfyUI IMAGE list is needed here (not a padded IMAGE batch):
        # overlap tiles may have different widths and heights at the canvas edges.
        # Never draw guide lines directly onto these previews.
        if preview_mode not in ("Grid", "Grid + Overlap", "Original", "SeedVR2 Input"):
            raise ValueError(f"Smart Tile Prepare: unsupported preview_mode '{preview_mode}'.")
        previews = []
        if preview_mode == "Original":
            previews = [effective_canvas[i:i+1] for i in range(image.shape[0])]
        tiles = []
        regions = []
        for source_index in range(image.shape[0]):
            for placement in placements:
                box = dict(placement)
                box["source_index"] = source_index
                box["tile_index"] = len(regions)
                x0, x1, y0, y1 = box["x0"], box["x1"], box["y0"], box["y1"]
                cut = prepared[source_index:source_index+1, y0:y1, x0:x1, :]
                tw = max(1, round((x1-x0) * float(tile_scale)))
                th = max(1, round((y1-y0) * float(tile_scale)))
                if tw < 16 or th < 16:
                    raise ValueError(f"Smart Tile: tile ({tw}x{th}) too small for SeedVR2. Increase tile_scale or reduce grid.")
                box["seed_width"], box["seed_height"] = tw, th
                scaled_tile = _resize(cut, tw, th, tile_resize_method).contiguous()
                tiles.append(scaled_tile)
                if preview_mode == "Grid":
                    # Clean core-only crop, with the overlap margins hidden.
                    cx0, cy0 = box["core_x0"], box["core_y0"]
                    cx1, cy1 = box["core_x1"], box["core_y1"]
                    previews.append(prepared[source_index:source_index+1, cy0:cy1, cx0:cx1, :])
                elif preview_mode == "Grid + Overlap":
                    # The complete overlapping tile before tile_scale.
                    previews.append(cut)
                elif preview_mode == "SeedVR2 Input":
                    # Exactly the image delivered to SeedVR2.
                    previews.append(scaled_tile)
                regions.append(box)
        info = {
            "format": _FORMAT, "version": _VERSION,
            "original_width": original_w, "original_height": original_h,
            "prepared_width": new_w, "prepared_height": new_h,
            "canvas_width": w, "canvas_height": h,
            "image_count": image.shape[0], "channels": image.shape[3],
            "rows": rows, "cols": cols, "overlap_x": ox, "overlap_y": oy,
            "layout_mode": layout_mode, "regions": regions,
            # Additive field; older Reassemble implementations ignore it.
            "tile_scale": float(tile_scale),
        }
        _LOG.info("Smart Tile Prepare: %d images, %dx%d -> %dx%d, %d tiles (%dx%d), overlap %d/%d",
                  image.shape[0], original_w, original_h, w, h, len(tiles), rows, cols, ox, oy)
        return (tiles, info, previews)


class VicSmartTileReassemble:
    """Receive an IMAGE list that survived individual SeedVR2 executions."""

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {
            "tiles": ("IMAGE", {"tooltip": "Connect the SeedVR2 IMAGE output directly. It must remain a list in row-major tile order."}),
            "tile_info": ("VIC_TILE_INFO", {"tooltip": "Connect Smart Tile | Prepare tile_info directly. Do not alter or split this metadata."}),
            "blend_mode": (["feather", "cosine", "legacy", "hard"], {
                "default": "feather", "tooltip": "feather/cosine use normalized weights; legacy mirrors the Essentials sequential fade; hard cuts to tile cores."}),
            "blend_strength": ("FLOAT", {"default": 1.0, "min": 0.0, "max": 1.0, "step": .05,
                                       "tooltip": "Feather width, 0 = hard core cuts, 1 = full available overlap."}),
            "resize_method": (_METHODS, {"default": "lanczos",
                                         "tooltip": "Each processed tile is resized back to its exact stored pre-SeedVR2 dimensions."}),
            "output_scale": ("FLOAT", {"default": 1.0, "min": .05, "max": 4.0, "step": .05,
                                       "tooltip": "Applied after assembly (and after restore_original_size, if enabled)."}),
            "color_match": (["off", "overlap mean"], {"default": "off", "advanced": True,
                                                         "tooltip": "Optional limited mean RGB correction between tiles; can introduce shifts, use sparingly."}),
            "color_match_strength": ("FLOAT", {"default": .35, "min": 0.0, "max": 1.0, "step": .05,
                                             "advanced": True}),
            "restore_original_size": ("BOOLEAN", {"default": False, "advanced": True,
                "tooltip": "Resize reconstructed image back to the dimensions before initial upscale, before output_scale."}),
        }}

    RETURN_TYPES = ("IMAGE",)
    RETURN_NAMES = ("image",)
    INPUT_IS_LIST = True
    FUNCTION = "execute"
    CATEGORY = "VicNodes/Smart Tile Upscaler"
    DESCRIPTION = "Reassemble SeedVR2 tiles using exact Smart Tile metadata and configurable seam blending."

    def execute(self, tiles, tile_info, blend_mode, blend_strength, resize_method,
                output_scale, color_match, color_match_strength, restore_original_size):
        info = _one(tile_info, "tile_info")
        if not isinstance(info, dict) or info.get("format") != _FORMAT or info.get("version") != _VERSION:
            raise ValueError("Smart Tile Reassemble: tile_info must come from matching Smart Tile | Prepare.")
        _validate_tile_info(info, len(tiles))
        regions = info["regions"]
        mode = _one(blend_mode, "blend_mode")
        strength = float(_one(blend_strength, "blend_strength"))
        method = _one(resize_method, "resize_method")
        scale = float(_one(output_scale, "output_scale"))
        match = _one(color_match, "color_match")
        match_strength = float(_one(color_match_strength, "color_match_strength"))
        restore = bool(_one(restore_original_size, "restore_original_size"))
        if not math.isfinite(scale) or scale <= 0:
            raise ValueError("Smart Tile Reassemble: invalid output_scale.")
        if mode not in ("feather", "cosine", "legacy", "hard"):
            raise ValueError(f"Smart Tile Reassemble: unknown blend_mode '{mode}'.")
        if match not in ("off", "overlap mean"):
            raise ValueError(f"Smart Tile Reassemble: unknown color_match '{match}'.")

        outputs = []
        canvas_h = int(info["canvas_height"])
        canvas_w = int(info["canvas_width"])
        count = int(info["image_count"])
        # Metadata describes the source, not the processor's output. A processor
        # may add or remove alpha (including an explicitly connected alpha mask).
        # Validate every output before allocating and choose one channel format
        # for the entire batch, including images with different output formats.
        channel_counts = set()
        for index, tile in enumerate(tiles):
            _validate_image(tile, f"processed tile #{index}")
            if tile.shape[0] != 1:
                raise ValueError(f"Smart Tile Reassemble: tile #{index} contains {tile.shape[0]} frames. "
                                 "SeedVR2 must return a single image for each input tile.")
            channel_counts.add(tile.shape[-1])
        channels = max(channel_counts)
        if len(channel_counts) > 1:
            _LOG.warning("Smart Tile Reassemble: mixed RGB/RGBA outputs; RGB tiles will receive an "
                         "opaque alpha channel. Transparency discarded by an upstream processor "
                         "cannot be recovered.")
        elif info["channels"] == 4 and channels == 3:
            _LOG.warning("Smart Tile Reassemble: the processor returned RGB tiles from an RGBA "
                         "source; original transparency is no longer available.")
        elif info["channels"] != channels:
            _LOG.info("Smart Tile Reassemble: source channels %d, processed channels %d; "
                      "preserving the processed format.", info["channels"], channels)
        _check_memory_budget(_estimate_reassemble_bytes(info, scale, restore, channels),
                             tiles[0].device, "Reassemble")
        for source_index in range(count):
            selected = [(i, r) for i, r in enumerate(regions) if r["source_index"] == source_index]
            if not selected:
                raise ValueError(f"Smart Tile Reassemble: no tiles for source image {source_index}.")
            first_tile = tiles[selected[0][0]]
            device = first_tile.device
            # Accumulate in float32 for stable GPU/CPU weights even with half precision.
            accum = torch.zeros((canvas_h, canvas_w, channels), dtype=torch.float32, device=device)
            weight_total = torch.zeros((canvas_h, canvas_w, 1), dtype=torch.float32, device=device)
            if mode == "legacy":
                # Sequential fade exactly as Essentials-style Image Untile.
                composed = accum
            for index, region in selected:
                tile = tiles[index]
                if tile.device != device:
                    tile = tile.to(device)
                x0,y0,x1,y1 = (int(region[k]) for k in ("x0","y0","x1","y1"))
                wanted_w, wanted_h = x1-x0, y1-y0
                if min(wanted_w,wanted_h) < 1 or x0 < 0 or y0 < 0 or x1 > canvas_w or y1 > canvas_h:
                    raise ValueError("Smart Tile Reassemble: corrupt tile geometry.")
                tile = _resize(tile, wanted_w, wanted_h, method)[0].to(torch.float32).clamp(0,1)
                if channels == 4 and tile.shape[-1] == 3:
                    # Append opaque alpha after resizing; never replace existing alpha.
                    tile = torch.cat((tile, torch.ones_like(tile[..., :1])), dim=-1)

                if match == "overlap mean" and match_strength > 0:
                    prior = weight_total[y0:y1,x0:x1,0]
                    present = prior > 0.01
                    if present.any():
                        reference = (accum[y0:y1,x0:x1,:3] / prior.clamp_min(1e-6)[...,None])
                        delta = (reference[present].mean(dim=0) - tile[..., :3][present].mean(dim=0))
                        # Deliberately conservative; do not change alpha.
                        delta = delta.clamp(-.10, .10) * match_strength
                        tile[..., :3] = (tile[..., :3] + delta).clamp(0,1)

                if mode == "legacy":
                    m = _legacy_mask(region, int(info["overlap_x"]), int(info["overlap_y"]),
                                     torch.float32, device)
                    composed[y0:y1,x0:x1] = composed[y0:y1,x0:x1]*(1-m) + tile*m
                    weight_total[y0:y1,x0:x1] = 1
                elif mode == "hard" or strength <= 0:
                    cx0,cy0,cx1,cy1 = (int(region[k]) for k in
                                        ("core_x0","core_y0","core_x1","core_y1"))
                    sx0,sy0 = cx0-x0, cy0-y0
                    accum[cy0:cy1,cx0:cx1] = tile[sy0:sy0+(cy1-cy0),sx0:sx0+(cx1-cx0)]
                    weight_total[cy0:cy1,cx0:cx1] = 1
                else:
                    w = _weight(region, "cosine" if mode == "cosine" else "feather", strength,
                                torch.float32, device)
                    accum[y0:y1,x0:x1] += tile*w
                    weight_total[y0:y1,x0:x1] += w
            if (weight_total <= 0).any():
                raise ValueError("Smart Tile Reassemble: unfilled pixels; tile metadata is invalid.")
            if mode == "legacy":
                final = composed.clamp(0,1).unsqueeze(0)
            else:
                final = (accum / weight_total.clamp_min(1e-8)).clamp(0,1).unsqueeze(0)
            if restore:
                final = _resize(final, int(info["original_width"]), int(info["original_height"]), method)
            if abs(scale-1.0) > 1e-6:
                w = max(1, round(final.shape[2] * scale))
                h = max(1, round(final.shape[1] * scale))
                final = _resize(final, w, h, method)
            outputs.append(final)
        _LOG.info("Smart Tile Reassemble: %d tiles -> %d image(s), %dx%d",
                  len(tiles), len(outputs), outputs[0].shape[2], outputs[0].shape[1])
        return (torch.cat(outputs, dim=0),)


NODE_CLASS_MAPPINGS = {
    "VicSmartTilePrepare": VicSmartTilePrepare,
    "VicSmartTileReassemble": VicSmartTileReassemble,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "VicSmartTilePrepare": "Smart Tile | Prepare",
    "VicSmartTileReassemble": "Smart Tile | Reassemble",
}

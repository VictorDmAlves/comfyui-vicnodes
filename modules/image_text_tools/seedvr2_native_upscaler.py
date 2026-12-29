"""Compact still-image interface to ComfyUI's native SeedVR2 execution graph.

No model loading, diffusion implementation, patching, or network access. The
backend expands this node at execution time; the canvas remains a single node.
"""
import logging
from math import isfinite

from .seedvr2_policy import NATIVE_COLOR_OPTIONS, VAE_PROFILES, MAX_RESOLUTION

LOG = logging.getLogger("VicNodes.ImageTextTools.SeedVR2Native")
PREFIX = "SeedVR2 Native Upscaler"
MODES = ("Multiplier", "Target Short Edge", "Target Long Edge", "Smart Tile")
SCALE_METHODS = ("nearest-exact", "bilinear", "area", "bicubic", "lanczos", "ravu")
NATIVE_NODES = ("ResizeImageMaskNode", "SeedVR2Preprocess", "SeedVR2Conditioning",
                "KSampler", "SeedVR2PostProcessing")


def _error(message):
    raise ValueError(f"{PREFIX}: {message}")


def _number(value, name, lower, upper):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        _error(f"{name} must be numeric.")
    if not isfinite(value) or not lower <= value <= upper:
        _error(f"{name} must be between {lower} and {upper}.")
    return value


def _integer(value, name, lower, upper, step=1):
    value = _number(value, name, lower, upper)
    if int(value) != value or (int(value) - lower) % step:
        _error(f"{name} must be an integer in increments of {step}.")
    return int(value)


def _choice(value, name, allowed):
    if value not in allowed:
        _error(f"unsupported {name}: {value!r}.")
    return value


def _boolean(value, name):
    if not isinstance(value, bool):
        _error(f"{name} must be BOOLEAN.")
    return value


def _combo(values, default, tip):
    return (list(values), {"default": default, "tooltip": tip})


def _int(default, lower, upper, step, tip):
    return ("INT", {"default": default, "min": lower, "max": upper, "step": step, "tooltip": tip})


def _float(default, lower, upper, step, tip):
    return ("FLOAT", {"default": default, "min": lower, "max": upper,
                      "step": step, "round": False, "tooltip": tip})


def _bool(default, tip):
    return ("BOOLEAN", {"default": default, "tooltip": tip})


def _sampler_choices():
    # Resolve from the installed ComfyUI, not a private hardcoded sampler list.
    from comfy.samplers import KSampler
    return tuple(KSampler.SAMPLERS), tuple(KSampler.SCHEDULERS)


def _smart_tile_factor(tile_info, width, height, channels, limit):
    """Resolve one shared inverse tile_scale from the Prepare metadata.

    New producers include the exact tile_scale. Older v1 producers can be
    read using their recorded rounded input sizes and reconstruction geometry.
    No runtime import from the Smart Tile module is necessary.
    """
    if (not isinstance(tile_info, dict) or tile_info.get("format") != "VIC_TILE_INFO"
            or type(tile_info.get("version")) is not int or tile_info["version"] != 1):
        _error("Smart Tile mode requires tile_info from Smart Tile | Prepare.")

    def integer(obj, key, minimum=1):
        value = obj.get(key)
        if type(value) is not int or value < minimum:
            _error(f"invalid Smart Tile metadata: {key}.")
        return value

    canvas_w = integer(tile_info, "canvas_width")
    canvas_h = integer(tile_info, "canvas_height")
    prepared_w = integer(tile_info, "prepared_width")
    prepared_h = integer(tile_info, "prepared_height")
    rows = integer(tile_info, "rows")
    cols = integer(tile_info, "cols")
    image_count = integer(tile_info, "image_count")
    if (canvas_w > prepared_w or canvas_h > prepared_h
            or prepared_w * prepared_h > 256_000_000
            or rows > 32 or cols > 32
            or integer(tile_info, "channels") != channels):
        _error("Smart Tile metadata has incompatible canvas or channel geometry.")
    count = rows * cols * image_count
    regions = tile_info.get("regions")
    if not isinstance(regions, list) or not 1 <= count <= 256 or len(regions) != count:
        _error("Smart Tile metadata has an invalid tile count.")

    axes = []
    matches = False
    for index, region in enumerate(regions):
        if (not isinstance(region, dict)
                or integer(region, "tile_index", 0) != index
                or integer(region, "source_index", 0) != index // (rows * cols)):
            _error(f"invalid Smart Tile metadata: region #{index} order.")
        x0, y0 = integer(region, "x0", 0), integer(region, "y0", 0)
        x1, y1 = integer(region, "x1"), integer(region, "y1")
        w, h = x1 - x0, y1 - y0
        sw = integer(region, "seed_width", 16)
        sh = integer(region, "seed_height", 16)
        if w < 1 or h < 1 or x1 > canvas_w or y1 > canvas_h:
            _error(f"invalid Smart Tile metadata: region #{index} bounds.")
        axes.extend(((w, sw), (h, sh)))
        matches |= (sw, sh) == (width, height)
    if not matches:
        _error("IMAGE dimensions do not match tile_info. Connect Prepare.tiles, "
               "not preview, and keep tile dimensions and list order unchanged.")

    def consistent(value):
        return all(round(size * value) == seed_size for size, seed_size in axes)

    if "tile_scale" in tile_info:
        tile_scale = _number(tile_info["tile_scale"], "Smart Tile tile_scale", .125, 1.0)
        if not consistent(tile_scale):
            _error("Smart Tile tile_scale does not match the recorded tile dimensions.")
    else:
        # Legacy metadata: intersect each axis's rounding interval. Prefer a
        # compatible standard Prepare widget value; otherwise use the midpoint
        # of the common interval. Never infer separate multipliers per tile.
        lower = max(.125, max((seed_size - .5) / size for size, seed_size in axes))
        upper = min(1.0, min((seed_size + .5) / size for size, seed_size in axes))
        if lower > upper:
            _error("Smart Tile metadata has no common supported tile_scale. "
                   "Use tile_scale from 0.125 to 1.0 (native 1x–8x).")
        mid = (lower + upper) / 2
        standard = sorted([.125, *(i / 20 for i in range(3, 21))],
                          key=lambda value: abs(value - mid))
        candidates = (*standard, mid, lower, upper)
        tile_scale = next((value for value in candidates
                           if lower <= value <= upper and consistent(value)), None)
        if tile_scale is None:
            _error("cannot infer a common tile_scale from legacy Smart Tile metadata. "
                   "Update Smart Tile Upscaler or use a standard tile_scale.")
        LOG.debug("%s: inferred legacy tile_scale %.9g from all tile regions.", PREFIX, tile_scale)

    factor = 1.0 / tile_scale
    # Reject an insufficient cap before starting inference instead of silently
    # using different multipliers for larger interior tiles and smaller edges.
    largest = max(max(size, round(seed_size * factor)) for size, seed_size in axes)
    if largest > limit:
        _error(f"Smart Tile needs a tile edge of approximately {largest}px, "
               f"above max_resolution ({limit}px). Increase rows/cols or the limit; "
               "the shared multiplier will not be reduced independently per tile.")
    return factor


def _geometry(image, mode, factor, target, limit, tile_info=None):
    shape = getattr(image, "shape", ())
    if len(shape) != 4 or shape[-1] not in (3, 4) or shape[0] != 1:
        _error("expected one RGB/RGBA IMAGE [1,H,W,C] per execution. "
               "Use an IMAGE list for separate stills; temporal batches are not supported.")
    h, w = int(shape[1]), int(shape[2])
    if min(h, w) < 2:
        _error("the shorter input edge must be at least 2 pixels.")
    _choice(mode, "resolution_mode", MODES)
    limit = _integer(limit, "max_resolution", 0, MAX_RESOLUTION) or MAX_RESOLUTION
    if mode == "Smart Tile":
        return _smart_tile_factor(tile_info, w, h, int(shape[-1]), limit)
    long, short = max(w, h), min(w, h)
    if long > limit:
        _error(f"max_resolution ({limit}) is below the input long edge ({long}); "
               "increase it to avoid downscaling.")
    if mode == "Multiplier":
        requested = _number(factor, "upscale_factor", 1, 8)
    else:
        target = _integer(target, "target_resolution", 2, MAX_RESOLUTION)
        requested = target / (short if mode == "Target Short Edge" else long)
        if requested < 1:
            _error("target_resolution is smaller than the selected input edge.")
    # The native Resize Image/Mask multiplier is limited to 8. Keep its
    # rounding/geometry behavior instead of independently resampling pixels.
    scale = min(float(requested), 8.0, limit / long)
    if scale < requested - 1e-9:
        LOG.info("%s: requested scale %.6g limited to %.6g (long-edge or 8x limit).",
                 PREFIX, requested, scale)
    return scale


def _tiles(profile, enc, es, eo, dec, ds, do):
    _choice(profile, "vae_profile", VAE_PROFILES)
    if profile != "Custom":
        enabled, size, overlap = VAE_PROFILES[profile]
        return (enabled, size, overlap, enabled, size, overlap)
    def phase(enabled, size, overlap, label):
        enabled = _boolean(enabled, f"{label}_tiled")
        if not enabled:
            return False, 512, 128
        size = _integer(size, f"{label}_tile_size", 64, 4096, 64)
        overlap = _integer(overlap, f"{label}_tile_overlap", 0, 4096, 32)
        if overlap >= size:
            _error(f"{label} overlap must be smaller than tile size.")
        return enabled, size, overlap
    return (*phase(enc, es, eo, "encode"), *phase(dec, ds, do, "decode"))


def _native_graph(required):
    # Lazy: users of the other Image and Text Tools nodes do not need SeedVR2.
    try:
        from comfy_execution.graph_utils import GraphBuilder
        from nodes import NODE_CLASS_MAPPINGS
    except ImportError as exc:
        raise RuntimeError(f"{PREFIX}: update ComfyUI to a version with native SeedVR2.") from exc
    missing = [name for name in required if name not in NODE_CLASS_MAPPINGS]
    if missing:
        raise RuntimeError(f"{PREFIX}: missing native ComfyUI nodes: {', '.join(missing)}. "
                           "Update ComfyUI; the NumZ custom node is not required.")
    return GraphBuilder()


class SeedVR2NativeUpscaler:
    CATEGORY = "VicNodes/Image and Text Tools"
    DESCRIPTION = ("Run the native ComfyUI SeedVR2 still-image Workflow in one compact node. "
                   "Connect a SeedVR2 MODEL and its VAE; use manual settings, link "
                   "SeedVR2 Adaptive Settings, or process Smart Tile image lists with shared geometry. "
                   "No external upscaler plugin required.")
    FUNCTION = "upscale"
    RETURN_TYPES = ("IMAGE",)
    RETURN_NAMES = ("IMAGE",)
    OUTPUT_TOOLTIPS = ("Native upscaled image after geometry and color correction; alpha preserved when present.",)

    @classmethod
    def INPUT_TYPES(cls):
        samplers, schedulers = _sampler_choices()
        return {"required": {
            "model": ("MODEL", {"rawLink": True, "tooltip": "Connect a native SeedVR2 3B or 7B diffusion model; loaded by ComfyUI."}),
            "vae": ("VAE", {"rawLink": True, "tooltip": "Connect the matching native SeedVR2 VAE."}),
            "image": ("IMAGE", {"tooltip": "One still image (RGB or RGBA) per execution. IMAGE lists are processed separately."}),
            "seed": _int(42, 0, 0xffffffffffffffff, 1, "Native KSampler seed. Fix it for comparisons."),
            "resolution_mode": _combo(MODES, "Multiplier", "Scale by a multiplier, target the shorter/longer edge, or use Smart Tile geometry (requires tile_info)."),
            "upscale_factor": _float(1.5, 1, 8, .01, "Multiplier mode only. Connect Adaptive Settings upscale_factor for automatic recommendations."),
            "target_resolution": _int(2048, 2, MAX_RESOLUTION, 1, "Target selected edge in pixels, used by either Target mode."),
            "max_resolution": _int(4096, 0, MAX_RESOLUTION, 1, "Maximum long edge; 0 uses the technical 16384-pixel ceiling. In Smart Tile mode this is a per-tile safety limit; the shared scale is never independently clamped."),
            "scale_method": _combo(SCALE_METHODS, "lanczos", "Native Resize Image/Mask interpolation before VAE encoding."),
            # Explicit COMBO socket (modern schema) matches Adaptive Settings.
            # The legacy list-as-type form rejects links from COMBO outputs.
            # Keep the dropdown options and the runtime allowlist unchanged.
            "color_correction": ("COMBO", {
                "options": list(NATIVE_COLOR_OPTIONS), "default": "lab",
                "tooltip": "Native post-processing color correction. Connect Adaptive Settings color_correction.",
            }),
            "vae_profile": _combo(VAE_PROFILES, "Balanced", "Independent encode/decode tiling. Custom uses the six tile controls or linked Adaptive Settings values."),
            "show_advanced": _bool(False, "Show advanced sampling widgets. Visibility only: stored values continue to apply."),
        }, "optional": {
            "alpha_mask": ("MASK", {"tooltip": "Optional ComfyUI transparency mask (0 opaque, 1 transparent). Replaces existing alpha when connected."}),
            "steps": _int(1, 1, 10000, 1, "Native SeedVR2 is designed for one-step sampling. Change only for experiments."),
            "cfg": _float(1.0, 0, 100, .1, "Native KSampler CFG; 1.0 is the recommended baseline."),
            "sampler_name": _combo(samplers, "euler", "Native KSampler sampler; Euler is the reference Workflow choice."),
            "scheduler": _combo(schedulers, "simple", "Native KSampler scheduler; Simple is the reference Workflow choice."),
            "denoise": _float(1.0, 0, 1, .01, "Native KSampler denoise; not the custom SeedVR2 noise-scale controls."),
            "encode_tiled": _bool(True, "VAE Profile Custom only. Enable native tiled VAE encoding."),
            "encode_tile_size": _int(512, 64, 4096, 64, "VAE Profile Custom only. Encoder tile size in pixels."),
            "encode_tile_overlap": _int(128, 0, 4096, 32, "VAE Profile Custom only. Encoder overlap in pixels."),
            "decode_tiled": _bool(True, "VAE Profile Custom only. Enable native tiled VAE decoding."),
            "decode_tile_size": _int(512, 64, 4096, 64, "VAE Profile Custom only. Decoder tile size in pixels."),
            "decode_tile_overlap": _int(128, 0, 4096, 32, "VAE Profile Custom only. Decoder overlap in pixels. Native decoder may limit overlap."),
            "tile_info": ("VIC_TILE_INFO", {"tooltip": "Smart Tile mode only. Connect Smart Tile | Prepare tile_info; use its tiles IMAGE list as image. The native multiplier is 1 / tile_scale."}),
        }}

    def upscale(self, model, vae, image, seed=42, resolution_mode="Multiplier",
                upscale_factor=1.5, target_resolution=2048, max_resolution=4096,
                scale_method="lanczos", color_correction="lab", vae_profile="Balanced",
                show_advanced=False, alpha_mask=None, steps=1, cfg=1.0,
                sampler_name="euler", scheduler="simple", denoise=1.0,
                encode_tiled=True, encode_tile_size=512, encode_tile_overlap=128,
                decode_tiled=True, decode_tile_size=512, decode_tile_overlap=128, tile_info=None):
        scale = _geometry(image, resolution_mode, upscale_factor, target_resolution, max_resolution, tile_info)
        _choice(scale_method, "scale_method", SCALE_METHODS)
        _choice(color_correction, "color_correction", NATIVE_COLOR_OPTIONS)
        # Validate exact integer seed without conversion to float (64-bit precision).
        if isinstance(seed, bool) or not isinstance(seed, int) or not 0 <= seed <= 0xffffffffffffffff:
            _error("seed must be an unsigned 64-bit integer.")
        steps = _integer(steps, "steps", 1, 10000)
        cfg = _number(cfg, "cfg", 0, 100)
        denoise = _number(denoise, "denoise", 0, 1)
        samplers, schedulers = _sampler_choices()
        _choice(sampler_name, "sampler_name", samplers)
        _choice(scheduler, "scheduler", schedulers)
        enc, es, eo, dec, ds, do = _tiles(vae_profile, encode_tiled, encode_tile_size,
                                         encode_tile_overlap, decode_tiled, decode_tile_size,
                                         decode_tile_overlap)
        if alpha_mask is not None:
            shape = getattr(alpha_mask, "shape", ())
            if len(shape) != 3 or shape[0] != 1 or min(shape[1:]) < 1:
                _error("alpha_mask must contain one MASK [1,H,W].")
        encoder = "VAEEncodeTiled" if enc else "VAEEncode"
        decoder = "VAEDecodeTiled" if dec else "VAEDecode"
        required = (*NATIVE_NODES, encoder, decoder)
        if alpha_mask is not None:
            required += ("JoinImageWithAlpha",)
        graph = _native_graph(required)
        # Keep already resolved IMAGE/MASK values to avoid re-expanding an
        # upstream IMAGE list for every mapped execution. MODEL/VAE raw links
        # allow their ordinary native loader caching and dependency tracking.
        source = image
        if alpha_mask is not None:
            source = graph.node("JoinImageWithAlpha", id="alpha", image=source,
                                alpha=alpha_mask).out(0)
        resized = graph.node("ResizeImageMaskNode", id="resize", **{
            "input": source, "resize_type": "scale by multiplier",
            "resize_type.multiplier": scale, "scale_method": scale_method,
        }).out(0)
        padded = graph.node("SeedVR2Preprocess", id="preprocess",
                            resized_images=resized).out(0)
        encode_args = {"pixels": padded, "vae": vae}
        if enc:
            encode_args.update(tile_size=es, overlap=eo, temporal_size=64, temporal_overlap=8)
        latent = graph.node(encoder, id="encode", **encode_args).out(0)
        conditioning = graph.node("SeedVR2Conditioning", id="conditioning",
                                  model=model, vae_conditioning=latent)
        sampled = graph.node("KSampler", id="sample", model=model, seed=seed,
                             steps=steps, cfg=cfg, sampler_name=sampler_name,
                             scheduler=scheduler, positive=conditioning.out(0),
                             negative=conditioning.out(1), latent_image=latent,
                             denoise=denoise).out(0)
        decode_args = {"samples": sampled, "vae": vae}
        if dec:
            decode_args.update(tile_size=ds, overlap=do, temporal_size=64, temporal_overlap=8)
        decoded = graph.node(decoder, id="decode", **decode_args).out(0)
        result = graph.node("SeedVR2PostProcessing", id="postprocess", images=decoded,
                            original_resized_images=resized,
                            color_correction_method=color_correction).out(0)
        return {"result": (result,), "expand": graph.finalize()}

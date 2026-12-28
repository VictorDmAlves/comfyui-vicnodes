"""Experimental, deterministic recommendations. No SeedVR2 or ComfyUI imports."""
from dataclasses import dataclass
from math import ceil, floor, isfinite

SCENES = ("Auto", "Extreme Close-up", "Close-up", "Medium Shot", "Full Body",
          "Long Shot", "Extreme Long Shot", "Landscape", "Architecture", "General / Other")
SCENE_RANGES = {
    "Extreme Close-up": (1.50, 2.00),
    "Close-up": (1.50, 1.75),
    "Medium Shot": (1.40, 1.60),
    "Full Body": (1.25, 1.50),
    "Long Shot": (1.15, 1.35),
    "Extreme Long Shot": (1.10, 1.25),
    "Landscape": (1.50, 2.00),
    "Architecture": (1.50, 2.00),
    "General / Other": (1.15, 1.40),
}
PRESETS = {"Fidelity": 0.15, "Balanced": 0.55, "Detail Enhancement": 0.95,
           "Soft Restoration": 0.25, "Custom": 0.0}
RESOLUTION_MODES = ("Adaptive Scale", "Target Short Edge", "Target Long Edge")
COLOR_OPTIONS = ("lab", "wavelet", "wavelet_adaptive", "hsv", "adain", "none")
NATIVE_COLOR_OPTIONS = ("lab", "wavelet", "adain", "none")
VAE_PROFILES = {
    "Low VRAM": (True, 256, 64),
    "Balanced": (True, 512, 128),
    "High Quality": (True, 1024, 256),
    "No Tiling": (False, 512, 128),
    "Custom": (True, 512, 128),
}
MAX_RESOLUTION = 16384


@dataclass(frozen=True)
class Decision:
    scene: str
    confidence: str
    risk: str
    preferred: float
    protection_cap: float
    reason: str


@dataclass(frozen=True)
class Plan:
    resolution: int
    max_resolution: int
    width: int
    height: int
    scale: float
    requested: float
    input_noise: float
    latent_noise: float
    color: str
    native_color: str
    tiles: tuple
    warnings: tuple
    decisions: tuple


def _number(value, label, lower, upper):
    if isinstance(value, bool) or not isinstance(value, (int,float)) or not isfinite(value) or not lower <= value <= upper:
        raise ValueError(f"SeedVR2 Adaptive Settings: {label} must be between {lower} and {upper}.")
    return float(value)


def _int(value, label, lower, upper, step=1):
    val = _number(value,label,lower,upper)
    if val != int(val) or (int(val)-lower) % step:
        raise ValueError(f"SeedVR2 Adaptive Settings: {label} must use integer increments of {step} starting at {lower}.")
    return int(val)


def _choice(value, allowed, label):
    if value not in allowed:
        raise ValueError(f"SeedVR2 Adaptive Settings: invalid {label}: {value!r}.")
    return value


def _bool(value, label):
    if not isinstance(value, bool):
        raise ValueError(f"SeedVR2 Adaptive Settings: {label} must be BOOLEAN.")
    return value


def choose_scene(frame, manual):
    if manual != "Auto":
        return manual, "Manual"
    if not frame.faces:
        return "General / Other", "Low"
    big = max(frame.faces, key=lambda face: face.w*face.h)
    ratio = big.h / frame.height
    scene = next(name for limit,name in ((0.55,"Extreme Close-up"),(0.28,"Close-up"),
        (0.13,"Medium Shot"),(0.065,"Full Body"),(0.025,"Long Shot"),(0,"Extreme Long Shot"))
        if ratio >= limit)
    # Face size alone cannot reliably classify body framing or distance.
    return scene, "Medium" if frame.face_scan_complete and big.pixels >= 80 else "Low"


def _interp(value, points):
    if value <= points[0][0]:
        return points[0][1]
    for (x0,y0),(x1,y1) in zip(points,points[1:]):
        if value <= x1:
            return y0+(y1-y0)*(value-x0)/(x1-x0)
    return points[-1][1]


def decide(frame, scene_type, preset):
    scene,confidence = choose_scene(frame,scene_type)
    lo,hi = SCENE_RANGES[scene]
    m = frame.metrics
    # Texture and edge quality influence scale even in manually selected scenes.
    # Unknown measurements lead to a conservative rather than a confident result.
    sharp = m.sharpness if m.sharpness is not None else 0.35
    noise = m.noise if m.noise is not None else 0.025
    detail = m.detail if m.detail is not None else 0.30
    degradation = min(0.85, (1-sharp)*0.25 + min(noise/0.05,1)*0.30
                      + (0.15 if m.contrast < 0.025 else 0))
    position = PRESETS[preset]
    base = lo + (hi-lo)*max(0.0, min(1, position + 0.12*detail - degradation))
    preferred = max(1.0, 1 + (base-1)*(1-0.45*degradation))
    if min(frame.width,frame.height) < 128:
        preferred = min(preferred, 1.25)
    if frame.faces:
        smallest = min(frame.faces, key=lambda f:f.pixels)
        fraction = min(f.h/frame.height for f in frame.faces)
        abs_cap = _interp(smallest.pixels, ((24,1.10),(48,1.20),(80,1.35),
                                           (128,1.50),(192,1.75),(256,2.0),(512,3.0),(1024,4.0)))
        rel_cap = _interp(fraction, ((0.01,1.10),(0.025,1.20),(0.065,1.35),
                                     (0.13,1.55),(0.28,1.80),(0.55,2.0),(1.0,4.0)))
        cap = max(1.0, 1+(min(abs_cap,rel_cap)-1)*(1-0.45*degradation))
        # The smallest relevant detected face sets the limit, even if a
        # foreground portrait dominates the framing classification.
        risk = "High" if smallest.pixels < 80 or fraction < 0.035 else (
            "Medium" if smallest.pixels < 192 or fraction < 0.13 or degradation > 0.38 else "Low")
        if not frame.face_scan_complete and risk == "Low":
            risk = "Medium"
        reason = f"Smallest detected face is approximately {smallest.pixels:.0f} px; estimated facial information informs the protection cap."
        return Decision(scene,confidence,risk,preferred,cap,reason)
    # Missing or zero face detections are not proof of absence. Manual landscape
    # or architecture selection can deliberately permit the scene profile.
    if scene_type == "Auto":
        cap = 1.35
        reason = "No reliable face framing; conservative Auto profile used."
    elif scene in ("Landscape","Architecture","General / Other"):
        cap = 4.0 if scene != "General / Other" else 1.40
        reason = "Manual scene used; facial risk remains unknown without detections."
    else:
        cap = hi
        reason = "Manual framing profile used; facial pixel size is unknown."
    return Decision(scene,confidence,"Unknown",preferred,cap,reason)


def _even_floor(value):
    return 2*floor((value+1e-9)/2)


def _even_ceil(value):
    return 2*ceil(value/2)


def _estimated_size(w,h,s):
    # Native Resize Image/Mask rounds to a pixel, then SeedVR2 postprocessing
    # rounds down to even. The custom backend may round differently by ~1-2 px.
    scale = s/min(w,h)
    return (_even_floor(round(w*scale)),_even_floor(round(h*scale)))


def plan(frames, *, preset, scene_type, resolution_mode, target_resolution,
         min_upscale_factor, max_upscale_factor, max_resolution_limit,
         protect_small_faces, vae_profile, custom_upscale_factor,
         custom_input_noise_scale, custom_latent_noise_scale, custom_color_correction,
         encode_tiled, encode_tile_size, encode_tile_overlap,
         decode_tiled, decode_tile_size, decode_tile_overlap, batch_size):
    if not frames:
        raise ValueError("SeedVR2 Adaptive Settings: empty batch.")
    preset = _choice(preset,PRESETS,"preset")
    scene_type = _choice(scene_type,SCENES,"scene_type")
    mode = _choice(resolution_mode,RESOLUTION_MODES,"resolution_mode")
    vae_profile = _choice(vae_profile,VAE_PROFILES,"vae_profile")
    protect = _bool(protect_small_faces,"protect_small_faces")
    low = _number(min_upscale_factor,"min_upscale_factor",1,4)
    high = _number(max_upscale_factor,"max_upscale_factor",1,4)
    target = _int(target_resolution,"target_resolution",16,MAX_RESOLUTION)
    requested_limit = _int(max_resolution_limit,"max_resolution_limit",0,MAX_RESOLUTION)
    batch_size = _int(batch_size,"batch_size",1,16384,4)
    if low > high:
        raise ValueError("SeedVR2 Adaptive Settings: min_upscale_factor exceeds max_upscale_factor.")
    w,h = frames[0].width,frames[0].height
    if any((f.width,f.height)!=(w,h) for f in frames):
        raise ValueError("SeedVR2 Adaptive Settings: one shared configuration requires equal-sized frames. Process mixed sizes as a ComfyUI IMAGE list.")
    short,long = min(w,h),max(w,h)
    warnings = []
    # Keep an explicit downstream safety ceiling even when widget value is 0.
    ceiling = _even_floor(requested_limit or MAX_RESOLUTION)
    if requested_limit and requested_limit != ceiling:
        warnings.append(f"Long-edge limit aligned down to even pixels ({ceiling}).")
    if ceiling < long:
        raise ValueError(f"SeedVR2 Adaptive Settings: max_resolution_limit ({ceiling}) is smaller than the original long edge ({long}); downscaling is not allowed.")

    decisions = tuple(decide(f,scene_type,preset) for f in frames)
    is_custom = preset == "Custom"
    if mode == "Adaptive Scale":
        if is_custom:
            desired = _number(custom_upscale_factor,"custom_upscale_factor",1,4)
        else:
            desired = max(low, min(d.preferred for d in decisions))
    else:
        desired = target / (short if mode == "Target Short Edge" else long)
        if desired < 1:
            if is_custom:
                raise ValueError("SeedVR2 Adaptive Settings: Custom target is below the original dimensions.")
            warnings.append("Requested target is below the input size; no downscaling performed.")
            desired = 1.0
    requested = desired
    if is_custom and (desired > high+1e-9 or desired < low-1e-9 or desired*long > ceiling+1e-9):
        raise ValueError("SeedVR2 Adaptive Settings: manual resolution conflicts with min/max factor or long-edge limit; adjust those controls.")
    allowed = min(high,ceiling/long)
    if allowed+1e-9 < desired:
        warnings.append("Requested scale limited by max_upscale_factor or max_resolution_limit.")
    desired = min(desired,allowed)
    if protect:
        protection = min(d.protection_cap for d in decisions)
        if protection+1e-9 < desired:
            if is_custom:
                warnings.append("Custom settings preserved despite estimated face/framing risk; facial protection is advisory in Custom.")
            else:
                warnings.append("Face/framing protection reduced the requested upscale; smallest faces or uncertain framing take priority.")
                desired = protection
    if desired+1e-9 < low:
        warnings.append("Preferred minimum upscale cannot be met without exceeding the target, protection, or hard limit.")
    # Quantize only once; do not choose odd or out-of-range resolutions. It
    # must be possible to keep BOTH axes at least as large as the source.
    minimum_short = max(16, _even_ceil(short))
    while min(_estimated_size(w,h,minimum_short)[0]-w,
              _estimated_size(w,h,minimum_short)[1]-h) < 0:
        minimum_short += 2
    maximum_short = min(MAX_RESOLUTION,_even_floor(short*allowed))
    if minimum_short > maximum_short:
        raise ValueError("SeedVR2 Adaptive Settings: no legal even resolution can preserve both original dimensions within the current limits. Increase max_upscale_factor or max_resolution_limit.")
    resolution = min(maximum_short, max(minimum_short,_even_floor(short*desired)))
    scale = resolution/short
    width,height = _estimated_size(w,h,resolution)
    if scale > desired+1e-9:
        warnings.append("Minimum legal even resolution slightly exceeds the requested scale to avoid reducing the input.")
    if scale+1e-9 < low and not any("Preferred minimum" in x for x in warnings):
        warnings.append("Even-pixel alignment puts the actual scale below the preferred minimum.")
    if min(w,h) < 16:
        warnings.append("SeedVR2 shortest-edge minimum is 16 pixels; estimate is especially uncertain.")
    if is_custom:
        ni = _number(custom_input_noise_scale,"custom_input_noise_scale",0,1)
        nl = _number(custom_latent_noise_scale,"custom_latent_noise_scale",0,1)
        color = _choice(custom_color_correction,COLOR_OPTIONS,"custom_color_correction")
    else:
        ni = nl = 0.0
        color = "wavelet" if preset == "Detail Enhancement" else "lab"
        # Do not add noise just because an image is noisy. Only test tiny input
        # noise on clean, highly edged images, never on high-risk faces.
        if preset == "Soft Restoration" and all(
            f.metrics.sharpness is not None and f.metrics.sharpness >= 0.65 and
            f.metrics.detail is not None and f.metrics.detail >= 0.45 and
            f.metrics.noise is not None and f.metrics.noise <= 0.012 and
            (d.risk == "Low" or (not f.faces and f.face_scan_complete and
                scene_type in ("Landscape","Architecture"))) for f,d in zip(frames,decisions)):
            ni,nl = 0.010,0.005
            warnings.append("Experimental minimal noise for clean, high-detail input; benefit not guaranteed.")
    native_color = color if color in NATIVE_COLOR_OPTIONS else "lab"
    if native_color != color:
        warnings.append(f"Native color correction does not offer {color}; separate native output recommends lab.")
    if (ni or nl):
        warnings.append("Native SeedVR2 has no matching noise-scale widgets; those outputs apply only to the custom upscaler.")
    if vae_profile == "Custom":
        enc = _bool(encode_tiled,"encode_tiled")
        dec = _bool(decode_tiled,"decode_tiled")
        et = _int(encode_tile_size,"encode_tile_size",64,4096,64)
        dt = _int(decode_tile_size,"decode_tile_size",64,4096,64)
        eo = _int(encode_tile_overlap,"encode_tile_overlap",0,4096,32)
        do = _int(decode_tile_overlap,"decode_tile_overlap",0,4096,32)
        if eo >= et or do >= dt:
            raise ValueError("SeedVR2 Adaptive Settings: each VAE overlap must be smaller than its tile size.")
        tiles = (enc,et,eo,dec,dt,do)
        if (enc and eo > et/4) or (dec and do > dt/4):
            warnings.append("Large tile overlap may be adjusted by native tiled VAE nodes and can increase processing cost.")
    else:
        enabled,tile,overlap = VAE_PROFILES[vae_profile]
        tiles = (enabled,tile,overlap,enabled,tile,overlap)
    if len(frames)>1:
        warnings.append("Shared batch settings use the most conservative recommendation across all frames; not temporal scene analysis.")
    if batch_size != 1:
        warnings.append("Non-1 SeedVR2 batch_size is intended for temporal frame processing; do not group unrelated still images as video.")
    return Plan(resolution,ceiling,width,height,scale,requested,ni,nl,color,native_color,
                tiles,tuple(warnings),decisions)

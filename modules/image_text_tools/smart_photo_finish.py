"""Resolution-aware, deterministic photographic finishing for ComfyUI IMAGEs.

No model loading, file I/O, or global RNG changes. Work is tiled; Gaussian
and motion kernels receive a halo and coarse noise uses global coordinates.
"""
import math

import torch
import torch.nn.functional as F
from comfy import model_management as mm

CATEGORY = "VicNodes/Image and Text Tools"
BLUR_MODES = ["None", "Lens Softness", "Gaussian Blur", "Motion Blur",
              "Edge Softness", "Adaptive Softness"]
NOISE_MODES = ["None", "Sensor Noise", "Film Grain", "High ISO Noise",
               "Gaussian Noise", "Poisson Noise", "Luminance Noise",
               "Chrominance Noise", "Mixed Noise"]
# Multipliers apply to effect strengths, not image size or global blend.
STAGES = {"Auto": (1.0, 1.0), "First Sampler": (0.65, 0.50),
          "Second Sampler": (0.85, 0.80), "Final / Upscale": (1.0, 1.0)}
DEVICES = ["Auto", "CPU", "GPU"]
MAX_SEED = (1 << 53) - 1  # Exact integer range of the classic JS widget.
TILE = 512
MAX_PIXELS = 100_000_000
MAX_SIDE = 32768

EFFECT_KEYS = ("blur_type", "blur_strength", "detail_preservation", "motion_angle",
               "noise_type", "noise_strength", "grain_size", "shadow_noise", "color_noise")


def _preset(blur, sigma, detail, noise, amount, grain, shadows, color, angle=0.0):
    return dict(zip(EFFECT_KEYS, (blur, sigma, detail, angle, noise, amount,
                                  grain, shadows, color)))


PRESETS = {
    "Natural Photo": _preset("Lens Softness", 0.35, 0.80, "Sensor Noise", 0.015, 1.0, 0.65, 0.10),
    "Amateur Smartphone": _preset("Adaptive Softness", 0.55, 0.72, "Sensor Noise", 0.022, 1.0, 0.75, 0.20),
    "Compact Camera": _preset("Lens Softness", 0.65, 0.70, "Mixed Noise", 0.024, 1.3, 0.70, 0.20),
    "Low Light": _preset("Lens Softness", 0.45, 0.82, "High ISO Noise", 0.025, 1.4, 0.85, 0.18),
    "Analog Film": _preset("Lens Softness", 0.50, 0.70, "Film Grain", 0.026, 1.6, 0.40, 0.08),
    "Editorial Photo": _preset("Lens Softness", 0.25, 0.92, "Film Grain", 0.012, 1.2, 0.30, 0.04),
    "Subtle Realism": _preset("Adaptive Softness", 0.25, 0.90, "Sensor Noise", 0.008, 1.0, 0.50, 0.05),
    "Upscale Finish": _preset("Adaptive Softness", 0.35, 0.86, "Film Grain", 0.014, 1.15, 0.45, 0.07),
}
DEFAULT_PRESET = "Natural Photo"
DEFAULT_EFFECTS = PRESETS[DEFAULT_PRESET]


def _choice(options, default, tip):
    return (list(options), {"default": default, "tooltip": tip})


def _float(default, lo, hi, step, tip):
    return ("FLOAT", {"default": default, "min": lo, "max": hi, "step": step,
                      "round": step, "tooltip": tip})


def _bounded(name, value, lo, hi):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or not lo <= value <= hi:
        raise ValueError(f"Smart Photo Finish: {name} must be a finite number from {lo} to {hi}.")
    return float(value)


def _enum(name, value, options):
    if not isinstance(value, str) or value not in options:
        raise ValueError(f"Smart Photo Finish: invalid {name}: {value!r}.")
    return value


def _flag(name, value):
    if not isinstance(value, bool):
        raise ValueError(f"Smart Photo Finish: {name} must be a boolean.")
    return value


def _validate_options(opts):
    p = _enum("preset", opts["preset"], [*PRESETS, "Custom"])
    stage = _enum("processing_stage", opts["processing_stage"], STAGES)
    strength = _bounded("strength", opts["strength"], 0, 1)
    adaptive = _flag("resolution_adaptive", opts["resolution_adaptive"])
    device = _enum("device", opts["device"], DEVICES)
    seed = opts["seed"]
    if isinstance(seed, bool) or not isinstance(seed, int) or not 0 <= seed <= MAX_SEED:
        raise ValueError(f"Smart Photo Finish: seed must be an integer from 0 to {MAX_SEED}.")
    # Named presets are authoritative, including API-only execution.
    effects = dict(PRESETS[p]) if p != "Custom" else {k: opts[k] for k in EFFECT_KEYS}
    effects["blur_type"] = _enum("blur_type", effects["blur_type"], BLUR_MODES)
    effects["noise_type"] = _enum("noise_type", effects["noise_type"], NOISE_MODES)
    for k, lo, hi in (("blur_strength", 0, 3), ("detail_preservation", 0, 1),
                      ("motion_angle", -180, 180), ("noise_strength", 0, 0.15),
                      ("grain_size", 0.5, 4), ("shadow_noise", 0, 1),
                      ("color_noise", 0, 1)):
        effects[k] = _bounded(k, effects[k], lo, hi)
    return dict(effects, processing_stage=stage, strength=strength,
                resolution_adaptive=adaptive, device=device, seed=seed)


def _validate_image(batch):
    if (not isinstance(batch, torch.Tensor) or batch.ndim != 4
            or batch.shape[-1] not in (3, 4) or min(batch.shape[:3]) <= 0
            or not batch.is_floating_point()):
        raise ValueError("Smart Photo Finish: expected floating-point IMAGE [B,H,W,3 or 4].")
    h, w = batch.shape[1:3]
    if max(h, w) > MAX_SIDE or h * w > MAX_PIXELS:
        raise ValueError(f"Smart Photo Finish: image too large: {w} x {h}.")


def _work_device(mode, source):
    if mode == "CPU":
        return torch.device("cpu")
    if mode == "Auto":
        # Standard IMAGEs are generally on CPU. Do not load models or move
        # CPU inputs to GPU behind the user's back.
        return source if source.type == "cuda" else torch.device("cpu")
    device = torch.device(mm.get_torch_device())
    if device.type != "cuda" or not torch.cuda.is_available():
        raise RuntimeError("Smart Photo Finish: GPU mode requires a CUDA/ROCm device selected in ComfyUI. Use Auto or CPU.")
    return device


def _scale(h, w, adaptive):
    # Short side avoids excessive filtering on very wide panoramas.
    return min(4.0, max(0.25, min(h, w) / 1024.0)) if adaptive else 1.0


def _smoothstep(x):
    x = x.clamp(0, 1)
    return x * x * (3.0 - 2.0 * x)


def _luma(x):
    # Rec.709 luma coefficients on normalized, display-referred RGB.
    return x[:, 0:1] * 0.2126 + x[:, 1:2] * 0.7152 + x[:, 2:3] * 0.0722


def _gaussian_kernel(sigma, device):
    if sigma < 0.12:
        return None
    radius = max(1, math.ceil(3 * sigma))
    coords = torch.arange(-radius, radius + 1, dtype=torch.float32, device=device)
    kernel = torch.exp(-0.5 * (coords / sigma).square())
    return kernel / kernel.sum()


def _gauss(x, kernel):
    if kernel is None:
        return x
    r = kernel.numel() // 2
    channels = x.shape[1]
    horizontal = kernel.view(1, 1, 1, -1).expand(channels, 1, 1, -1).contiguous()
    vertical = kernel.view(1, 1, -1, 1).expand(channels, 1, -1, 1).contiguous()
    y = F.conv2d(F.pad(x, (r, r, 0, 0), mode="replicate"), horizontal, groups=channels)
    return F.conv2d(F.pad(y, (0, 0, r, r), mode="replicate"), vertical, groups=channels)


def _motion_kernel(sigma, angle):
    # Symmetric linear exposure with bilinearly distributed subpixel samples.
    half = 3 * sigma
    if half < 0.12:
        return {(0, 0): 1.0}, 0
    n = max(3, 2 * math.ceil(half * 2) + 1)
    rad = math.radians(angle)
    vx, vy = math.cos(rad), math.sin(rad)
    offsets = {}
    for j in range(n):
        t = half * (2 * j / (n - 1) - 1)
        dx, dy = vx * t, vy * t
        ix, iy = math.floor(dx), math.floor(dy)
        fx, fy = dx - ix, dy - iy
        for x, wx in ((ix, 1 - fx), (ix + 1, fx)):
            for y, wy in ((iy, 1 - fy), (iy + 1, fy)):
                weight = wx * wy / n
                if weight > 1e-9:
                    offsets[y, x] = offsets.get((y, x), 0.0) + weight
    total = sum(offsets.values())
    offsets = {key: weight / total for key, weight in offsets.items()}
    halo = max(max(abs(y), abs(x)) for y, x in offsets)
    return offsets, halo


def _motion(x, offsets, halo):
    if not halo:
        return x
    h, w = x.shape[-2:]
    padded = F.pad(x, (halo, halo, halo, halo), mode="replicate")
    result = torch.zeros_like(x)
    for (dy, dx), weight in offsets.items():
        y, z = halo + dy, halo + dx
        result.add_(padded[..., y:y + h, z:z + w], alpha=weight)
    return result


class _Optics:
    def __init__(self, mode, sigma, angle, device):
        self.mode = mode
        self.k1 = self.k2 = None
        self.offsets = None
        self.halo = 0
        if mode == "None" or sigma <= 0:
            return
        if mode == "Motion Blur":
            self.offsets, self.halo = _motion_kernel(sigma, angle)
        else:
            self.k1 = _gaussian_kernel(sigma, device)
            if mode == "Lens Softness":
                self.k2 = _gaussian_kernel(sigma * 2.0, device)
            self.halo = max((k.numel() // 2 for k in (self.k1, self.k2) if k is not None), default=0)

    def blur(self, x):
        if self.offsets is not None:
            return _motion(x, self.offsets, self.halo)
        first = _gauss(x, self.k1)
        if self.k2 is not None:
            return first * 0.80 + _gauss(x, self.k2) * 0.20
        return first

    def finish(self, x, blurred, detail, y, z, h, w):
        # A local high-contrast residual protects eyelashes, text and edges.
        # This is not segmentation, sharpening, or a face detector.
        if detail:
            threshold = 0.022 if self.mode == "Adaptive Softness" else 0.045
            protection = _smoothstep((_luma(x) - _luma(blurred)).abs() / threshold)
            mix = 1.0 - detail * protection
        else:
            mix = 1.0
        if self.mode == "Edge Softness":
            yy = (torch.arange(y, y + x.shape[-2], device=x.device, dtype=torch.float32) + 0.5) / h * 2 - 1
            xx = (torch.arange(z, z + x.shape[-1], device=x.device, dtype=torch.float32) + 0.5) / w * 2 - 1
            radial = ((yy[:, None].square() + xx[None, :].square()) * 0.5).sqrt()
            mix = mix * _smoothstep((radial - 0.35) / 0.55)
        return x + (blurred - x) * mix


def _generator(device, seed):
    # Diffuse high bits as CPU generators can otherwise produce the same
    # sequence for seeds separated by 2**32. This is not cryptographic.
    mask = (1 << 64) - 1
    v = (seed + 0x9E3779B97F4A7C15) & mask
    v = ((v ^ (v >> 30)) * 0xBF58476D1CE4E5B9) & mask
    v = ((v ^ (v >> 27)) * 0x94D049BB133111EB) & mask
    return torch.Generator(device=device).manual_seed(v ^ (v >> 31))


class _GrainField:
    """IID pixels or globally aligned correlated Gaussian grain.

    Coarse maps live on CPU and are sampled in small patches on the work
    device. Bilinear interpolation is variance-corrected, including at borders.
    """
    def __init__(self, h, w, size, channels, seed, device):
        self.h, self.w, self.channels, self.device = h, w, channels, device
        self.rng = _generator(device, seed)
        self.grid = None
        if size > 1.0:
            # A minimum two-pixel lattice (except one-pixel image dimensions).
            gh = min(h, max(2, math.ceil(h / size)))
            gw = min(w, max(2, math.ceil(w / size)))
            if (gh, gw) != (h, w):
                self.grid = torch.randn((1, channels, gh, gw), generator=_generator("cpu", seed),
                                        device="cpu", dtype=torch.float32)

    def sample(self, y, z, th, tw):
        if self.grid is None:
            return torch.randn((1, self.channels, th, tw), generator=self.rng,
                               device=self.device, dtype=torch.float32)
        gh, gw = self.grid.shape[-2:]
        # Global half-pixel coordinates, then clamp to replicate the outer edge.
        # Keep the crop calculations on CPU, avoiding GPU synchronization.
        yy = ((torch.arange(y, y + th, dtype=torch.float32, device="cpu") + 0.5) * gh / self.h - 0.5).clamp(0, gh - 1)
        xx = ((torch.arange(z, z + tw, dtype=torch.float32, device="cpu") + 0.5) * gw / self.w - 0.5).clamp(0, gw - 1)
        ya, xa = int(yy[0].floor()), int(xx[0].floor())
        yb, xb = min(gh, int(yy[-1].floor()) + 2), min(gw, int(xx[-1].floor()) + 2)
        patch = self.grid[..., ya:yb, xa:xb].to(self.device)
        yy, xx = yy.to(self.device), xx.to(self.device)
        # grid_sample uses local normalized coordinates; all tiles share the
        # same global field. align_corners=False also handles singleton axes.
        gy = ((yy - ya + 0.5) / (yb - ya)) * 2 - 1
        gx = ((xx - xa + 0.5) / (xb - xa)) * 2 - 1
        g = torch.stack((gx[None, :].expand(th, tw), gy[:, None].expand(th, tw)), dim=-1).unsqueeze(0)
        field = F.grid_sample(patch, g, mode="bilinear", padding_mode="border", align_corners=False)
        fy, fx = yy - yy.floor(), xx - xx.floor()
        variance = ((1 - fy).square() + fy.square())[:, None] * ((1 - fx).square() + fx.square())[None, :]
        return field / variance.sqrt()


class _Noise:
    def __init__(self, h, w, opts, amount, grain, seed, device):
        self.mode = opts["noise_type"]
        self.amount = amount
        self.shadows = opts["shadow_noise"]
        self.color = opts["color_noise"]
        self.device = device
        self.luma_field = self.color_field = self.coarse_field = self.poisson_rng = None
        if self.mode == "None" or amount <= 0:
            return
        if self.mode == "Poisson Noise":
            self.poisson_rng = _generator(device, seed)
        elif self.mode != "Chrominance Noise":
            self.luma_field = _GrainField(h, w, grain, 1, seed, device)
            if self.mode in ("Film Grain", "Mixed Noise"):
                self.coarse_field = _GrainField(h, w, min(16.0, grain * 2.2), 1, seed ^ 0x85EBCA77, device)
        if self.mode == "Chrominance Noise" or (self.mode != "Luminance Noise" and self.color > 0):
            # Chroma is slightly coarser (as in camera processing). Use two
            # independent axes and construct zero-luma RGB deviations.
            self.color_field = _GrainField(h, w, min(16.0, grain * 1.15), 2, seed ^ 0x9E3779B9, device)

    def apply(self, x, y, z):
        if self.mode == "None" or self.amount <= 0:
            return x
        h, w = x.shape[-2:]
        luma = _luma(x).clamp(0, 1)
        # Dark-region weighting, applied before global blending.
        shadow = 1 + 1.6 * self.shadows * (1 - luma).square()
        if self.mode in ("Sensor Noise", "High ISO Noise", "Mixed Noise"):
            response = 0.75 + 0.50 * luma.sqrt()
            if self.mode == "High ISO Noise":
                response = response * 1.20
        elif self.mode == "Film Grain":
            response = 0.55 + 2.60 * luma * (1 - luma)
        else:
            response = 1.0
        gain = self.amount * shadow * response
        delta = None
        if self.poisson_rng is not None:
            # Centered shot noise from finite photon counts. At luma=0.5
            # the unweighted standard deviation is noise_strength.
            rate = (luma * 64).clamp(min=0)
            delta = (torch.poisson(rate, generator=self.poisson_rng) - rate) / math.sqrt(32) * gain
        elif self.luma_field is not None:
            field = self.luma_field.sample(y, z, h, w)
            if self.coarse_field is not None:
                field = field * 0.88 + self.coarse_field.sample(y, z, h, w) * math.sqrt(1 - 0.88 ** 2)
            delta = field * gain
        if self.color_field is not None:
            c = self.color_field.sample(y, z, h, w)
            r, b = c[:, 0:1], c[:, 1:2]
            g = -(0.2126 * r + 0.0722 * b) / 0.7152
            chroma_gain = 1.0 if self.mode == "Chrominance Noise" else self.color
            if self.mode == "High ISO Noise":
                chroma_gain *= 1.35
            chroma = torch.cat((r, g, b), dim=1) * (gain * chroma_gain)
            delta = chroma if delta is None else delta + chroma
        return x if delta is None else x + delta


def _active(opts):
    return opts["strength"] > 0 and (
        (opts["blur_type"] != "None" and opts["blur_strength"] > 0)
        or (opts["noise_type"] != "None" and opts["noise_strength"] > 0))


@torch.inference_mode()
def _finish_frame(frame, result, opts, seed, device, tile=TILE):
    h, w = frame.shape[:2]
    scale = _scale(h, w, opts["resolution_adaptive"])
    blur_mul, noise_mul = STAGES[opts["processing_stage"]]
    sigma = opts["blur_strength"] * scale * blur_mul
    grain = max(1.0, opts["grain_size"] * scale)
    optics = _Optics(opts["blur_type"], sigma, opts["motion_angle"], device)
    noise = _Noise(h, w, opts, opts["noise_strength"] * noise_mul, grain, seed, device)
    halo = optics.halo
    for y in range(0, h, tile):
        for z in range(0, w, tile):
            mm.throw_exception_if_processing_interrupted()
            y1, z1 = min(y + tile, h), min(z + tile, w)
            ya, za = max(0, y - halo), max(0, z - halo)
            yb, zb = min(h, y1 + halo), min(w, z1 + halo)
            patch = frame[ya:yb, za:zb, :3].to(device=device, dtype=torch.float32).permute(2, 0, 1).unsqueeze(0).contiguous()
            if not torch.isfinite(patch).all().item():
                raise ValueError("Smart Photo Finish: IMAGE contains NaN or infinity.")
            patch = patch.clamp(0, 1)
            a, b = y - ya, z - za
            crop = (..., slice(a, a + y1 - y), slice(b, b + z1 - z))
            original = patch[crop]
            if halo:
                blurred = optics.blur(patch)[crop]
                softened = optics.finish(original, blurred, opts["detail_preservation"], y, z, h, w)
            else:
                softened = original
            finished = noise.apply(softened.clamp(0, 1), y, z)
            # Clamp before blending so lower strength behaves as a crossfade
            # between original and a valid, fully processed image.
            finished = original.lerp(finished.clamp(0, 1), opts["strength"])
            result[y:y1, z:z1, :3].copy_(finished.squeeze(0).permute(1, 2, 0).to(device=result.device, dtype=result.dtype))
    if frame.shape[-1] == 4:
        result[..., 3].copy_(frame[..., 3])


class SmartPhotoFinish:
    CATEGORY = CATEGORY
    DESCRIPTION = ("Add resolution-aware optical softness and photographic grain to decoded images. "
                   "Supports batches and mixed-resolution lists without changing pixel dimensions.")
    RETURN_TYPES = ("IMAGE",)
    RETURN_NAMES = ("IMAGE",)
    INPUT_IS_LIST = True
    OUTPUT_IS_LIST = (True,)
    FUNCTION = "finish"

    @classmethod
    def INPUT_TYPES(cls):
        d = DEFAULT_EFFECTS
        return {"required": {
            "image": ("IMAGE", {"tooltip": "Decoded IMAGE from VAE Decode, an image loader, or an upscaler. Supports batches and mixed-resolution lists."}),
            "preset": _choice([*PRESETS, "Custom"], DEFAULT_PRESET, "Select a photographic look. Named presets set the effect controls; use Custom for manual or linked effect parameters."),
            "processing_stage": _choice(STAGES, "Auto", "Auto scales effects by resolution if enabled. First Sampler reduces blur/noise, Second Sampler is intermediate, Final / Upscale uses the full effect. Stage is not inferred from graph connections."),
            "strength": _float(1.0, 0, 1, 0.01, "Blend the final processed RGB with the input. Zero returns the input unchanged."),
            "resolution_adaptive": ("BOOLEAN", {"default": True, "tooltip": "Scale optical radius and grain spacing with the shorter image side relative to 1024 px (0.25x to 4x). Noise amplitude does not grow with resolution."}),
            "blur_type": _choice(BLUR_MODES, d["blur_type"], "Lens Softness uses a two-scale optical approximation; Gaussian is uniform; Motion is directional; Edge Softness targets the periphery; Adaptive Softness protects high-contrast details."),
            "blur_strength": _float(d["blur_strength"], 0, 3, 0.01, "Optical sigma in pixels at a 1024-pixel short side. Motion Blur uses an approximately six-sigma exposure length; zero disables blur."),
            "detail_preservation": _float(d["detail_preservation"], 0, 1, 0.01, "Reduce blur around high-contrast details. Higher values do not sharpen or detect faces."),
            "motion_angle": _float(d["motion_angle"], -180, 180, 1, "Motion Blur direction in degrees: 0 horizontal, 90 vertical. Ignored by other blur modes."),
            "noise_type": _choice(NOISE_MODES, d["noise_type"], "Choose sensor-like noise, correlated film grain, high ISO, Gaussian, Poisson shot noise, luminance, chrominance, mixed grain, or None."),
            "noise_strength": _float(d["noise_strength"], 0, 0.15, 0.001, "Approximate normalized noise amplitude before brightness weighting and blend. 0.015 is about 3.8/255; zero disables noise."),
            "grain_size": _float(d["grain_size"], 0.5, 4, 0.05, "Grain spacing in pixels at a 1024-pixel short side. Below one effective pixel uses independent pixel noise. Poisson shot noise itself is pixel-level; its optional chroma is size-aware."),
            "shadow_noise": _float(d["shadow_noise"], 0, 1, 0.01, "Increase noise in darker areas relative to highlights."),
            "color_noise": _float(d["color_noise"], 0, 1, 0.01, "Amount of chrominance noise relative to luminance. Ignored by Luminance Noise and Chrominance Noise, which isolate their respective components."),
            "seed": ("INT", {"default": 0, "min": 0, "max": MAX_SEED, "control_after_generate": True, "tooltip": "Local noise seed. Use the standard fixed/randomize seed control. Successive images receive different deterministic seeds; no global RNG is changed."}),
            "device": _choice(DEVICES, "Auto", "Auto keeps CUDA/ROCm inputs on their device and processes other inputs on CPU; GPU uses the ComfyUI CUDA/ROCm device. The output retains the input device and dtype."),
        }}

    def finish(self, image, **kwargs):
        # ComfyUI supplies lists with INPUT_IS_LIST. Permit direct tensor
        # calls as a convenience for local tests/integrations.
        batches = image if isinstance(image, (list, tuple)) else [image]
        if not batches:
            raise ValueError("Smart Photo Finish: no images received.")
        for batch in batches:
            _validate_image(batch)
        defaults = {k: definition[1]["default"] for k, definition in self.INPUT_TYPES()["required"].items() if k != "image"}
        values = {}
        for key, default in defaults.items():
            v = kwargs.get(key, default)
            v = v if isinstance(v, (list, tuple)) else [v]
            if len(v) not in (1, len(batches)):
                raise ValueError(f"Smart Photo Finish: {key} requires one value or one per IMAGE list entry.")
            values[key] = v
        settings = [_validate_options({k: v[0] if len(v) == 1 else v[j] for k, v in values.items()})
                    for j in range(len(batches))]
        outputs, index = [], 0
        for batch, opts in zip(batches, settings):
            mm.throw_exception_if_processing_interrupted()
            if not _active(opts):
                outputs.append(batch)
                index += len(batch)
                continue
            device = _work_device(opts["device"], batch.device)
            out = torch.empty_like(batch, memory_format=torch.contiguous_format)
            for j, frame in enumerate(batch):
                # Use a local seed per frame across batches/list entries.
                seed = (opts["seed"] + index) & MAX_SEED
                _finish_frame(frame, out[j], opts, seed, device)
                index += 1
            outputs.append(out)
        return (outputs,)

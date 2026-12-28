"""Bounded, CPU-only image measurements and optional local face detection."""
from dataclasses import dataclass
from math import ceil
from pathlib import Path

import numpy as np
from PIL import Image

MAX_SCAN_SIDE = 1280
METRIC_SIDE = 768
TILE_SIDE = 1024
MAX_TILES_PER_AXIS = 3
MAX_FACES = 512


@dataclass(frozen=True)
class Metrics:
    sharpness: float | None
    noise: float | None
    detail: float | None
    contrast: float
    edge_density: float
    laplacian: float


@dataclass(frozen=True)
class Face:
    x: float
    y: float
    w: float
    h: float

    @property
    def pixels(self):
        return min(self.w, self.h)


@dataclass(frozen=True)
class FrameAnalysis:
    width: int
    height: int
    metrics: Metrics
    faces: tuple
    detector: str
    face_scan_complete: bool
    warnings: tuple


def rgb_view(frame, bounds=None, max_side=MAX_SCAN_SIDE):
    """Read a bounded strided view before CPU transfer; never modify the tensor.

    frame can also be a floating-point NumPy array for deterministic offline tests.
    Coordinates of boxes from the returned view are mapped using its actual shape.
    """
    h, w, _ = frame.shape
    x, y, rw, rh = bounds if bounds is not None else (0, 0, w, h)
    stride = max(1, ceil(max(rw, rh) / max_side))
    view = frame[y:y + rh:stride, x:x + rw:stride, :]
    if not isinstance(view, np.ndarray):
        # Detach, cast and transfer only the bounded view. No model or GPU filter.
        view = view.detach().to(device="cpu", dtype=__import__("torch").float32).numpy()
    if not np.isfinite(view).all():
        raise ValueError("SeedVR2 Adaptive Settings: sampled image contains NaN or infinity.")
    view = np.clip(view.astype(np.float32, copy=False), 0.0, 1.0)
    rgb = view[:, :, :3]
    if view.shape[-1] == 4:
        alpha = view[:, :, 3:4]
        rgb = rgb * alpha + 0.5 * (1.0 - alpha)
    return np.rint(rgb * 255.0).astype(np.uint8)


def measure(rgb):
    """Image-relative heuristic scores, not calibrated camera measurements."""
    h, w = rgb.shape[:2]
    if max(h, w) > METRIC_SIDE:
        r = METRIC_SIDE / max(h, w)
        rgb = np.asarray(Image.fromarray(rgb).resize(
            (max(1, round(w*r)), max(1, round(h*r))), Image.Resampling.LANCZOS))
    y = (rgb[:, :, 0].astype(np.float32)*0.2126
         + rgb[:, :, 1]*0.7152 + rgb[:, :, 2]*0.0722) / 255.0
    contrast = float(np.percentile(y, 95) - np.percentile(y, 5))
    if min(y.shape) < 5:
        return Metrics(None, None, None, contrast, 0.0, 0.0)

    # Diagonal high-frequency residual in relatively flat 2x2 neighborhoods.
    # This reduces the influence of contours but cannot separate all texture/noise.
    a, b = y[:-1, :-1], y[:-1, 1:]
    c, d = y[1:, :-1], y[1:, 1:]
    residual = (a - b - c + d) * 0.5
    coarse = (a + b + c + d) * 0.25
    grad_coarse = np.maximum(np.abs(coarse[:-1, 1:] - coarse[:-1, :-1]),
                             np.abs(coarse[1:, :-1] - coarse[:-1, :-1]))
    flat = (grad_coarse <= max(0.012, contrast*0.025))
    samples = residual[:-1, :-1][flat]
    noise = None
    if samples.size >= 32:
        med = np.median(samples)
        noise = float(np.median(np.abs(samples-med)) / 0.67448975)
    n = noise or 0.0
    center = y[1:-1, 1:-1]
    gx = (y[1:-1, 2:] - y[1:-1, :-2]) * 0.5
    gy = (y[2:, 1:-1] - y[:-2, 1:-1]) * 0.5
    edges = np.hypot(gx, gy)
    threshold = max(0.018, contrast*0.045, n*2.5)
    edge_mask = edges > threshold
    density = float(np.mean(edge_mask))
    lap = (y[1:-1, :-2] + y[1:-1, 2:] + y[:-2, 1:-1] + y[2:, 1:-1] - 4*center)
    lap_rms = float(np.sqrt(np.mean(lap**2)))
    # Edge curvature relative to gradient magnitude, corrected for estimated
    # high-frequency residual. Missing edges are not automatically "blur".
    sharp = None
    if np.count_nonzero(edge_mask) >= max(16, int(edge_mask.size * 0.001)) and contrast >= 0.025:
        curvature = np.maximum(np.abs(lap[edge_mask]) - n*2.0, 0)
        ratio = float(np.median(curvature / (edges[edge_mask] + 1e-6)))
        sharp = float(np.clip(ratio / 1.3, 0.0, 1.0))
    detail = float(np.clip(density / 0.35, 0, 1)) if contrast >= 0.025 else None
    return Metrics(sharp, noise, detail, contrast, density, lap_rms)


class FaceDetector:
    """Use an already installed OpenCV and local model files only."""
    def __init__(self, mode, models_dir=None):
        self.status = "Disabled" if mode == "Disabled" else "Unavailable"
        self.warning = ""
        self.engine = None
        self.cv = None
        if mode == "Disabled":
            return
        try:
            import cv2
        except Exception:
            self.warning = "OpenCV is not available; face detection is unknown."
            return
        self.cv = cv2
        model = (Path(models_dir) / "seedvr2_adaptive" /
                 "face_detection_yunet_2023mar.onnx") if models_dir else None
        if mode in ("Auto", "YuNet (Local)") and model is not None and model.is_file():
            try:
                # OpenCV defaults to the CPU DNN backend/target; explicitly set
                # them where supported. Never fetch a model or alter cv2 globals.
                self.engine = cv2.FaceDetectorYN_create(
                    str(model), "", (320, 320), 0.80, 0.30, MAX_FACES,
                    cv2.dnn.DNN_BACKEND_OPENCV, cv2.dnn.DNN_TARGET_CPU)
                self.status = "YuNet (local)"
                return
            except Exception:
                self.warning = "Local YuNet could not be initialized."
        if mode == "YuNet (Local)":
            self.warning = self.warning or "Local YuNet model not found; no face detection."
            return
        try:
            path = Path(cv2.data.haarcascades) / "haarcascade_frontalface_default.xml"
            engine = cv2.CascadeClassifier(str(path))
            if not engine.empty():
                self.engine = engine
                self.status = "OpenCV Haar"
                if self.warning:
                    self.warning += " Using Haar fallback."
                return
        except Exception:
            pass
        self.warning = (self.warning + " Haar cascade unavailable; no face detection.").strip()

    def detect(self, rgb):
        h, w = rgb.shape[:2]
        if self.engine is None or min(h, w) < 24:
            return []
        if self.status == "YuNet (local)":
            self.engine.setInputSize((w, h))
            _, rows = self.engine.detect(self.cv.cvtColor(rgb, self.cv.COLOR_RGB2BGR))
            return [] if rows is None else [tuple(map(float, row[:4])) for row in rows]
        gray = self.cv.cvtColor(rgb, self.cv.COLOR_RGB2GRAY)
        # Haar is primarily a frontal face detector, not a scene classifier.
        gray = self.cv.equalizeHist(gray)
        rows = self.engine.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=5, minSize=(24, 24))
        return [tuple(map(float, row)) for row in rows]


def _starts(size):
    if size <= TILE_SIDE:
        return [0]
    count = min(MAX_TILES_PER_AXIS, ceil((size-TILE_SIDE) / (TILE_SIDE*0.75)) + 1)
    return [round(i*(size-TILE_SIDE)/(count-1)) for i in range(count)]


def _merge_faces(faces):
    # Stable non-maximum suppression: keep larger complete boxes, discard
    # duplicate overlapping detections produced by a full-frame and tile scan.
    keep = []
    for f in sorted(faces, key=lambda b: (-b.w*b.h, b.x, b.y)):
        duplicate = False
        for g in keep:
            ix = max(0, min(f.x+f.w, g.x+g.w)-max(f.x,g.x))
            iy = max(0, min(f.y+f.h, g.y+g.h)-max(f.y,g.y))
            area = ix*iy
            if area / max(1, f.w*f.h+g.w*g.h-area) > 0.35 or area / max(1, min(f.w*f.h,g.w*g.h)) > 0.75:
                duplicate = True
                break
        if not duplicate:
            keep.append(f)
    return tuple(sorted(keep, key=lambda b: (b.pixels, b.x, b.y)))


def analyze_frame(frame, detector, interrupt=lambda: None):
    h, w, ch = frame.shape
    if min(h,w) < 1 or ch not in (3,4):
        raise ValueError("SeedVR2 Adaptive Settings: expected a nonempty RGB or RGBA image.")
    warnings = []
    full = rgb_view(frame)
    metrics = measure(full)
    # At high resolution, noise is better estimated at original pixel scale
    # from bounded center patches rather than only from the resized overview.
    if max(h,w) > METRIC_SIDE:
        patch_size = min(384, h, w)
        if patch_size >= 24:
            noises = []
            for fy, fx in ((0.25,0.25), (0.5,0.5), (0.75,0.75)):
                interrupt()
                x = min(w-patch_size, max(0,round(w*fx-patch_size/2)))
                y = min(h-patch_size, max(0,round(h*fy-patch_size/2)))
                n = measure(rgb_view(frame, (x,y,patch_size,patch_size))).noise
                if n is not None:
                    noises.append(n)
            if noises:
                metrics = Metrics(metrics.sharpness, float(np.median(noises)), metrics.detail,
                                  metrics.contrast, metrics.edge_density, metrics.laplacian)
    if metrics.sharpness is None:
        warnings.append("Sharpness uncertain: insufficient contrast, edges, or pixels.")
    if metrics.noise is None:
        warnings.append("Noise estimate unavailable: insufficient flat sample areas.")
    if min(h,w) < 32:
        warnings.append("Very small input; image measurements and face detection are limited.")
    if ch == 4:
        warnings.append("Alpha composited on neutral gray for analysis only; original RGBA unchanged.")
    if detector.warning:
        warnings.append(detector.warning)
    if detector.engine is None:
        if detector.status == "Disabled":
            warnings.append("Face detection disabled; face count and risk are unknown.")
        return FrameAnalysis(w,h,metrics,(),detector.status,False,tuple(warnings))
    candidates = []
    complete = min(h,w) >= 24
    def scan(rgb, x, y, rw, rh):
        nonlocal complete
        boxes = detector.detect(rgb)
        if len(boxes) >= MAX_FACES:
            complete = False
            warnings.append("Face candidate limit reached; counts may be incomplete.")
        sx, sy = rw/rgb.shape[1], rh/rgb.shape[0]
        for bx, by, bw, bh in boxes[:MAX_FACES]:
            if not np.isfinite((bx,by,bw,bh)).all() or bw <= 0 or bh <= 0:
                continue
            x0, y0 = max(0,x+bx*sx), max(0,y+by*sy)
            x1, y1 = min(w,x+(bx+bw)*sx), min(h,y+(by+bh)*sy)
            if min(x1-x0,y1-y0) >= 24:
                candidates.append(Face(x0,y0,x1-x0,y1-y0))
    # Only catch detector errors; interruptions and invalid input must propagate.
    def safe_scan(rgb,x,y,rw,rh):
        try:
            scan(rgb,x,y,rw,rh)
            return True
        except Exception:
            return False
    ok = safe_scan(full,0,0,w,h)
    if max(h,w) > MAX_SCAN_SIDE and ok:
        xs, ys = _starts(w), _starts(h)
        if any(b-a>TILE_SIDE for values in (xs,ys) for a,b in zip(values,values[1:])):
            complete = False
            warnings.append("Bounded tile scan leaves gaps on very large images; tiny faces may be missed.")
        for y in ys:
            for x in xs:
                interrupt()
                rw,rh = min(TILE_SIDE,w-x),min(TILE_SIDE,h-y)
                if not safe_scan(rgb_view(frame,(x,y,rw,rh)),x,y,rw,rh):
                    ok = False
    if not ok:
        warnings.append("Face detector failed during scanning; detections may be incomplete.")
        complete = False
    faces = _merge_faces(candidates[:MAX_FACES*2])
    if len(candidates) > MAX_FACES*2:
        warnings.append("Face candidate limit reached; detections may be incomplete.")
        complete = False
    if detector.status == "OpenCV Haar":
        warnings.append("Haar primarily detects frontal faces; profiles, occluded and tiny faces may be missed.")
    if not faces:
        warnings.append("No faces detected; absence of people is not established.")
    return FrameAnalysis(w,h,metrics,faces,detector.status,complete,tuple(dict.fromkeys(warnings)))

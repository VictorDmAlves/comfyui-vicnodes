"""Classic ComfyUI controller; does not execute SeedVR2 or change the IMAGE."""
from math import gcd

from .seedvr2_analysis import FaceDetector, analyze_frame
from .seedvr2_policy import (
    SCENES, PRESETS, RESOLUTION_MODES, VAE_PROFILES, COLOR_OPTIONS,
    MAX_RESOLUTION, plan,
)


def combo(options, default, tooltip, advanced=False):
    return (list(options), {"default": default, "tooltip": tooltip, "advanced": advanced})


def integer(default, minimum, maximum, step, tooltip, advanced=False):
    return ("INT", {"default": default, "min": minimum, "max": maximum,
                    "step": step, "tooltip": tooltip, "advanced": advanced})


def floating(default, minimum, maximum, step, tooltip, advanced=False):
    return ("FLOAT", {"default": default, "min": minimum, "max": maximum,
                      "step": step, "round": step, "tooltip": tooltip, "advanced": advanced})


def boolean(default, tooltip, advanced=False):
    return ("BOOLEAN", {"default": default, "tooltip": tooltip, "advanced": advanced})


def _level(value, bounds, names):
    if value is None:
        return "Unknown"
    return names[0] if value < bounds[0] else names[1] if value < bounds[1] else names[2]


def _face_count(frame):
    if frame.detector in ("Disabled", "Unavailable"):
        return "Unknown"
    suffix = "" if frame.face_scan_complete else " (incomplete scan)"
    return str(len(frame.faces)) + suffix


def _render_report(frames, result, preset, scene_type, resolution_mode, vae_profile, batch_size, protect_small_faces):
    w,h = frames[0].width,frames[0].height
    divisor = gcd(w,h)
    decisions = result.decisions
    risk_rank = {"Low":0,"Unknown":1,"Medium":2,"High":3}
    worst = max(decisions, key=lambda d:risk_rank[d.risk])
    faces = [(f,b) for f in frames for b in f.faces]
    smallest = min(faces,key=lambda item:item[1].pixels) if faces else None
    # For shared settings, report the lowest sharpness, highest noise and detail
    # complexity; detailed frame entries below clarify mixed cases.
    sharpness = [f.metrics.sharpness for f in frames if f.metrics.sharpness is not None]
    noise = [f.metrics.noise for f in frames if f.metrics.noise is not None]
    details = [f.metrics.detail for f in frames if f.metrics.detail is not None]
    s,n,d = min(sharpness,default=None),max(noise,default=None),max(details,default=None)
    scene = ", ".join(dict.fromkeys(x.scene for x in decisions))
    detector = ", ".join(dict.fromkeys(f.detector for f in frames))
    confidence = "Low" if (
        any(x.confidence == "Low" for x in decisions) or
        any(not f.face_scan_complete or f.metrics.sharpness is None for f in frames)
    ) else "Medium (heuristic)"
    if scene_type != "Auto":
        confidence += "; scene selected manually"
    unknown_count = sum(f.detector in ("Disabled","Unavailable") for f in frames)
    count = "Unknown" if unknown_count == len(frames) else (
        str(sum(len(f.faces) for f in frames)) +
        ("+ / incomplete" if any(not f.face_scan_complete for f in frames) else ""))
    small_text = (f"{smallest[1].w:.0f} × {smallest[1].h:.0f} px "
                  f"({100*smallest[1].h/smallest[0].height:.1f}% of frame height)"
                  if smallest else "Not detected / unknown")
    et,es,eo,dt,ds,do = result.tiles
    lines = [
        "SEEDVR2 ADAPTIVE SETTINGS — LAST EXECUTION",
        f"Input Resolution: {w} × {h} px | {w*h/1e6:.2f} MP | {len(frames)} image(s)",
        f"Estimated Output: {result.width} × {result.height} px | {result.width*result.height/1e6:.2f} MP",
        f"Aspect Ratio: {w//divisor}:{h//divisor} ({w/h:.3f})",
        f"Upscale Factor: {result.scale:.4f}× (requested {result.requested:.4f}×)",
        f"Scene Type: {scene} ({'Auto' if scene_type == 'Auto' else 'Manual'})",
        f"Analysis Confidence: {confidence}",
        f"Face Detector: {detector}",
        f"Face Count: {count} {'total across batch' if len(frames)>1 else ''}".rstrip(),
        f"Smallest Detected Face: {small_text}",
        f"Sharpness Level: {_level(s,(0.22,0.55),('Low','Moderate','High'))}" + (f" ({s:.3f})" if s is not None else ""),
        f"Blur Estimate: {_level(s,(0.22,0.55),('High','Moderate','Low'))}",
        f"Noise Level: {_level(n,(0.008,0.025),('Low','Moderate','High'))}" + (f" ({n:.4f})" if n is not None else ""),
        f"Detail Complexity: {_level(d,(0.20,0.55),('Low','Moderate','High'))}" + (f" ({d:.3f})" if d is not None else ""),
        f"Edge Density: {100*max(f.metrics.edge_density for f in frames):.1f}% (gradient-based proxy)",
        f"Face Reconstruction Risk: {worst.risk} (heuristic; not a prediction of anatomy)",
        f"Applied Preset: {preset} | {resolution_mode} | VAE: {vae_profile}",
        "",
        "RECOMMENDED SETTINGS",
        f"resolution = {result.resolution} | max_resolution = {result.max_resolution}",
        f"input_noise_scale = {result.input_noise:.3f} | latent_noise_scale = {result.latent_noise:.3f}",
        f"color_correction = {result.color} | native_color_correction = {result.native_color}",
        f"batch_size = {batch_size}",
        f"Encode: {'Tiled' if et else 'Untiled'} | size {es} | overlap {eo}",
        f"Decode: {'Tiled' if dt else 'Untiled'} | size {ds} | overlap {do}",
        "",
        "DECISION",
        min(decisions,key=lambda x:x.protection_cap).reason,
        f"Estimated protection cap: {min(d.protection_cap for d in decisions):.3f}× " +
        ("(advisory)" if preset == "Custom" or not protect_small_faces else "(enabled)"),
    ]
    if any("Face/framing protection reduced" in warning for warning in result.warnings):
        lines.append("Requested factor reduced to limit unnecessary reconstruction of small facial details or uncertain framing.")
    if preset == "Custom":
        lines.append("Manual settings are preserved; facial protection only reports its assessment.")
    if len(frames)>1:
        lines.append("Shared batch: every image analyzed; conservative scalar settings, not per-frame parameter lists.")
        # Keep the report compact while still analyzing every frame.
        order = sorted(range(len(frames)), key=lambda i:decisions[i].protection_cap)
        for i in order[:5]:
            frame,decision = frames[i],decisions[i]
            face_px = min((f.pixels for f in frame.faces),default=None)
            lines.append(f"Frame {i+1}: {decision.scene}, faces {_face_count(frame)}, "
                         f"min face {f'{face_px:.0f} px' if face_px is not None else 'N/A'}, "
                         f"risk {decision.risk}, proposed {decision.preferred:.3f}×")
        if len(frames)>5:
            lines.append(f"Showing 5 most constrained frames of {len(frames)}.")
    warnings = list(dict.fromkeys([*(x for f in frames for x in f.warnings), *result.warnings]))
    if scene_type == "Auto" and any(x.scene == "General / Other" for x in decisions):
        warnings.append("Auto cannot reliably distinguish Landscape, Architecture or people without face detections; select the scene manually if known.")
    warnings.append("Scene, noise, sharpness and facial risk are uncalibrated heuristics; small/profile faces can be missed. Estimated dimensions may differ slightly by backend alignment.")
    lines.extend(["", "WARNINGS", *("- " + x for x in warnings)])
    return "\n".join(lines)


class SeedVR2AdaptiveSettings:
    CATEGORY = "VicNodes/Image and Text Tools"
    DESCRIPTION = ("Analyze IMAGE locally and recommend conservative SeedVR2 settings. "
                   "Does not upscale or modify the image. Face detection is optional; "
                   "metrics and presets are experimental.")
    FUNCTION = "analyze"
    RETURN_TYPES = ("IMAGE","INT","INT","FLOAT","FLOAT","COMBO","INT",
                    "BOOLEAN","INT","INT","BOOLEAN","INT","INT","FLOAT","STRING",
                    "INT","INT","COMBO")
    RETURN_NAMES = ("IMAGE","resolution","max_resolution","input_noise_scale","latent_noise_scale",
                    "color_correction","batch_size","encode_tiled","encode_tile_size","encode_tile_overlap",
                    "decode_tiled","decode_tile_size","decode_tile_overlap","upscale_factor","analysis",
                    "target_width","target_height","native_color_correction")
    OUTPUT_TOOLTIPS = (
        "Unmodified input IMAGE; alpha, batch, device, dtype and resolution are preserved.",
        "SeedVR2 custom upscaler target shortest edge (even pixels).",
        "SeedVR2 custom maximum longest edge (even pixels).",
        "SeedVR2 custom input noise; no equivalent native widget.",
        "SeedVR2 custom latent noise; not KSampler denoise.",
        "COMBO: lab, wavelet, wavelet_adaptive, hsv, adain, none. Connect to custom color_correction.",
        "SeedVR2 custom frame grouping (1 for independent still images).",
        "Custom SeedVR2 VAE encode tiling enable.",
        "Encoding tile size; native VAE Encode (Tiled) tile_size also accepts these values.",
        "Encoding overlap; native VAE Encode (Tiled) overlap also accepts these values.",
        "Custom SeedVR2 VAE decode tiling enable.",
        "Decoding tile size; native VAE Decode (Tiled) tile_size also accepts these values.",
        "Decoding overlap; native VAE Decode (Tiled) overlap also accepts these values.",
        "Recommended scale multiplier; directly connect to native Resize Image/Mask multiplier.",
        "Plain-text analysis and warnings for Display Any or other STRING nodes.",
        "Estimated target width, even pixels; native resize in scale dimensions mode.",
        "Estimated target height, even pixels; native resize in scale dimensions mode.",
        "COMBO: lab, wavelet, adain, none. Connect to native Post-Process SeedVR2 Output.",
    )

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {
            "image": ("IMAGE", {"tooltip": "Decoded RGB/RGBA IMAGE or same-sized batch. Resolutions and content are preserved."}),
            "preset": combo(PRESETS,"Fidelity","Fidelity prioritizes preservation; Balanced and Detail Enhancement increase scale; Soft Restoration tests very small noise when suitable; Custom retains manual settings."),
            "scene_type": combo(SCENES,"Auto","Auto estimates framing from detected face sizes; otherwise uses conservative General / Other. Select a known composition manually to override scene classification."),
            "resolution_mode": combo(RESOLUTION_MODES,"Adaptive Scale","Estimate scale or aim for a desired short/long edge. Limits and facial protection may lower the target."),
            "target_resolution": integer(2048,16,MAX_RESOLUTION,2,"Target edge in pixels, used in either Target mode; ignored in Adaptive Scale."),
            "min_upscale_factor": floating(1.0,1,4,.05,"Preferred minimum factor. Face protection, target and hard resolution limits take priority."),
            "max_upscale_factor": floating(2.0,1,4,.05,"Hard upper scale limit, never exceeded by the recommendation."),
            "max_resolution_limit": integer(4096,0,MAX_RESOLUTION,2,"Hard longest-edge pixel limit; 0 uses the technical ceiling of 16384. Conflicts that would shrink the source raise an error."),
            "protect_small_faces": boolean(True,"Limit scale according to smallest detected faces and uncertain framing. In Custom mode report risk without changing manual settings."),
            "face_detection": combo(("Auto","OpenCV Haar","YuNet (Local)","Disabled"),"Auto","Use an existing local YuNet model when present, otherwise the installed OpenCV Haar cascade. No automatic downloads. Disabled or unavailable detection does not imply no people."),
            "vae_profile": combo(VAE_PROFILES,"Balanced","Independent VAE memory profile. Tiling and overlap mainly affect memory, performance and seams, not guaranteed facial detail."),
            "batch_size": integer(1,1,16381,4,"SeedVR2 frame grouping (4n+1). Keep 1 for independent still images. No temporal analysis.",True),
        }, "optional": {
            "custom_upscale_factor": floating(1.50,1,4,.05,"Only with Custom + Adaptive Scale; choose the requested factor manually.",True),
            "custom_input_noise_scale": floating(0.,0,1,.001,"Only with Custom; input-space noise for the original SeedVR2 custom upscaler.",True),
            "custom_latent_noise_scale": floating(0.,0,1,.001,"Only with Custom; SeedVR2 custom latent noise, not native KSampler denoise.",True),
            "custom_color_correction": combo(COLOR_OPTIONS,"lab","Only with Custom; choose the exact custom color correction. Unsupported native modes use a separate lab recommendation.",True),
            "encode_tiled": boolean(True,"Only with VAE Profile Custom: enable tiled encoding.",True),
            "encode_tile_size": integer(512,64,4096,64,"Only with VAE Profile Custom; tile size in pixels, multiples of 64 for shared native/custom compatibility.",True),
            "encode_tile_overlap": integer(128,0,4096,32,"Only with VAE Profile Custom; overlap in pixels, smaller than encode tile.",True),
            "decode_tiled": boolean(True,"Only with VAE Profile Custom: enable tiled decoding.",True),
            "decode_tile_size": integer(512,64,4096,64,"Only with VAE Profile Custom; tile size in pixels, multiples of 64 for shared native/custom compatibility.",True),
            "decode_tile_overlap": integer(128,0,4096,32,"Only with VAE Profile Custom; overlap in pixels, smaller than decode tile.",True),
        }}

    def analyze(self, image, preset="Fidelity", scene_type="Auto",
                resolution_mode="Adaptive Scale", target_resolution=2048,
                min_upscale_factor=1.0, max_upscale_factor=2.0, max_resolution_limit=4096,
                protect_small_faces=True, face_detection="Auto", vae_profile="Balanced", batch_size=1,
                custom_upscale_factor=1.5, custom_input_noise_scale=0.0, custom_latent_noise_scale=0.0,
                custom_color_correction="lab", encode_tiled=True, encode_tile_size=512,
                encode_tile_overlap=128, decode_tiled=True, decode_tile_size=512, decode_tile_overlap=128):
        import torch
        import folder_paths
        from comfy.model_management import throw_exception_if_processing_interrupted

        if (not isinstance(image,torch.Tensor) or image.ndim!=4 or min(image.shape[:3])<1
                or image.shape[-1] not in (3,4) or not image.is_floating_point()):
            raise ValueError("SeedVR2 Adaptive Settings: expected a nonempty floating-point [B,H,W,3 or 4] IMAGE tensor.")
        if face_detection not in ("Auto","OpenCV Haar","YuNet (Local)","Disabled"):
            raise ValueError("SeedVR2 Adaptive Settings: invalid face_detection option.")
        detector = FaceDetector(face_detection,getattr(folder_paths,"models_dir",None))
        frames = []
        for frame in image:
            throw_exception_if_processing_interrupted()
            frames.append(analyze_frame(frame,detector,throw_exception_if_processing_interrupted))
        result = plan(frames,preset=preset,scene_type=scene_type,resolution_mode=resolution_mode,
                      target_resolution=target_resolution,min_upscale_factor=min_upscale_factor,
                      max_upscale_factor=max_upscale_factor,max_resolution_limit=max_resolution_limit,
                      protect_small_faces=protect_small_faces,vae_profile=vae_profile,
                      custom_upscale_factor=custom_upscale_factor,custom_input_noise_scale=custom_input_noise_scale,
                      custom_latent_noise_scale=custom_latent_noise_scale,custom_color_correction=custom_color_correction,
                      encode_tiled=encode_tiled,encode_tile_size=encode_tile_size,encode_tile_overlap=encode_tile_overlap,
                      decode_tiled=decode_tiled,decode_tile_size=decode_tile_size,decode_tile_overlap=decode_tile_overlap,
                      batch_size=batch_size)
        report = _render_report(frames,result,preset,scene_type,resolution_mode,vae_profile,batch_size,protect_small_faces)
        return {"ui": {"analysis": [report]}, "result": (
            image,result.resolution,result.max_resolution,result.input_noise,result.latent_noise,result.color,int(batch_size),
            *result.tiles,result.scale,report,result.width,result.height,result.native_color)}

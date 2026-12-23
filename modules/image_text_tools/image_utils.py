"""ComfyUI tensor and Pillow image helpers."""
import json
import math
import logging
import time
import re
from pathlib import Path
import uuid

import numpy as np
import torch
from PIL import Image, ImageOps, PngImagePlugin
import folder_paths

RESIZE_MODES = ['Original', 'Scale', 'Divide', 'Multiply', 'Longest Side', 'Shortest Side', 'Fit Resolution', 'Exact Resolution']
FILTERS = {name: getattr(Image.Resampling, name.upper()) for name in ('Nearest', 'Bilinear', 'Bicubic', 'Lanczos')}
FORMATS = {'png': 'PNG', 'jpeg': 'JPEG', 'webp': 'WEBP'}


def dimensions(w, h, mode, factor, tw, th, keep, multiple):
    if mode == 'Original':
        return w, h
    if not math.isfinite(factor) or factor <= 0 or multiple < 1:
        raise ValueError('Image and Text Tools: resize factor and alignment must be positive.')
    if mode in ('Scale', 'Multiply', 'Divide'):
        scale = 1 / factor if mode == 'Divide' else factor
        nw, nh = w * scale, h * scale
    elif mode in ('Longest Side', 'Shortest Side'):
        if tw <= 0:
            raise ValueError('Image and Text Tools: target_width must be positive for side-based resize.')
        scale = tw / (max(w, h) if mode == 'Longest Side' else min(w, h))
        nw, nh = w * scale, h * scale
    elif mode in ('Fit Resolution', 'Exact Resolution'):
        if tw <= 0 or th <= 0:
            raise ValueError('Image and Text Tools: enter positive target dimensions.')
        if mode == 'Fit Resolution' or keep:
            scale = min(tw / w, th / h)
            nw, nh = w * scale, h * scale
        else:
            nw, nh = tw, th
    else:
        raise ValueError(f'Unknown resize mode {mode}')
    if mode == 'Fit Resolution' or (mode == 'Exact Resolution' and keep):
        if min(tw, th) < multiple:
            raise ValueError('Image and Text Tools: target resolution is smaller than alignment.')
        nw, nh = min(tw // multiple * multiple, max(multiple, round(nw / multiple) * multiple)), min(th // multiple * multiple, max(multiple, round(nh / multiple) * multiple))
    else:
        nw, nh = max(multiple, round(nw / multiple) * multiple), max(multiple, round(nh / multiple) * multiple)
    if max(nw, nh) > 32768 or nw * nh > 100_000_000:
        raise ValueError(f'Image and Text Tools: resized image too large: {nw} x {nh}')
    return int(nw), int(nh)


def tensor_image(pil):
    return torch.from_numpy(np.array(pil.convert('RGB'), dtype=np.float32) / 255.0).unsqueeze(0)


def tensor_mask(pil):
    if 'A' in pil.getbands():
        data = 1.0 - np.array(pil.getchannel('A'), dtype=np.float32) / 255.0
        return torch.from_numpy(data).unsqueeze(0)
    return torch.zeros((1, pil.height, pil.width), dtype=torch.float32)


def load_one(path, mode, factor, tw, th, keep, multiple, interpolation):
    with Image.open(path) as source:
        if max(source.size) > 32768 or source.width * source.height > 100_000_000:
            raise ValueError(f"Image and Text Tools: source image too large: {source.size}")
        # First frame/page only, with orientation applied before resize.
        original = ImageOps.exif_transpose(source)
        if 'A' in original.getbands() or 'transparency' in original.info:
            original = original.convert('RGBA')
        else:
            original = original.convert('RGB')
        size = dimensions(*original.size, mode, factor, tw, th, keep, multiple)
        orig_image, orig_mask = tensor_image(original), tensor_mask(original)
        if size == original.size:
            return orig_image, orig_mask, orig_image, orig_mask, *size
        resized = original.resize(size, FILTERS[interpolation])
        return tensor_image(resized), tensor_mask(resized), orig_image, orig_mask, *size


def flatten_images(values):
    result = []
    for batch in values or []:
        if not isinstance(batch, torch.Tensor) or batch.ndim != 4 or batch.shape[-1] not in (3, 4) or not batch.shape[0] or not batch.shape[1] or not batch.shape[2]:
            raise ValueError('Image and Text Tools: expected IMAGE tensor [B,H,W,3 or 4].')
        result.extend(batch[i] for i in range(batch.shape[0]))
    return result


def flatten_masks(values):
    result = []
    for batch in values or []:
        if not isinstance(batch, torch.Tensor) or batch.ndim not in (2, 3):
            raise ValueError('Image and Text Tools: expected MASK tensor [B,H,W].')
        if batch.ndim == 2:
            batch = batch.unsqueeze(0)
        result.extend(batch[i] for i in range(batch.shape[0]))
    return result


def to_pil(tensor, mask=None):
    arr = np.rint(tensor.detach().to(device='cpu', dtype=torch.float32).clamp(0, 1).numpy() * 255).astype(np.uint8)
    pil = Image.fromarray(arr)
    if mask is not None:
        if tuple(mask.shape) != (pil.height, pil.width):
            raise ValueError('Image and Text Tools: alpha_mask dimensions must match the image.')
        alpha = np.rint((1 - mask.detach().to(device='cpu', dtype=torch.float32).clamp(0, 1).numpy()) * 255).astype(np.uint8)
        pil.putalpha(Image.fromarray(alpha))
    return pil


def write_image(path, pil, extension, quality, dpi, optimize, lossless, embed, prompt, extra):
    options = {}
    if extension in ('png', 'jpeg'):
        options['dpi'] = (dpi, dpi)
    if extension == 'png':
        options['optimize'] = optimize
        if embed:
            info = PngImagePlugin.PngInfo()
            if prompt is not None:
                info.add_text('prompt', json.dumps(prompt, ensure_ascii=False))
            if isinstance(extra, dict):
                for k, v in extra.items():
                    info.add_text(str(k), json.dumps(v, ensure_ascii=False))
            options['pnginfo'] = info
    elif extension == 'jpeg':
        options.update(quality=quality, optimize=optimize, subsampling=0)
        if pil.mode == 'RGBA':
            bg = Image.new('RGB', pil.size, 'white')
            bg.paste(pil, mask=pil.getchannel('A'))
            pil = bg
        else:
            pil = pil.convert('RGB')
    elif extension == 'webp':
        options.update(quality=quality, lossless=lossless, method=6 if optimize else 4)
    pil.save(path, format=FORMATS[extension], **options)


_last_cleanup = 0

def preview(pil):
    base = Path(folder_paths.get_temp_directory()).resolve()
    root = base / 'image_text_tools'
    if root.resolve() != root:
        raise PermissionError('Linked preview directory refused')
    root.mkdir(parents=True, exist_ok=True)
    if root.resolve() != root:
        raise PermissionError('Linked preview directory refused')
    # Only remove our UUID previews older than seven days, at most once per hour.
    global _last_cleanup
    now = time.time()
    if now - _last_cleanup > 3600:
        _last_cleanup = now
        for old in root.iterdir():
            try:
                if re.fullmatch(r'[0-9a-f]{32}\.png', old.name) and not old.is_symlink() and old.is_file() and now - old.stat().st_mtime > 7 * 86400:
                    old.unlink()
            except OSError:
                logging.getLogger(__name__).warning('Could not clean preview %s', old)

    name = uuid.uuid4().hex + '.png'
    p = pil.copy()
    p.thumbnail((768, 768), Image.Resampling.LANCZOS)
    with (root / name).open('xb') as out:
        p.save(out, format='PNG')
    return {'filename': name, 'subfolder': 'image_text_tools', 'type': 'temp'}

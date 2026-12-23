"""Latent creativity, adapted from Martin Rizzo's MIT-licensed Z-Image Power Nodes.
See THIRD_PARTY_NOTICES.txt; source: nodes/core/zsampler_turbo_corehelp.py, scramble_tensor.
Vic extension: controlled blend and numerical/device guards.
"""
import torch
import torch.nn.functional as F

UINT64 = (1 << 64) - 1
CREATIVITY = {
    'off': (0, 0.0),
    'scrambled': (0, 1.0),
    'refined (1-step)': (1, 1.0),
    'refined (2-steps)': (2, 1.0),
    'controlled (1-step)': (1, 0.5),
}


def scramble_counts(seed):
    if seed % 10 == 0:
        return (-2, -2, -2, -2)
    return (2, -1, 2, -1) if seed % 2 == 0 else (1, 0, 1, 0)


def _match_stats(value, source):
    dims = (-2, -1)
    mean = source.mean(dims, keepdim=True)
    std = source.std(dims, keepdim=True, unbiased=False)
    target_std = value.std(dims, keepdim=True, unbiased=False)
    matched = (value - value.mean(dims, keepdim=True)) * (std / target_std.clamp_min(1e-6)) + mean
    return torch.where(target_std > 1e-6, matched, source)


def scramble_latent(x, seed, amount=1.0):
    """Sum resized anchored fragments; match per-channel spatial moments.

    Use a local CPU RNG for crop geometry regardless of tensor device. The
    same geometry is shared across a batch, including repeated batch indices.
    """
    if x.ndim != 4:
        raise ValueError('Creativity requires a 4D image latent')
    if not 0 <= amount <= 1:
        raise ValueError('Creativity amount must be in [0, 1]')
    if amount == 0 or min(x.shape[-2:]) < 2:
        return x
    if not torch.isfinite(x).all():
        raise ValueError("Creativity requires finite latent values")
    work = x.float() if x.dtype in (torch.float16, torch.bfloat16) else x
    h, w = work.shape[-2:]
    g = torch.Generator(device='cpu').manual_seed((seed + 16) & UINT64)
    merged = torch.zeros_like(work)
    for anchor, count in enumerate(scramble_counts(seed)):
        for _ in range(abs(count)):
            ratio = .5 + .25 * torch.rand(1, generator=g, device="cpu").item()
            fh, fw = max(1, int(h * ratio)), max(1, int(w * ratio))
            if anchor in (0, 2):
                top = torch.randint(h - fh + 1, (1,), generator=g, device="cpu").item()
                left = 0 if anchor == 0 else w - fw
            else:
                left = torch.randint(w - fw + 1, (1,), generator=g, device="cpu").item()
                top = 0 if anchor == 1 else h - fh
            fragment = work[..., top:top+fh, left:left+fw]
            if count < 0:
                if torch.rand(1, generator=g, device="cpu").item() > .5:
                    fragment = fragment.flip((-1,))
                if torch.rand(1, generator=g, device="cpu").item() > .5:
                    fragment = fragment.flip((-2,))
            merged.add_(F.interpolate(fragment, size=(h,w), mode='bilinear', align_corners=False))
    merged = _match_stats(merged, work)
    if amount < 1:
        merged = _match_stats(torch.lerp(work, merged, amount), work)
    result = merged.to(x.dtype)
    if not torch.isfinite(result).all():
        raise ValueError("Creativity produced nonfinite latent values")
    return result

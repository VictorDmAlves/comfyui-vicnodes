"""Z-Image schedules. Bravo data and midpoint extension adapted from Martin Rizzo.
Copyright (c) 2026 Martin Rizzo (MIT); see THIRD_PARTY_NOTICES.txt.
"""
import math

# Source: Z-Image Power Nodes, nodes/core/zsampler_turbo_core.py.
BRAVO = {
    3: ((.991,.920),(.942,0),(.710,0)),
    4: ((.991,.920),(.935,.789,0),(.710,0)),
    5: ((.991,.920),(.935,.789,0),(.658,.302,0)),
    6: ((.991,.920),(.935,.770,.690,0),(.658,.302,0)),
    7: ((.991,.920),(.935,.900,.875,.800,0),(.658,.302,0)),
    8: ((.991,.920),(.935,.900,.875,.820,.750,0),(.658,.302,0)),
    9: ((.991,.920),(.935,.900,.875,.820,.750,0),(.658,.4556,.200,0)),
}
MODES = ("Bravo Reference", "Native Reference", "Adaptive Refinement", "Stage Weighted", "Smooth Warp")
PRESETS = {
    "Fast": dict(steps=6,cfg=1.,sampler_name="euler",scheduler="simple",denoise=1.,mode="Bravo Reference"),
    "Balanced": dict(steps=9,cfg=1.,sampler_name="euler",scheduler="simple",denoise=1.,mode="Bravo Reference"),
    "Quality": dict(steps=10,cfg=1.,sampler_name="euler",scheduler="simple",denoise=1.,mode="Bravo Reference"),
    "Refinement": dict(steps=8,cfg=1.,sampler_name="euler",scheduler="simple",denoise=.30,mode="Adaptive Refinement"),
}

def insert_midpoints(seq, count):
    seq = list(seq)
    while count > 0:
        out = [seq[0]]
        for a,b in zip(seq,seq[1:]):
            if count:
                out.append((a+b)/2)
                count -= 1
            out.append(b)
        seq = out
    return seq

def bravo_schedule(steps):
    if not 3 <= steps <= 20:
        raise ValueError("Bravo supports 3 to 20 steps")
    a,b,c = map(list, BRAVO[min(steps,9)])
    extra = max(0,steps-9)
    detail = int(.4+.6*extra)
    return a,insert_midpoints(b,detail),insert_midpoints(c,extra-detail)

def clip_schedule(seq, upper):
    if len(seq)<2 or upper <= seq[-1]:
        return []
    if upper >= seq[0]:
        return list(seq)
    return [upper]+[v for v in seq if v<upper]

def bravo_plan(steps, denoise, *, schedule=None):
    """(stage ID, descending sigmas, default initial-noise flag)."""
    if denoise <= 0:
        return []
    a,b,c = bravo_schedule(steps) if schedule is None else schedule
    if denoise >= .999:
        return [(1,a,True),(2,b,False),(3,c,True)]
    upper = math.sqrt(denoise)
    x,y,z = [clip_schedule(s,upper) for s in (a,b,c)]
    # Original partial-denoise strategy merges the first two stages.
    main = ([v for v in x if v>y[0]]+y) if x and y else (x or y)
    plan = [(1,main,True)] if main else []
    if z:
        plan.append((3,z,not plan or upper>=c[0]))
    return plan

def interpolate_curve(seq, t):
    """Piecewise-linear interpolation in normalized step time."""
    if t <= 0: return seq[0]
    if t >= 1: return seq[-1]
    u=t*(len(seq)-1)
    i=min(len(seq)-2,int(u))
    f=u-i
    return seq[i]*(1-f)+seq[i+1]*f


def smart_schedule(steps, mode, sigma_strength=1., refinement_bias=0.):
    """Modify only the internal stage schedules, preserving Bravo endpoints.

    Stage Weighted transfers integer steps between details and refinement.
    Smooth Warp keeps the allocation and remaps normalized time in each stage.
    Strength zero is a strict reference bypass in both modes.
    """
    if mode not in ("Stage Weighted", "Smooth Warp"):
        raise ValueError(f"Unknown smart mode: {mode}")
    if not math.isfinite(sigma_strength) or not 0 <= sigma_strength <= 1:
        raise ValueError("sigma_strength must be between 0 and 1")
    if not math.isfinite(refinement_bias) or not -1 <= refinement_bias <= 1:
        raise ValueError("refinement_bias must be between -1 and 1")
    a,b,c=bravo_schedule(steps)
    if sigma_strength==0:
        return a,b,c
    if mode=="Stage Weighted":
        nd,nr=len(b)-1,len(c)-1
        bias=sigma_strength*refinement_bias
        capacity=(nd-1) if bias>=0 else (nr-1)
        # Round halves away from zero; keep at least one step per stage.
        moved=int(math.floor(abs(bias)*capacity+.5))
        if moved==0:
            return a,b,c
        moved=moved if bias>=0 else -moved
        def resize(seq,n):
            return [interpolate_curve(seq,i/n) for i in range(n+1)]
        return a,resize(b,nd-moved),resize(c,nr+moved)
    # A modest default warp at neutral bias. Positive bias increases sampling
    # density at low sigmas; negative bias moves it toward high sigmas.
    exponent=2**(-.35-refinement_bias*.65)
    def warp(seq):
        n=len(seq)-1
        return [seq[0]]+[
            (1-sigma_strength)*seq[i]+sigma_strength*interpolate_curve(seq,(i/n)**exponent)
            for i in range(1,n)
        ]+[seq[-1]]
    return a,warp(b),warp(c)


def adaptive_schedule(steps, denoise, sigma_strength=1., refinement_bias=0., *, upper=None):
    """Single descending segment with exact endpoints and bounded time warp.

    Strength zero is linear; positive bias concentrates evaluations at low sigma.
    The Bravo refinement shape is normalized, not extrapolated above its start.
    """
    if steps < 1:
        raise ValueError("Adaptive segment needs at least one step")
    if not math.isfinite(denoise) or not 0 <= denoise <= 1:
        raise ValueError("denoise must be between 0 and 1")
    if not math.isfinite(sigma_strength) or not 0 <= sigma_strength <= 1:
        raise ValueError("sigma_strength must be between 0 and 1")
    if not math.isfinite(refinement_bias) or not -1 <= refinement_bias <= 1:
        raise ValueError("refinement_bias must be between -1 and 1")
    if denoise == 0:
        return []
    limit = min(.991, math.sqrt(denoise))
    upper = limit if upper is None else upper
    if not math.isfinite(upper) or not 0 < upper <= limit:
        raise ValueError("Adaptive start sigma exceeds denoise limit")
    anchors = [1., .4556/.658, .200/.658, 0.]
    exponent = 2**(-.35-.65*refinement_bias)
    result = [upper]
    for i in range(1, steps):
        t = i/steps
        ref = interpolate_curve(anchors, t**exponent)
        result.append(upper*((1-sigma_strength)*(1-t)+sigma_strength*ref))
    return result+[0.]


def adaptive_plan(steps, denoise, sigma_strength=1., refinement_bias=0.,
                  *, add_noise=True, noise_reinjection=1.):
    """Exact evaluation budget, clean intermediate latent, bounded fresh noise.

    At 8 steps/strength 1/bias 0: 6 recovery + 2 micro-refinement steps.
    Small strengths may round to zero refinement steps. No additional model
    evaluations or Bravo calibration. The second-stage sigma is capped at .25.
    """
    if not 3 <= steps <= 20:
        raise ValueError("Adaptive supports 3 to 20 steps")
    if not math.isfinite(noise_reinjection) or not 0 <= noise_reinjection <= 2:
        raise ValueError("noise_reinjection must be between 0 and 2")
    base = adaptive_schedule(steps, denoise, sigma_strength, refinement_bias)
    if not base:
        return []
    extra = 0
    if add_noise and noise_reinjection > 0:
        share = (.25 + .125*refinement_bias)*sigma_strength
        extra = min(steps-2, int(math.floor(steps*share+.5)))
    if extra <= 0:
        return [("recovery", base)]
    # A smaller, denoise-linked starting sigma limits the second perturbation.
    secondary = min(.25, base[0]*.35*sigma_strength)
    recovery = adaptive_schedule(steps-extra, denoise, sigma_strength, refinement_bias)
    detail = adaptive_schedule(extra, denoise, sigma_strength, refinement_bias, upper=secondary)
    return [("recovery", recovery), ("micro-refinement", detail)]

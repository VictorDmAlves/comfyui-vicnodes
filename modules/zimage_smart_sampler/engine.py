"""VicNodes sampling engine based on the three-stage design of Martin Rizzo.
Copyright (c) 2026 Martin Rizzo (MIT). See THIRD_PARTY_NOTICES.txt and README for adaptations.
"""
import logging
import math
import numbers
import inspect
import comfy.model_management
import torch
import comfy.sample
import comfy.samplers
import comfy.utils
import comfy.sampler_helpers
import latent_preview
from .schedules import bravo_plan, adaptive_plan, bravo_schedule, smart_schedule, MODES

from .creativity import CREATIVITY, scramble_latent

LOG = logging.getLogger("VicNodes.ZImageSmartSampler")
UINT64 = (1<<64)-1

def validate_indices(indices, count):
    if indices is None or len(indices) == 0:
        return None
    if len(indices) != count:
        raise ValueError("Invalid LATENT batch_index length")
    result = []
    for i in indices:
        if isinstance(i, torch.Tensor) and i.ndim == 0:
            i = i.item()
        if isinstance(i, bool) or not isinstance(i, numbers.Integral) or i < 0:
            raise ValueError("LATENT batch_index must contain nonnegative integers")
        result.append(int(i))
    # Bound sequential RNG work without changing ordinary index sequences.
    if max(result) > max(65535, count * 64):
        raise ValueError("LATENT batch_index exceeds the supported sequential noise range")
    return result


def bounded(name, value, low, high, integer=False):
    if isinstance(value, bool) or not isinstance(value, numbers.Real) or not math.isfinite(value) or not low <= value <= high or (integer and not isinstance(value, numbers.Integral)):
        raise ValueError(f"{name} must be {'an integer' if integer else 'a number'} in [{low}, {high}]")


def fix_channels(model, x, latent):
    fn = comfy.sample.fix_empty_latent_channels
    params = inspect.signature(fn).parameters
    kwargs = {k: latent[k] for k in ("downscale_ratio_spacial", "downscale_ratio_temporal") if k in params and k in latent}
    return fn(model, x, **kwargs)


def output_latent(latent, x):
    result = latent.copy()
    result["samples"] = x
    result.pop("downscale_ratio_spacial", None)
    result.pop("downscale_ratio_temporal", None)
    return result


def blend_mask(result, source, mask):
    m = comfy.sampler_helpers.prepare_mask(mask, source.shape, result.device)
    if m is None:
        return result
    return result * m.to(device=result.device) + source.to(device=result.device) * (1 - m.to(device=result.device))


def noise_for(samples, seed, batch_index=None, *, reference=False):
    # Bravo uses upstream global CPU/CUDA RNG seeding; other modes isolate RNG.
    # Generate in the latent dtype and preserve repeated batch indices.
    g = torch.manual_seed(seed & UINT64) if reference else torch.Generator(device="cpu").manual_seed(seed & UINT64)
    def draw(shape):
        return torch.randn(shape, dtype=samples.dtype, layout=samples.layout, device="cpu", generator=g)
    if batch_index is None or len(batch_index)==0:
        return draw(samples.shape)
    indices=validate_indices(batch_index, samples.shape[0])
    if len(indices)!=samples.shape[0] or min(indices)<0:
        raise ValueError("Invalid LATENT batch_index")
    unique=set(indices); values={}
    for i in range(max(indices)+1):
        if i % 64 == 0:
            comfy.model_management.throw_exception_if_processing_interrupted()
        n=draw((1,*samples.shape[1:]))
        if i in unique: values[i]=n
    return torch.cat([values[i] for i in indices],dim=0)

def validate_sigmas(sigmas):
    if not isinstance(sigmas,torch.Tensor):
        sigmas=torch.tensor(sigmas,dtype=torch.float32)
    sigmas=sigmas.detach().to(device="cpu",dtype=torch.float32)
    if sigmas.ndim!=1 or sigmas.numel()<2 or not torch.isfinite(sigmas).all() or (sigmas<0).any() or (sigmas[1:]>=sigmas[:-1]).any():
        raise ValueError("SIGMAS must be a finite, nonnegative, strictly descending 1D tensor with at least two values.")
    return sigmas

def sample(model, positive, negative, latent, *, seed, steps, cfg, sampler_name,
           scheduler, denoise, mode, sigma_strength, refinement_bias,
           noise_reinjection, intensity, intensity_bias, add_noise, sampler=None, sigmas=None,
           initial_sample_size="full_size", turbo_creativity="off"):
    bounded("seed", seed, 0, UINT64, integer=True)
    bounded("cfg", cfg, 0, 30)
    if not isinstance(add_noise, bool):
        raise ValueError("add_noise must be boolean")
    if sigmas is None:
        if mode not in MODES:
            raise ValueError(f"Unknown sampling mode: {mode}")
        bounded("denoise", denoise, 0, 1)
        if denoise != 0:
            bounded("steps", steps, 3, 20, integer=True)
            if mode != "Native Reference":
                bounded("noise_reinjection", noise_reinjection, 0, 2)
            if mode in ("Stage Weighted", "Smooth Warp") or (mode == "Adaptive Refinement" and denoise < .999):
                bounded("sigma_strength", sigma_strength, 0, 1)
                bounded("refinement_bias", refinement_bias, -1, 1)
            if mode in ("Bravo Reference", "Stage Weighted", "Smooth Warp") or (mode == "Adaptive Refinement" and denoise >= .999):
                bounded("intensity", intensity, -1, 1)
                bounded("intensity_bias", intensity_bias, -1, 1)
    if sigmas is not None or denoise != 0:
        x = latent["samples"]
        if not isinstance(x, torch.Tensor) or x.ndim != 4 or any(d == 0 for d in x.shape):
            raise ValueError("Z-Image Smart Sampler requires a nonempty 4D image latent")
        if add_noise:
            validate_indices(latent.get("batch_index"), x.shape[0])
    if turbo_creativity not in CREATIVITY:
        raise ValueError(f"Unknown turbo_creativity: {turbo_creativity}")
    if turbo_creativity != "off" and (sigmas is not None or mode in ("Native Reference", "Adaptive Refinement")):
        LOG.info("Turbo Creativity ignored by external SIGMAS / Native / Adaptive path.")
    if mode in ("Bravo Reference", "Stage Weighted", "Smooth Warp") and sigmas is None:
        return sample_bravo(model, positive, negative, latent, seed=seed, steps=steps, cfg=cfg,
                            sampler_name=sampler_name, denoise=denoise, noise_reinjection=noise_reinjection,
                            intensity=intensity, intensity_bias=intensity_bias, add_noise=add_noise,
                            sampler=sampler, initial_sample_size=initial_sample_size,
                            mode=mode, sigma_strength=sigma_strength, refinement_bias=refinement_bias,
                            turbo_creativity=turbo_creativity)
    if mode=="Adaptive Refinement" and sigmas is None:
        if denoise>=.999:
            LOG.info("Adaptive Refinement | full denoise: using Bravo Reference; intended for IMG2IMG.")
            return sample_bravo(model, positive, negative, latent, seed=seed, steps=steps, cfg=cfg,
                                sampler_name=sampler_name, denoise=denoise, noise_reinjection=noise_reinjection,
                                intensity=intensity, intensity_bias=intensity_bias, add_noise=add_noise,
                                sampler=sampler, initial_sample_size=initial_sample_size)
        return sample_adaptive(model, positive, negative, latent, seed=seed, steps=steps, cfg=cfg,
                               sampler_name=sampler_name, denoise=denoise, sigma_strength=sigma_strength,
                               refinement_bias=refinement_bias, noise_reinjection=noise_reinjection,
                               add_noise=add_noise, sampler=sampler)
    if denoise==0 and sigmas is None:
        return latent.copy()
    x=latent["samples"]
    if x.ndim!=4:
        raise ValueError("Z-Image Smart Sampler requires a 4D image latent [B,C,H,W].")
    x=fix_channels(model,x,latent)
    mask=latent.get("noise_mask"); indices=latent.get("batch_index")
    base_sampler=sampler if sampler is not None else comfy.samplers.sampler_object(sampler_name)
    neg=positive if negative is None else negative
    if sigmas is not None:
        plan=[(0,validate_sigmas(sigmas),True)]
        LOG.info("External SIGMAS override mode, steps and denoise; no extra stages.")
    elif mode=="Native Reference":
        native=comfy.samplers.KSampler(model,steps=steps,device=model.load_device,sampler=sampler_name,scheduler=scheduler,denoise=denoise,model_options=model.model_options)
        plan=[(0,validate_sigmas(native.sigmas),True)]
    else:
        raise ValueError(f"Unknown sampling mode: {mode}")
    if not plan:
        return latent.copy()
    schedule=plan[0][1]
    total=len(schedule)-1
    preview=latent_preview.prepare_callback(model,total)
    if not add_noise:
        noise=torch.zeros_like(x,device="cpu")
    else:
        noise=comfy.sample.prepare_noise(x,seed & UINT64,indices)
    x_out=comfy.sample.sample_custom(model,noise,cfg,base_sampler,schedule,positive,neg,x,
                 noise_mask=mask,callback=preview,disable_pbar=not comfy.utils.PROGRESS_BAR_ENABLED,seed=seed & UINT64)
    if mask is not None:
        x_out=blend_mask(x_out,x,mask)
    return output_latent(latent,x_out)


def sample_bravo(model, positive, negative, latent, *, seed, steps, cfg, sampler_name,
                 denoise, noise_reinjection, intensity, intensity_bias, add_noise,
                 sampler=None, initial_sample_size="full_size", mode="Bravo Reference",
                 sigma_strength=1., refinement_bias=0., turbo_creativity="off"):
    """Reference path follows the upstream Extended node with creativity off.

    Source: Martin Rizzo, Z-Image Power Nodes, MIT, zsampler_turbo_2.py,
    zsampler_turbo_core.py and zsampler_turbo_corehelp.py. See THIRD_PARTY_NOTICES.txt.
    Vic extensions: configurable CFG/sampler, explicit no-noise, refinement scale.
    """
    if denoise <= 0:
        return latent.copy()
    x=latent["samples"]
    if x.ndim != 4:
        raise ValueError("Z-Image Smart Sampler requires a 4D image latent [B,C,H,W].")
    if initial_sample_size not in ("full_size", "512px", "256px"):
        raise ValueError(f"Unknown initial_sample_size: {initial_sample_size}")
    mask=latent.get("noise_mask")
    indices=latent.get("batch_index")
    base_sampler=sampler if sampler is not None else comfy.samplers.sampler_object(sampler_name)
    # The upstream Extended node passes positive as both conditionings at CFG 1.
    neg=positive if cfg==1.0 or negative is None else negative
    raw_a,raw_b,raw_c=(bravo_schedule(steps) if mode=="Bravo Reference" else
                       smart_schedule(steps,mode,sigma_strength,refinement_bias))
    full=denoise>=.999
    upper=denoise**.5
    # Match the upstream test BEFORE merging/truncating stages 1 and 2.
    initial_stage_intact=full or upper>=raw_a[0]
    plan=[(stage,validate_sigmas(s),inject) for stage,s,inject in bravo_plan(steps,denoise,schedule=(raw_a,raw_b,raw_c))]
    if not plan:
        return latent.copy()
    bias_level=max(-6.,min(14.,max(0.,min(4.,(intensity+1)*4-1))+10*intensity_bias))
    calibrate=initial_stage_intact and bias_level!=0 and add_noise
    extra_steps, amount = CREATIVITY[turbo_creativity]
    creative = amount > 0 and full and mask is None and add_noise
    if amount > 0 and not creative:
        LOG.info("Turbo Creativity skipped: requires full denoise, no mask and add_noise=True.")
    if not creative:
        extra_steps = 0
    total=sum(len(s)-1 for _,s,_ in plan)+int(calibrate)+extra_steps
    preview=latent_preview.prepare_callback(model,total)
    offset=0

    def run(label,value,schedule,local_seed,*,inject,scale=1.,bias=0.,
            use_mask=True,batch_indices=indices,fix_empty=True,local_cfg=cfg):
        nonlocal offset
        if fix_empty:
            value=fix_channels(model,value,latent if use_mask else {})
        current_mask=mask if use_mask else None
        n=noise_for(value,local_seed,batch_indices,reference=True) if inject and scale!=0 else torch.zeros_like(value,device="cpu")
        if inject:
            if scale!=1.: n.mul_(scale)
            if isinstance(bias,torch.Tensor): n.add_(bias.to(device=n.device))
            elif bias!=0.: n.add_(bias)
        LOG.debug("%s | %s | seed=%s | sigma=%s | noise=%s | shape=%s",mode,label,local_seed & UINT64,
                 [round(v,6) for v in schedule.tolist()],inject and scale!=0,tuple(value.shape))
        def callback(step,x0,current,stage_steps):
            preview(offset+step,x0,current,total)
        result=comfy.sample.sample_custom(model,n,local_cfg,base_sampler,schedule,positive,neg,value,
                     noise_mask=current_mask,callback=callback,
                     disable_pbar=not comfy.utils.PROGRESS_BAR_ENABLED,seed=local_seed & UINT64)
        if current_mask is not None:
            result=blend_mask(result,value,current_mask)
        offset+=len(schedule)-1
        return result

    initial_bias=0.
    if calibrate:
        h,w=x.shape[-2:]
        if initial_sample_size!="full_size":
            h=w=int(initial_sample_size[:-2])//8
        # Upstream creates a CPU zero latent at the selected sample size, before
        # fixing empty latent channels. Very small full-size latents are kept.
        probe=torch.zeros((*x.shape[:-2],h,w),dtype=x.dtype,layout=x.layout,device="cpu") if min(h,w)>=8 else x
        probe=run("calibration",probe,validate_sigmas([1.,float(plan[0][1][0])]),seed,
                  inject=True,use_mask=False,batch_indices=None,local_cfg=1.)
        # Keep the latent dtype and PyTorch's default sample standard deviation.
        mean=probe.mean(dim=(2,3),keepdim=True)
        std=probe.std(dim=(2,3),keepdim=True)
        initial_bias=(mean/std).clamp(-.005,.005)*bias_level
        # Guard only degenerate probe tensors; the normal path matches upstream.
        initial_bias=torch.nan_to_num(initial_bias,nan=0.)
        del probe,mean,std
    LOG.info("%s v1.0.1 | steps=%s | allocation=%s | cfg=%s | denoise=%s | calibration=%s | size=%s | sampler=%s",
             mode,steps,[len(s)-1 for s in (raw_a,raw_b,raw_c)],cfg,denoise,calibrate,initial_sample_size,
             "external" if sampler is not None else sampler_name)
    for idx,(stage,schedule,inject) in enumerate(plan):
        local_seed=696969 if stage==3 else (seed+16 if stage==2 else seed)
        scale=(noise_reinjection if idx>0 else 1.) if stage==3 else 1.+.4*intensity
        stage_bias=0. if stage==3 else initial_bias
        if creative and stage == 1:
            # Scrambling must operate on a clean latent, not a residual-noise state.
            schedule = schedule.clone()
            schedule[-1] = 0.
        if creative and stage == 2:
            x = scramble_latent(x, seed, amount)
            LOG.info("Turbo Creativity | %s | blend=%s | extra_steps=%s", turbo_creativity, amount, extra_steps)
            for i in range(extra_steps):
                # First coherence evaluation at high sigma; second uses the
                # first Details interval, forced to zero as in upstream.
                coherence = validate_sigmas([.949,0.] if i==0 else [float(schedule[0]),0.])
                if i==0:
                    # Upstream full-frequency perturbation, generated with an
                    # isolated CPU generator to avoid a device-specific RNG.
                    x = x + noise_for(x,local_seed+1,indices,reference=False).to(x.device)*.8
                x = run("creativity/coherence", x, coherence, local_seed+i,
                        inject=True, scale=scale if i==0 else 1., bias=stage_bias)
            local_seed += extra_steps
            if extra_steps:
                scale = 1.
            inject = True
        x=run({1:"composition/merged",2:"details",3:"refinement"}[stage],x,schedule,local_seed,
              inject=add_noise and inject,scale=scale,bias=stage_bias,fix_empty=stage!=3)
    return output_latent(latent,x)


def sample_adaptive(model, positive, negative, latent, *, seed, steps, cfg, sampler_name,
                    denoise, sigma_strength, refinement_bias, noise_reinjection,
                    add_noise, sampler=None):
    """Partial-denoise image recovery followed by optional low-sigma re-noising."""
    plan = adaptive_plan(steps, denoise, sigma_strength, refinement_bias,
                         add_noise=add_noise, noise_reinjection=noise_reinjection)
    if not plan:
        return latent.copy()
    x = latent["samples"]
    if x.ndim != 4:
        raise ValueError("Z-Image Smart Sampler requires a 4D image latent [B,C,H,W].")
    x = fix_channels(model,x,latent)
    mask, indices = latent.get("noise_mask"), latent.get("batch_index")
    base_sampler = sampler if sampler is not None else comfy.samplers.sampler_object(sampler_name)
    neg = positive if negative is None else negative
    total = sum(len(s)-1 for _,s in plan)
    preview = latent_preview.prepare_callback(model,total)
    offset = 0
    LOG.info("Adaptive Refinement v1.0.1 | steps=%s | allocation=%s | denoise=%s | strength=%s | bias=%s | reinjection=%s",
             steps,[len(s)-1 for _,s in plan],denoise,sigma_strength,refinement_bias,noise_reinjection)
    for idx,(label,values) in enumerate(plan):
        schedule = validate_sigmas(values)
        local_seed = (seed + (696969 if idx else 0)) & UINT64
        scale = noise_reinjection if idx else 1.
        noise = noise_for(x,local_seed,indices) if add_noise else torch.zeros_like(x,device="cpu")
        if idx and scale != 1.:
            noise.mul_(scale)
        LOG.debug("Adaptive Refinement | %s | seed=%s | sigma=%s | noise_scale=%s | shape=%s",
                 label,local_seed,[round(v,6) for v in schedule.tolist()],scale if add_noise else 0.,tuple(x.shape))
        def callback(step,x0,current,stage_steps):
            preview(offset+step,x0,current,total)
        result = comfy.sample.sample_custom(model,noise,cfg,base_sampler,schedule,positive,neg,x,
                    noise_mask=mask,callback=callback,disable_pbar=not comfy.utils.PROGRESS_BAR_ENABLED,seed=local_seed)
        if mask is not None:
            result = blend_mask(result,x,mask)
        x = result
        offset += len(schedule)-1
    return output_latent(latent,x)

import comfy.samplers
from .schedules import MODES, PRESETS
from .engine import sample
from .creativity import CREATIVITY

class VicZImageSmartSampler:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {
            "model": ("MODEL",),
            "positive": ("CONDITIONING",),
            "negative": ("CONDITIONING",),
            "latent_image": ("LATENT",),
            "seed": ("INT", {"default":0,"min":0,"max":0xffffffffffffffff,"control_after_generate":True}),
            "preset": (list(PRESETS)+["Custom"],{"default":"Balanced","tooltip":"Fast 6, Balanced 9, Quality 10, Refinement 8 steps. Presets update the main controls; editing a preset-managed field selects Custom."}),
            "steps": ("INT",{"default":9,"min":3,"max":20,"tooltip":"Main sampling intervals. Calibration and optional creativity may add intervals; partial Bravo denoise may use fewer. External SIGMAS override this value."}),
            "cfg": ("FLOAT",{"default":1.,"min":0.,"max":30.,"step":.1,"tooltip":"CFG guidance; 1.0 is recommended for Z-Image Turbo."}),
            "sampler_name": (comfy.samplers.KSampler.SAMPLERS,{"default":"euler","tooltip":"Sampler used in every stage unless an external SAMPLER is connected."}),
            "scheduler": (comfy.samplers.KSampler.SCHEDULERS,{"default":"simple","tooltip":"Only used by Native Reference, unless SIGMAS overrides it."}),
            "denoise": ("FLOAT",{"default":1.,"min":0.,"max":1.,"step":.01,"tooltip":"Use 1.0 for TXT2IMG and partial denoise for an encoded image. Adaptive Refinement starts with 0.30; external SIGMAS override this control."}),
            "initial_sample_size": (["256px", "512px", "full_size"], {"default":"full_size", "tooltip":"Bravo noise calibration size; does not change output resolution."}),
            "mode": (list(MODES),{"default":"Bravo Reference","tooltip":"Bravo: three-stage reference. Native: ComfyUI schedule. Stage Weighted: step redistribution. Smooth Warp: sigma remapping. Adaptive: partial-denoise recovery and refinement."}),
            "sigma_strength": ("FLOAT",{"default":1.,"min":0.,"max":1.,"step":.05,"tooltip":"Smart mode strength: 0 restores Bravo schedules; Stage Weighted scales step transfer, Smooth Warp blends curves. Adaptive: 0 uses one linear segment; higher values enable shaped curves and optional low-sigma refinement. Ignored by Bravo and Native."}),
            "refinement_bias": ("FLOAT",{"default":0.,"min":-1.,"max":1.,"step":.05,"tooltip":"Stage Weighted: positive transfers steps to refinement, negative to details. Smooth Warp: positive shifts density toward lower sigmas, negative toward higher sigmas. Adaptive: positive favors low sigmas and more refinement steps."}),
            "noise_reinjection": ("FLOAT",{"default":1.,"min":0.,"max":2.,"step":.05,"tooltip":"Bravo and Adaptive inter-stage noise multiplier. Adaptive: 0 disables the extra stage."}),
            "intensity": ("FLOAT",{"default":0.,"min":-1.,"max":1.,"step":.05,"tooltip":"Bravo initial noise amplitude."}),
            "intensity_bias": ("FLOAT",{"default":0.,"min":-1.,"max":1.,"step":.05,"tooltip":"Bravo initial noise bias calibration."}),
            "add_noise": ("BOOLEAN",{"default":True,"tooltip":"Enable explicit initial noise and re-noising. Stochastic samplers may generate their own noise."}),
            "turbo_creativity": (list(CREATIVITY), {"default":"off", "tooltip":"Optional composition scrambling for full-denoise Bravo, Stage Weighted and Smooth Warp only. Refined adds coherence evaluations; Controlled blends the original and scrambled latent. Disabled for masks, no-noise and external SIGMAS."}),
        }, "optional":{"sampler":("SAMPLER",{"tooltip":"Overrides the sampler selector in every stage."}),"sigmas":("SIGMAS",{"tooltip":"Overrides internal mode, steps, scheduler and denoise; bypasses creativity."})}}
    RETURN_TYPES=("LATENT",)
    RETURN_NAMES=("LATENT",)
    FUNCTION="generate"
    CATEGORY="VicNodes/Z-Image Smart Sampler"
    DESCRIPTION="Z-Image Turbo three-stage Bravo sampling with Stage Weighted, Smooth Warp, native and two-stage adaptive IMG2IMG refinement paths and optional latent creativity."

    def generate(self, model, positive, negative, latent_image, seed, preset, steps, cfg,
                 sampler_name, scheduler, denoise, mode, sigma_strength, refinement_bias,
                 noise_reinjection, intensity, intensity_bias, add_noise, sampler=None, sigmas=None, initial_sample_size="full_size", turbo_creativity="off"):
        # Widgets are authoritative. Presets are front-end shortcuts, not hidden overrides.
        return (sample(model,positive,negative,latent_image,seed=seed,steps=steps,cfg=cfg,
                      sampler_name=sampler_name,scheduler=scheduler,denoise=denoise,mode=mode,
                      sigma_strength=sigma_strength,refinement_bias=refinement_bias,
                      noise_reinjection=noise_reinjection,intensity=intensity,intensity_bias=intensity_bias,
                      add_noise=add_noise,sampler=sampler,sigmas=sigmas,initial_sample_size=initial_sample_size,turbo_creativity=turbo_creativity),)

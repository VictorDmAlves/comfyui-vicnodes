"""Unified UI for native ComfyUI sampler factories; no sampling math is changed."""
import json
import math
from pathlib import Path

import comfy.samplers as samplers

SPECS = json.loads(Path(__file__).with_name("sampler_specs.json").read_text(encoding="utf-8"))


def sampler_names():
    return [name for name in SPECS if name in samplers.SAMPLER_NAMES]


def parameters(name, settings_json):
    try:
        bank = json.loads(settings_json or "{}")
    except (TypeError, ValueError) as exc:
        raise ValueError("Unified Sampler Selector: invalid settings JSON") from exc
    if not isinstance(bank, dict):
        raise ValueError("Unified Sampler Selector: settings must be a JSON object")
    saved = bank.get(name, {})
    if not isinstance(saved, dict):
        raise ValueError(f"Invalid settings for {name}")
    result = {}
    for field in SPECS.get(name, {}).get("fields", []):
        key, kind = field["name"], field["kind"]
        value = saved.get(key, field["default"])
        if kind == "combo":
            valid = value in field["values"]
        elif kind == "bool":
            valid = isinstance(value, bool)
        else:
            valid = (isinstance(value, (int, float)) and not isinstance(value, bool)
                     and math.isfinite(value) and field["min"] <= value <= field["max"]
                     and (kind != "int" or int(value) == value))
            if valid:
                value = int(value) if kind == "int" else float(value)
        if not valid:
            raise ValueError(f"Unified Sampler Selector: invalid {name}.{key}: {value!r}")
        result[key] = value
    if name in ("sa_solver", "sa_solver_pece") and result["sde_start_percent"] > result["sde_end_percent"]:
        raise ValueError("SA-Solver: sde_start_percent must not exceed sde_end_percent")
    return result


class VicUnifiedSamplerSelector:
    CATEGORY = "VicNodes/Sampling"
    RETURN_TYPES = ("SAMPLER",)
    RETURN_NAMES = ("SAMPLER",)
    FUNCTION = "select_sampler"
    DESCRIPTION = "Configure native custom samplers in one node. SA-Solver resolves the model during sampling."

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {
            "sampler_name": (sampler_names(), {"default": sampler_names()[0] if sampler_names() else "euler_ancestral"}),
            "settings_json": ("STRING", {"default": "{}", "multiline": False, "socketless": True}),
        }}

    def select_sampler(self, sampler_name, settings_json="{}"):
        if sampler_name not in sampler_names():
            raise ValueError(f"Unsupported custom sampler: {sampler_name}")
        spec = SPECS[sampler_name]
        kwargs = parameters(sampler_name, settings_json)
        if sampler_name == "sa_solver":
            return (deferred_sa_solver(kwargs),)
        # Lazy import prevents optional native factories from blocking VicNodes startup.
        from comfy_extras import nodes_custom_sampler
        factory = getattr(nodes_custom_sampler, spec["native"], None)
        if factory is None:
            raise RuntimeError(f"Native factory {spec['native']} is unavailable. Update ComfyUI.")
        return (native_sampler(factory, kwargs),)


def native_sampler(factory, kwargs):
    method = getattr(factory, "execute", None)
    result = method(**kwargs) if callable(method) else factory().get_sampler(**kwargs)
    outputs = getattr(result, "result", result)
    if isinstance(outputs, dict):
        outputs = outputs.get("result")
    if not isinstance(outputs, (list, tuple)) or len(outputs) != 1:
        raise RuntimeError(f"Unexpected output from native factory {factory.__name__}")
    return outputs[0]


def deferred_sa_solver(settings):
    # Use the actual model patcher supplied by ComfyUI at sampling time.
    # The native factory still creates tau_func and all sampler options.
    from comfy_extras.nodes_custom_sampler import SamplerSASolver
    config = dict(settings)

    def sample_sa_solver(model, x, sigmas, extra_args=None, callback=None, disable=False, **overrides):
        if len(sigmas) <= 1:
            return x
        patcher = model.inner_model.model_patcher
        native = native_sampler(SamplerSASolver, {**config, "model": patcher})
        return native.sampler_function(model, x, sigmas, extra_args=extra_args,
                                       callback=callback, disable=disable,
                                       **{**native.extra_options, **overrides})

    return samplers.KSAMPLER(sample_sa_solver, {}, {})

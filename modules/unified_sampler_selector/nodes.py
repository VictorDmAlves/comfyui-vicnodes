"""Unified UI for native ComfyUI sampler factories; no sampling math is changed."""
import json
import math
from pathlib import Path

import comfy.samplers as samplers

SPECS = json.loads(Path(__file__).with_name("sampler_specs.json").read_text(encoding="utf-8"))


def sampler_names():
    return [name for name in SPECS if name in samplers.SAMPLER_NAMES]


MAX_SETTINGS_LENGTH = 65536


def parameters(name, settings_json):
    if not isinstance(settings_json, str) or len(settings_json) > MAX_SETTINGS_LENGTH:
        raise ValueError("Unified Sampler Selector: invalid or oversized settings JSON")
    try:
        bank = json.loads(settings_json or "{}")
    except (TypeError, ValueError, RecursionError) as exc:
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
                     and field["min"] <= value <= field["max"] and math.isfinite(value)
                     and (kind != "int" or int(value) == value))
            if valid:
                value = int(value) if kind == "int" else float(value)
        if not valid:
            raise ValueError(f"Unified Sampler Selector: invalid {name}.{key}: {str(value)[:120]}")
        result[key] = value
    if name == "sa_solver" and result["sde_start_percent"] > result["sde_end_percent"]:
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

    @classmethod
    def VALIDATE_INPUTS(cls, sampler_name, settings_json="{}"):
        try:
            if sampler_name not in sampler_names():
                return "Unsupported custom sampler"
            parameters(sampler_name, settings_json)
            resolve_factory(sampler_name)
        except (ValueError, RuntimeError) as exc:
            return str(exc)
        return True

    def select_sampler(self, sampler_name, settings_json="{}"):
        if sampler_name not in sampler_names():
            raise ValueError(f"Unsupported custom sampler: {sampler_name}")
        kwargs = parameters(sampler_name, settings_json)
        factory = resolve_factory(sampler_name)
        if sampler_name == "sa_solver":
            return (deferred_sa_solver(kwargs, factory),)
        return (native_sampler(factory, kwargs),)


def resolve_factory(name):
    # Keep imports lazy so unavailable factories do not block module startup.
    try:
        from comfy_extras import nodes_custom_sampler
    except ImportError as exc:
        raise RuntimeError("Unified Sampler Selector: native sampler module unavailable") from exc
    factory_name = SPECS[name]["native"]
    factory = getattr(nodes_custom_sampler, factory_name, None)
    if factory is None or not any(callable(getattr(factory, method, None)) for method in ("execute", "get_sampler")):
        raise RuntimeError(f"Native factory {factory_name} is unavailable in this ComfyUI installation.")
    return factory


def native_sampler(factory, kwargs):
    method = getattr(factory, "execute", None)
    result = method(**kwargs) if callable(method) else factory().get_sampler(**kwargs)
    outputs = getattr(result, "result", result)
    if isinstance(outputs, dict):
        outputs = outputs.get("result")
    if not isinstance(outputs, (list, tuple)) or len(outputs) != 1:
        raise RuntimeError(f"Unexpected output from native factory {factory.__name__}")
    return outputs[0]


def deferred_sa_solver(settings, factory):
    # Use the actual model patcher supplied by ComfyUI at sampling time.
    # The native factory still creates tau_func and all sampler options.
    config = dict(settings)

    def sample_sa_solver(model, x, sigmas, extra_args=None, callback=None, disable=False, **overrides):
        if len(sigmas) <= 1:
            return x
        patcher = getattr(getattr(model, "inner_model", None), "model_patcher", None)
        if not callable(getattr(patcher, "get_model_object", None)):
            raise RuntimeError("Unified Sampler Selector: SA-Solver could not resolve the model patcher from the downstream guider.")
        native = native_sampler(factory, {**config, "model": patcher})
        return native.sampler_function(model, x, sigmas, extra_args=extra_args,
                                       callback=callback, disable=disable,
                                       **{**native.extra_options, **overrides})

    return samplers.KSAMPLER(sample_sa_solver, {}, {})

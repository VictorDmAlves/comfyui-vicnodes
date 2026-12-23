"""Unified Checkpoint Loader using only ComfyUI's native load operations.

The checkpoint supplies MODEL, CLIP and VAE by default. The built-in CLIP
(single/dual) and VAE loaders are only called when the user requests an override.
"""

import nodes


class UnifiedCheckpointLoader:
    """Native checkpoint loading with optional encoders/VAE and four LoRA slots."""

    RETURN_TYPES = ("MODEL", "CLIP", "VAE")
    RETURN_NAMES = ("MODEL", "CLIP", "VAE")
    FUNCTION = "load"
    CATEGORY = "VicNodes/Loaders"
    DESCRIPTION = (
        "Load a native checkpoint with its embedded CLIP and VAE by default. "
        "Optionally replace CLIP (Single or Dual) and/or VAE, then apply up to "
        "four LoRAs to MODEL and CLIP in slot order."
    )

    @classmethod
    def INPUT_TYPES(cls):
        checkpoint = nodes.CheckpointLoaderSimple.INPUT_TYPES()["required"]
        clip = nodes.CLIPLoader.INPUT_TYPES()
        dual_clip = nodes.DualCLIPLoader.INPUT_TYPES()
        vae = nodes.VAELoader.INPUT_TYPES()["required"]
        lora = nodes.LoraLoader.INPUT_TYPES()["required"]

        single_types = list(clip["required"]["type"][0])
        dual_types = list(dual_clip["required"]["type"][0])
        if "stable_diffusion" in single_types:
            single_types.remove("stable_diffusion")
            single_types.insert(0, "stable_diffusion")
        if "flux" in dual_types:
            dual_types.remove("flux")
            dual_types.insert(0, "flux")

        clip_device = clip.get("optional", {}).get("device")
        if clip_device is None:
            clip_device = dual_clip.get("optional", {}).get(
                "device", (["default", "cpu"], {"advanced": True})
            )

        # Including None ensures Checkpoint mode works without ANY separate
        # text-encoder or VAE files installed. An explicit override must select
        # a real file, checked during execution.
        clip_files = ["None"] + [
            x for x in clip["required"]["clip_name"][0] if x != "None"
        ]
        clip_files_2 = ["None"] + [
            x for x in dual_clip["required"]["clip_name2"][0] if x != "None"
        ]
        vae_files = ["None"] + [x for x in vae["vae_name"][0] if x != "None"]
        lora_files = ["None"] + [
            x for x in lora["lora_name"][0] if x != "None"
        ]

        required = {
            "ckpt_name": checkpoint["ckpt_name"],
            "clip_mode": (["Checkpoint", "Single", "Dual"], {
                "tooltip": "Keep the checkpoint CLIP or replace it with a Single/Dual native CLIP loader."
            }),
            "clip_name_1": (clip_files,),
            "clip_name_2": (clip_files_2,),
            "clip_type_single": (single_types,),
            "clip_type_dual": (dual_types,),
            "clip_device": clip_device,
            "vae_mode": (["Checkpoint", "External"], {
                "tooltip": "Use the VAE from the checkpoint or select an external VAE."
            }),
            "vae_name": (vae_files,),
        }
        strength = dict(lora["strength_model"][1])
        strength.setdefault("default", 1.0)
        strength.setdefault("step", 0.01)
        strength["tooltip"] = (
            "MODEL strength for this LoRA; use None or set both weights to 0 to skip."
        )
        for index in range(1, 5):
            suffix = f"{index:02d}"
            required[f"lora_{suffix}"] = (lora_files,)
            # Original key/position retained for existing Workflows.
            required[f"strength_{suffix}"] = ("FLOAT", dict(strength))

        # Optional only for backward compatibility with pre-v1.1.1 API
        # prompts. Widgets stay at the end, preserving Workflow positions.
        optional = {}
        clip_strength = dict(lora.get("strength_clip", lora["strength_model"])[1])
        clip_strength.setdefault("default", 1.0)
        clip_strength.setdefault("step", 0.01)
        clip_strength["tooltip"] = "CLIP strength for this LoRA (independent of MODEL)."
        for index in range(1, 5):
            optional[f"strength_clip_{index:02d}"] = ("FLOAT", dict(clip_strength))
        return {"required": required, "optional": optional}

    def __init__(self):
        # Per-slot native cache, identical to the existing Diffusion node.
        self._lora_loaders = [nodes.LoraLoader() for _ in range(4)]

    def load(
        self,
        ckpt_name,
        clip_mode="Checkpoint",
        clip_name_1="None",
        clip_name_2="None",
        clip_type_single="stable_diffusion",
        clip_type_dual="flux",
        clip_device="default",
        vae_mode="Checkpoint",
        vae_name="None",
        lora_01="None",
        strength_01=1.0,
        lora_02="None",
        strength_02=1.0,
        lora_03="None",
        strength_03=1.0,
        lora_04="None",
        strength_04=1.0,
        strength_clip_01=None,
        strength_clip_02=None,
        strength_clip_03=None,
        strength_clip_04=None,
    ):
        # Exact native CheckpointLoaderSimple behavior for the base MODEL,
        # embedded CLIP and embedded VAE; no custom model decoding.
        model, clip, vae = nodes.CheckpointLoaderSimple().load_checkpoint(ckpt_name)

        if clip_mode == "Single":
            if not clip_name_1 or clip_name_1 == "None":
                raise ValueError("Single CLIP override requires clip_name_1.")
            clip = nodes.CLIPLoader().load_clip(
                clip_name_1, clip_type_single, device=clip_device
            )[0]
        elif clip_mode == "Dual":
            if (not clip_name_1 or clip_name_1 == "None"
                    or not clip_name_2 or clip_name_2 == "None"):
                raise ValueError("Dual CLIP override requires both CLIP files.")
            clip = nodes.DualCLIPLoader().load_clip(
                clip_name_1, clip_name_2, clip_type_dual, device=clip_device
            )[0]
        elif clip_mode != "Checkpoint":
            raise ValueError(f"Unsupported CLIP mode: {clip_mode!r}")

        if vae_mode == "External":
            if not vae_name or vae_name == "None":
                raise ValueError("External VAE override requires vae_name.")
            vae = nodes.VAELoader().load_vae(vae_name)[0]
        elif vae_mode != "Checkpoint":
            raise ValueError(f"Unsupported VAE mode: {vae_mode!r}")

        slots = (
            (lora_01, strength_01, strength_clip_01),
            (lora_02, strength_02, strength_clip_02),
            (lora_03, strength_03, strength_clip_03),
            (lora_04, strength_04, strength_clip_04),
        )
        for loader, (name, model_strength, clip_strength) in zip(self._lora_loaders, slots):
            if not name or name == "None":
                continue
            model_amount = float(model_strength)
            clip_amount = model_amount if clip_strength is None else float(clip_strength)
            if model_amount == 0.0 and clip_amount == 0.0:
                continue
            model, clip = loader.load_lora(
                model, clip, name, model_amount, clip_amount
            )
        return (model, clip, vae)

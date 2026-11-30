"""Optional VAE-encoding variant of Load Multi Image.

The original LoadMultiImage class and its serialized workflow format are
intentionally untouched. This node has a distinct class identifier and output
schema. Its LATENT output uses the native ComfyUI VAEEncode implementation.
"""

from __future__ import annotations

import nodes
import torch

from .load_multi_image import (
    MAX_IMAGES,
    LoadMultiImage,
    _blank_pair,
    _is_selected,
    _load_one,
)


class LoadMultiImageVAE(LoadMultiImage):
    """Per-image IMAGE/MASK/LATENT outputs with one required VAE input."""

    CATEGORY = "VicNodes/Load Multi Image"
    FUNCTION = "load_images_vae"
    DESCRIPTION = (
        "Load independent IMAGE and MASK outputs, and encode each selected "
        "image into its own LATENT using the connected VAE."
    )
    RETURN_TYPES = tuple(t for _ in range(MAX_IMAGES)
                         for t in ("IMAGE", "MASK", "LATENT"))
    RETURN_NAMES = tuple(n for i in range(1, MAX_IMAGES + 1)
                         for n in (f"IMAGE {i}", f"MASK {i}", f"LATENT {i}"))

    @classmethod
    def INPUT_TYPES(cls):
        # Preserve the filename widget naming, choices, and default values of
        # the original loader; the only new input is the required VAE socket.
        inputs = super().INPUT_TYPES()
        return {"required": {"vae": ("VAE",), **inputs["required"]}}

    def load_images_vae(self, vae, **kwargs):
        if not _is_selected(kwargs.get("image_1")):
            raise ValueError("Load Multi Image Encoded: select an image in slot 1 first.")

        encoder = nodes.VAEEncode()
        loaded = {}
        result = []
        empty_positions = []
        reference_latent = None

        for i in range(1, MAX_IMAGES + 1):
            filename = kwargs.get(f"image_{i}", "(none)")
            if not _is_selected(filename):
                image, mask = _blank_pair()
                empty_positions.append(len(result) + 2)
                result.extend((image, mask, None))
                continue

            if filename not in loaded:
                image, mask = _load_one(filename)
                # Delegate the actual encoding and output structure to the
                # built-in VAE Encode node, rather than duplicating its logic.
                latent = encoder.encode(vae=vae, pixels=image)[0]
                loaded[filename] = (image, mask, latent)
            image, mask, latent = loaded[filename]
            if reference_latent is None:
                reference_latent = latent
            result.extend((image, mask, latent))

        if empty_positions:
            # A LATENT output cannot be None. Use the encoded first image as a
            # shape/dtype/device reference so this also works with newer VAEs
            # whose latent channel counts or dimensions differ from SDXL.
            # As with the original empty IMAGE/MASK ports, callers should not
            # connect outputs corresponding to unpopulated slots.
            blank = {"samples": torch.zeros_like(reference_latent["samples"])}
            for position in empty_positions:
                result[position] = blank

        return tuple(result)

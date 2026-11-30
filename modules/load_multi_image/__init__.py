"""Load Multi Image (v1.2.0) -- VicNodes module."""
from .load_multi_image import LoadMultiImage
from .load_multi_image_vae import LoadMultiImageVAE

NODE_CLASS_MAPPINGS = {
    "MultiImageLoaderV1": LoadMultiImage,
    "MultiImageLoaderVAEV1": LoadMultiImageVAE,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "MultiImageLoaderV1": "Load Multi Image",
    "MultiImageLoaderVAEV1": "Load Multi Image Encoded",
}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]

"""VicNodes Z-Image Smart Sampler integration (preserves the original node ID)."""
from .node import VicZImageSmartSampler

NODE_CLASS_MAPPINGS = {"VicZImageSmartSampler": VicZImageSmartSampler}
NODE_DISPLAY_NAME_MAPPINGS = {"VicZImageSmartSampler": "Z-Image Smart Sampler"}
__version__ = "1.0.1"
__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS", "__version__"]

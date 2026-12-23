"""Visual Compare v1.0.1 integration for VicNodes."""

from .visual_compare import VisualCompare

# Do not change this identifier: existing workflows use it.
NODE_CLASS_MAPPINGS = {
    "VicVisualCompare": VisualCompare,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "VicVisualCompare": "Visual Compare",
}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]

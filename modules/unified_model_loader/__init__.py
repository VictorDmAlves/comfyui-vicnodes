"""Unified Model Loader nodes for the VicNodes collection."""

from .unified_model_loader import UnifiedModelLoader
from .checkpoint_loader import UnifiedCheckpointLoader

NODE_CLASS_MAPPINGS = {
    "VicUnifiedModelLoader": UnifiedModelLoader,
    "VicUnifiedCheckpointLoader": UnifiedCheckpointLoader,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "VicUnifiedModelLoader": "Unified Model Loader (Diffusion)",
    "VicUnifiedCheckpointLoader": "Unified Model Loader (Checkpoint)",
}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]

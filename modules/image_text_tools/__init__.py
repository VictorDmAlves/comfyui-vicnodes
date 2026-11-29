from .nodes import NODE_CLASS_MAPPINGS, NODE_DISPLAY_NAME_MAPPINGS
from .file_utils import config

__version__ = '1.0.0'
__all__ = ['NODE_CLASS_MAPPINGS', 'NODE_DISPLAY_NAME_MAPPINGS']
# Generate the local policy when absent. A bad policy is reported when used, not at startup.
try:
    config()
except RuntimeError as exc:
    print(f'[Image and Text Tools] {exc}')

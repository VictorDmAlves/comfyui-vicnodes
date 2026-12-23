import logging
import uuid
from .caption_builder import DEFAULT_STATE, serialize

log = logging.getLogger('VicNodes.SpatialPrompt')

class VicIdeogram46SpatialPrompt:
    @classmethod
    def INPUT_TYPES(cls):
        return {'required': {
            'width': ('INT', {'default':1024,'min':16,'max':16384,'step':16}),
            'height': ('INT', {'default':1024,'min':16,'max':16384,'step':16}),
            'editor_state': ('STRING', {'default':DEFAULT_STATE,'multiline':False}),
        }, 'optional': {
            'global_prompt': ('STRING', {'forceInput':True}),
            'reference_image': ('IMAGE',),
        }}
    RETURN_TYPES = ('STRING',)
    RETURN_NAMES = ('prompt',)
    FUNCTION = 'build'
    CATEGORY = 'VicNodes/Ideogram 4.6 Spatial Prompt'
    DESCRIPTION = 'Build native Ideogram 4.6 TXT2IMG spatial captions. Reference image is editor-only.'

    def build(self, width, height, editor_state, global_prompt='', reference_image=None):
        prompt = serialize(editor_state, global_prompt)
        if min(width,height)<256 or max(width,height)>8192 or width*height>4096**2 or max(width,height)>6*min(width,height) or width%16 or height%16:
            log.warning('Canvas %sx%s is outside official Ideogram 4.6 resolution guidance; prompt is unchanged.',width,height)
        ui = {'spatial_size':[width,height], 'spatial_prompt':[prompt], 'spatial_external':[global_prompt], 'spatial_reference':[]}
        if reference_image is not None:
            try:
                import folder_paths
                import numpy as np
                from PIL import Image
                from pathlib import Path
                # Only the first frame; no conditioning or model changes.
                tensor = reference_image[0].detach()
                # Downsample before the device-to-CPU transfer to avoid creating
                # a full-resolution float32 copy of large reference images.
                if tensor.ndim != 3 or tensor.shape[-1] not in (1, 3, 4):
                    raise ValueError('Reference preview expects an HWC image with 1, 3, or 4 channels')
                height, width = tensor.shape[:2]
                if max(height, width) > 1024:
                    import torch.nn.functional as F
                    scale = 1024 / max(height, width)
                    size = (max(1, round(height * scale)), max(1, round(width * scale)))
                    tensor = F.interpolate(
                        tensor.permute(2, 0, 1).unsqueeze(0).float(),
                        size=size, mode='area'
                    ).squeeze(0).permute(1, 2, 0)
                tensor = tensor.cpu().float().clamp(0, 1)
                array = (tensor.numpy() * 255).round().astype(np.uint8)
                image = Image.fromarray(array[..., 0] if array.shape[-1] == 1 else array)
                image.thumbnail((1024, 1024))
                name = f'vic_spatial_{uuid.uuid4().hex}.jpg'
                image.convert('RGB').save(Path(folder_paths.get_temp_directory())/name,quality=85)
                ui['spatial_reference'] = [{'filename':name,'subfolder':'','type':'temp'}]
            except Exception:
                log.exception('Could not prepare editor reference preview')
        return {'ui':ui,'result':(prompt,)}

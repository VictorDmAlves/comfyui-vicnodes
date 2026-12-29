"""VicNodes ComfyUI V1 nodes; list-aware dataset export."""
from pathlib import Path
import hashlib
import logging
from comfy.model_management import throw_exception_if_processing_interrupted

from . import file_utils as f
from . import image_utils as im
from .any_switch import AnySwitch
from .display_any import DisplayAny
from .smart_photo_finish import SmartPhotoFinish
from .seedvr2_adaptive_settings import SeedVR2AdaptiveSettings
from .seedvr2_native_upscaler import SeedVR2NativeUpscaler

CATEGORY = 'VicNodes/Image and Text Tools'
LOG = logging.getLogger('VicNodes.ImageTextTools')
SORTS = ['Natural ASC', 'Natural DESC', 'Alphabetical ASC', 'Alphabetical DESC', 'Modified ASC', 'Modified DESC', 'None']
NAMING = ['Sequential', 'Original Filename', 'Prefix + Original', 'Original + Suffix', 'Custom Filename']
POLICIES = ['Rename', 'Skip', 'Overwrite', 'Error']


def s(default='', tip='', **kw):
    return ('STRING', {'default': default, 'tooltip': tip, **kw})


def b(default, tip):
    return ('BOOLEAN', {'default': default, 'tooltip': tip})


def i(default, minimum, maximum, tip):
    return ('INT', {'default': default, 'min': minimum, 'max': maximum, 'tooltip': tip})


def choice(options, default, tip):
    return (options, {'default': default, 'tooltip': tip})


def singleton(value, name, default=None):
    if value is None:
        return default
    if not isinstance(value, list) or len(value) != 1:
        raise ValueError(f'Image and Text Tools: {name} must have exactly one value.')
    return value[0]


def strings(values, label):
    # Some captioners return a list of strings inside a single STRING slot.
    out = []
    for value in values or []:
        if isinstance(value, (list, tuple)):
            out.extend(value)
        else:
            out.append(value)
    if not all(isinstance(x, str) for x in out):
        raise ValueError(f'Image and Text Tools: {label} must contain strings.')
    return out


class LoadImagesFromDirectory:
    CATEGORY = CATEGORY
    DESCRIPTION = 'Load mixed-size images as an ordered ComfyUI list. Resize for inference without losing the original image or filename.'
    RETURN_TYPES = ('IMAGE', 'MASK', 'IMAGE', 'STRING', 'STRING', 'INT', 'INT', 'INT', 'MASK')
    RETURN_NAMES = ('IMAGE', 'MASK', 'ORIGINAL_IMAGE', 'FILE_PATH', 'FILENAME', 'WIDTH', 'HEIGHT', 'COUNT', 'ORIGINAL_MASK')
    OUTPUT_IS_LIST = (True, True, True, True, True, True, True, False, True)
    FUNCTION = 'load'

    @classmethod
    def INPUT_TYPES(cls):
        return {'required': {
            'directory': s('', 'Absolute directory permitted by .config allowed_read_paths, or relative to ComfyUI input. Blank uses input.'),
            'image_load_cap': i(0, 0, 100000, 'Maximum images; zero means all.'),
            'start_index': i(0, 0, 100000, 'Zero-based offset after sorting.'),
            'sort_method': choice(SORTS, 'Natural ASC', 'Sort by natural filename order (1, 2, 10), alphabetical order, modification time, or filesystem order (None). ASC/DESC controls direction.'),
            'load_always': b(True, 'Reload on each execution; otherwise use file-stat cache signature.'),
            'include_subfolders': b(False, 'Scan nested directories. Duplicate stems may require Rename on export.'),
            'resize_mode': choice(im.RESIZE_MODES, 'Original', 'Resize each image independently. Original preserves dimensions; Scale/Multiply use a factor; Divide uses its reciprocal; side/fit/exact modes use target dimensions.'),
            'scale_factor': ('FLOAT', {'default': 2.0, 'min': 0.01, 'max': 100.0, 'step': 0.01, 'tooltip': 'Divide uses 1/factor; Scale and Multiply use factor.'}),
            'target_width': i(1024, 1, 32768, 'Width for Fit/Exact; side length for Longest/Shortest.'),
            'target_height': i(1024, 1, 32768, 'Height for Fit/Exact.'),
            'keep_aspect_ratio': b(True, 'Exact Resolution fits instead of stretching when enabled.'),
            'multiple_of': choice(['1', '8', '16', '32', '64'], '1', 'Round resized dimensions to this alignment; Original is unchanged.'),
            'interpolation': choice(list(im.FILTERS), 'Lanczos', 'Resize filter for image and mask.'),
        }}

    @classmethod
    def IS_CHANGED(cls, directory, image_load_cap, start_index, sort_method, load_always, include_subfolders, **kwargs):
        if load_always:
            return float('nan')
        root = f.directory(directory)
        files = f.discover(root, include_subfolders, sort_method, start_index, image_load_cap)
        digest = hashlib.sha256(f.CONFIG_PATH.read_bytes())
        for p in files:
            st = p.stat()
            digest.update(repr((str(p), st.st_size, st.st_mtime_ns)).encode('utf-8'))
        return digest.hexdigest()

    def load(self, directory, image_load_cap=0, start_index=0, sort_method='Natural ASC', load_always=True,
             include_subfolders=False, resize_mode='Original', scale_factor=2.0, target_width=1024,
             target_height=1024, keep_aspect_ratio=True, multiple_of=1, interpolation='Lanczos'):
        root = f.directory(directory)
        files = f.discover(root, include_subfolders, sort_method, start_index, image_load_cap)
        if not files:
            raise ValueError(f'Image and Text Tools: no supported images in selected range: {root}')
        images, masks, originals, paths, names, widths, heights, original_masks = ([] for _ in range(8))
        memory = 0
        warned = False
        for p in files:
            throw_exception_if_processing_interrupted()
            try:
                image, mask, original, original_mask, w, h = im.load_one(f.allowed(p), resize_mode, scale_factor, target_width, target_height, keep_aspect_ratio, int(multiple_of), interpolation)
            except Exception as e:
                raise RuntimeError(f'Image and Text Tools: failed to load {p}: {e}') from e
            memory += sum(t.numel() * t.element_size() for t in (original, original_mask))
            if image is not original:
                memory += sum(t.numel() * t.element_size() for t in (image, mask))
            if memory >= 2 * 1024**3 and not warned:
                LOG.warning("Loaded tensors exceed 2 GiB; consider smaller image_load_cap ranges.")
                warned = True
            images.append(image); masks.append(mask); originals.append(original); original_masks.append(original_mask)
            paths.append(str(p)); names.append(p.name); widths.append(w); heights.append(h)
        LOG.info('Loaded %d images from %s', len(files), root)
        return images, masks, originals, paths, names, widths, heights, len(files), original_masks


def naming_inputs(default):
    return {
        'output_path': s('', 'Absolute directory permitted by .config allowed_write_paths, or relative to ComfyUI output. Blank uses output; permitted subfolders are created.'),
        'naming_mode': choice(NAMING, default, 'Sequential (default) needs no filename input. Other modes require one filename per item.'),
        'filename_prefix': s('IMG', 'Prefix for Sequential or Prefix + Original. In Prefix + Original it is concatenated literally.'),
        'filename_delimiter': s('_', 'Separator before sequential number; use " (" and suffix ")" for IMG (1).'),
        'filename_suffix': s('', 'Literal suffix in Sequential or Original + Suffix mode.'),
        'number_padding': i(4, 1, 12, 'Minimum number of digits for Sequential; 4 produces 0001.'),
        'start_index': i(1, 0, 1000000000, 'First sequential index in each execution. Rename handles existing names; this is not a persistent counter.'),
    }


def image_inputs(embed_default):
    return {
        'image_format': choice(['png', 'jpeg', 'webp'], 'png', 'Output image format; JPEG uses .jpeg.'),
        'quality': i(100, 1, 100, 'JPEG and WebP quality.'),
        'dpi': i(300, 1, 2400, 'PNG and JPEG DPI metadata; does not change pixels.'),
        'optimize_image': b(True, 'Optimize PNG/JPEG or use slower WebP encoding.'),
        'lossless_webp': b(False, 'Use lossless WebP encoding.'),
        'embed_workflow': b(embed_default, 'Embed ComfyUI prompt and workflow metadata in PNG only.'),
        'show_previews': b(False, 'Display temporary thumbnails in the node, including for external paths.'),
    }


def optional_names():
    return {'filename': s('', 'Ignored in Sequential. Other modes require exactly one name per item; connect FILENAME directly from the loader. Custom Filename expects a stem without extension.', defaultInput=True)}


def hidden():
    return {'prompt': 'PROMPT', 'extra_pnginfo': 'EXTRA_PNGINFO'}


def options(kwargs, defaults):
    return {k: singleton(kwargs.get(k), k, v) for k, v in defaults.items()}


NAME_DEFAULTS = dict(output_path='', naming_mode='Sequential', filename_prefix='IMG', filename_delimiter='_', filename_suffix='', number_padding=4, start_index=1, existing_files='Rename')
IMAGE_DEFAULTS = dict(image_format='png', quality=100, dpi=300, optimize_image=True, lossless_webp=False, embed_workflow=True, show_previews=False)


def make_names(count, names, opts):
    mode = opts['naming_mode']
    if mode != 'Sequential':
        if len(names) != count:
            raise ValueError(f'Image and Text Tools: {count} items but {len(names)} filenames. Connect exactly one filename per item, or choose Sequential.')
        if any(not name.strip() for name in names):
            raise ValueError('Image and Text Tools: filename cannot be empty.')
    return [f.make_stem(mode, names[j] if mode != 'Sequential' else None, opts['filename_prefix'], opts['filename_suffix'], opts['filename_delimiter'], opts['number_padding'], opts['start_index'] + j) for j in range(count)]


def image_writer(pil, opts, prompt, extra):
    return lambda p: im.write_image(p, pil, opts['image_format'], opts['quality'], opts['dpi'], opts['optimize_image'], opts['lossless_webp'], opts['embed_workflow'], prompt, extra)


def caption_writer(text):
    return lambda p: p.write_text(text, encoding='utf-8', newline='')


def collect_images(images, alpha_mask):
    flat = im.flatten_images(images)
    masks = im.flatten_masks(alpha_mask)
    if masks and len(flat) != len(masks):
        raise ValueError(f'Image and Text Tools: {len(flat)} images but {len(masks)} alpha masks.')
    if masks and any(tuple(mask.shape) != tuple(image.shape[:2]) for image, mask in zip(flat, masks)):
        raise ValueError('Image and Text Tools: alpha_mask dimensions must match each image.')
    return flat, masks


def save_items(opts, stems, extensions, writer_for, protect_stems=False):
    saved = [[] for _ in extensions]
    previews = []
    renamed = 0
    with f.LOCK:
        root = f.directory(opts['output_path'], True)
        plans = f.plan_names(root, stems, extensions, opts['existing_files'], protect_stems)
        if opts.get("save_mode") == "Captions Only":
            from collections import Counter
            counts = Counter(p.stem.casefold() for p in root.iterdir() if p.is_file() and p.suffix.lower() in f.IMAGE_EXTENSIONS)
            for paths in plans:
                if paths and counts[paths[0].stem.casefold()] > 1:
                    LOG.warning("Ambiguous caption stem: %s", paths[0].stem)
        for j, paths in enumerate(plans):
            throw_exception_if_processing_interrupted()
            if paths is None:
                LOG.warning('Skipped item %d (%s): output name conflict in %s', j + 1, stems[j], root)
                continue
            if paths[0].stem != stems[j]:
                renamed += 1
                LOG.info('Renamed item %d: %s -> %s', j + 1, stems[j], paths[0].stem)
            writers, pil = writer_for(j)
            f.commit(paths, writers, opts['existing_files'] == 'Overwrite')
            for out, p in zip(saved, paths):
                out.append(str(p))
            if pil is not None and opts.get('show_previews', False):
                try:
                    previews.append(im.preview(pil))
                except Exception as e:
                    LOG.warning('Preview failed after successful save: %s', e)
    count = len(saved[0])
    LOG.info('Saved %d/%d item(s) to %s (%d skipped, %d renamed)', count, len(stems), root, len(stems) - count, renamed)
    return saved, previews, count


class SaveImages:
    CATEGORY = CATEGORY
    DESCRIPTION = 'Export a list of mixed-size images or regular image batches to an allowed folder.'
    INPUT_IS_LIST = True
    OUTPUT_NODE = True
    RETURN_TYPES = ('STRING', 'INT')
    RETURN_NAMES = ('FILE_PATH', 'COUNT')
    OUTPUT_IS_LIST = (True, False)
    FUNCTION = 'save'

    @classmethod
    def INPUT_TYPES(cls):
        return {'required': {'images': ('IMAGE', {'tooltip': 'Image list or IMAGE batch. Connect ORIGINAL_IMAGE to preserve original dimensions, or IMAGE for processed dimensions.'}), **naming_inputs('Sequential'), **image_inputs(True),
                             'existing_files': choice(POLICIES, 'Rename', 'Rename adds _1, _2, etc.; Skip leaves the existing file; Overwrite replaces it; Error rejects conflicts before saving.')},
                'optional': {**optional_names(), 'alpha_mask': ('MASK', {'tooltip': 'Optional inverted alpha mask (0 opaque, 1 transparent), one per image. Match MASK to IMAGE or ORIGINAL_MASK to ORIGINAL_IMAGE. JPEG composites on white.'})}, 'hidden': hidden()}

    @classmethod
    def IS_CHANGED(cls, **kwargs):
        return float('nan')

    def save(self, images, filename=None, alpha_mask=None, prompt=None, extra_pnginfo=None, **kwargs):
        opts = options(kwargs, {**NAME_DEFAULTS, **IMAGE_DEFAULTS})
        flat, masks = collect_images(images, alpha_mask)
        if not flat:
            raise ValueError('Image and Text Tools: no images received.')
        stems = make_names(len(flat), ([] if opts['naming_mode'] == 'Sequential' else strings(filename, 'filename')), opts)
        p, e = singleton(prompt, 'prompt'), singleton(extra_pnginfo, 'extra_pnginfo')
        def writer(j):
            pil = im.to_pil(flat[j], masks[j] if masks else None)
            return [image_writer(pil, opts, p, e)], pil
        paths, previews, count = save_items(opts, stems, ['.' + opts['image_format']], writer)
        return {'ui': {'images': previews}, 'result': (paths[0], count)}


class SaveTextFile:
    CATEGORY = CATEGORY
    DESCRIPTION = 'Save UTF-8 text or captions with independent naming and collision control.'
    INPUT_IS_LIST = True
    OUTPUT_NODE = True
    RETURN_TYPES = ('STRING', 'INT')
    RETURN_NAMES = ('FILE_PATH', 'COUNT')
    OUTPUT_IS_LIST = (True, False)
    FUNCTION = 'save'

    @classmethod
    def INPUT_TYPES(cls):
        return {'required': {'text': s('', 'Enter text or connect a STRING list. For paired image/caption export use Save Image Dataset instead.', multiline=True), **naming_inputs('Sequential'),
                             'file_extension': choice(['.txt', '.md', '.caption'], '.txt', 'Text file extension. All files are written as UTF-8.'),
                             'existing_files': choice(POLICIES, 'Rename', 'Rename adds _1, _2, etc.; Skip leaves the existing file; Overwrite replaces it; Error rejects conflicts before saving.'),
                             'allow_empty_text': b(False, 'Allow empty or whitespace-only text files. Off rejects the entire export before writing.')},
                'optional': optional_names()}

    @classmethod
    def IS_CHANGED(cls, **kwargs):
        return float('nan')

    def save(self, text, filename=None, **kwargs):
        opts = options(kwargs, {**NAME_DEFAULTS, 'file_extension': '.txt', 'allow_empty_text': False})
        texts = strings(text, 'text')
        if not texts:
            raise ValueError('Image and Text Tools: no text received.')
        if not opts['allow_empty_text'] and any(not t.strip() for t in texts):
            raise ValueError('Image and Text Tools: empty text detected; no files written. Connect text or enable allow_empty_text.')
        stems = make_names(len(texts), ([] if opts['naming_mode'] == 'Sequential' else strings(filename, 'filename')), opts)
        paths, _, count = save_items(opts, stems, [opts['file_extension']], lambda j: ([caption_writer(texts[j])], None))
        return paths[0], count


class SaveImageDataset:
    CATEGORY = CATEGORY
    DESCRIPTION = 'Save matched image/caption pairs with one shared filename. Reject mismatched list lengths before writing.'
    INPUT_IS_LIST = True
    OUTPUT_NODE = True
    RETURN_TYPES = ('STRING', 'STRING', 'INT')
    RETURN_NAMES = ('IMAGE_PATH', 'CAPTION_PATH', 'COUNT')
    OUTPUT_IS_LIST = (True, True, False)
    FUNCTION = 'save'

    @classmethod
    def INPUT_TYPES(cls):
        return {'required': {**naming_inputs('Sequential'),
                             'save_mode': choice(['Images + Captions', 'Images Only', 'Captions Only'], 'Images + Captions', 'Images + Captions saves both with one shared stem; Images Only or Captions Only writes just that type. No separate Save Text File is needed for pairs.'),
                             **image_inputs(False),
                             'caption_prefix': s('', 'Literal text added before each caption, e.g. trigger word followed by comma and space.'),
                             'caption_suffix': s('', 'Literal text appended to each caption.'),
                             'existing_files': choice(POLICIES, 'Skip', 'Resolve image/caption conflicts together: Rename adds a shared suffix, Skip skips the entire pair, Overwrite replaces existing files, Error rejects conflicts before saving.'),
                             'allow_empty_captions': b(False, 'Allow empty or whitespace-only source captions. Off rejects the entire export before writing, even if a prefix or suffix is set.')},
                'optional': {'images': ('IMAGE', {'tooltip': 'Image list or IMAGE batch. Connect ORIGINAL_IMAGE to preserve original dimensions, or IMAGE for processed dimensions.'}), 'captions': s('', 'Connect caption STRING from Florence2, Ollama or another captioner; exactly one per image in the same order. No Save Text File needed.', forceInput=True),
                             **optional_names(), 'alpha_mask': ('MASK', {'tooltip': 'Optional inverted alpha mask (0 opaque, 1 transparent), one per image. Match MASK to IMAGE or ORIGINAL_MASK to ORIGINAL_IMAGE. JPEG composites on white.'})}, 'hidden': hidden()}

    @classmethod
    def IS_CHANGED(cls, **kwargs):
        return float('nan')

    def save(self, images=None, captions=None, filename=None, alpha_mask=None, prompt=None, extra_pnginfo=None, **kwargs):
        opts = options(kwargs, {**NAME_DEFAULTS, **IMAGE_DEFAULTS, 'naming_mode': 'Sequential', 'embed_workflow': False,
                               'existing_files': 'Skip', 'save_mode': 'Images + Captions', 'caption_prefix': '', 'caption_suffix': '', 'allow_empty_captions': False})
        write_images = opts['save_mode'] != 'Captions Only'
        write_captions = opts['save_mode'] != 'Images Only'
        flat, masks = collect_images(images, alpha_mask) if write_images else (im.flatten_images(images), [])
        texts = strings(captions, 'captions') if write_captions else []
        if write_images and not flat:
            raise ValueError('Image and Text Tools: connect images for the selected save_mode.')
        if write_captions and not texts:
            raise ValueError('Image and Text Tools: connect captions for the selected save_mode.')
        if write_captions and not opts['allow_empty_captions'] and any(not t.strip() for t in texts):
            raise ValueError('Image and Text Tools: empty caption detected; no files written. Check captioner output or enable allow_empty_captions.')
        if write_captions and flat and len(flat) != len(texts):
            raise ValueError(f'Image and Text Tools: {len(flat)} images but {len(texts)} captions; no files written.')
        n = len(flat) if write_images else len(texts)
        stems = make_names(n, ([] if opts['naming_mode'] == 'Sequential' else strings(filename, 'filename')), opts)
        p, e = singleton(prompt, 'prompt'), singleton(extra_pnginfo, 'extra_pnginfo')
        extensions = (['.' + opts['image_format']] if write_images else []) + (['.txt'] if write_captions else [])
        def writer(j):
            writers = []
            pil = im.to_pil(flat[j], masks[j] if masks else None) if write_images else None
            if write_images:
                writers.append(image_writer(pil, opts, p, e))
            if write_captions:
                writers.append(caption_writer(opts['caption_prefix'] + texts[j] + opts['caption_suffix']))
            return writers, pil
        paths, previews, count = save_items(opts, stems, extensions, writer, protect_stems=write_images)
        return {'ui': {'images': previews}, 'result': (paths[0] if write_images else [], paths[-1] if write_captions else [], count)}


NODE_CLASS_MAPPINGS = {
    'VIC_ImageTextTools_LoadImagesFromDirectory': LoadImagesFromDirectory,
    'VIC_ImageTextTools_SaveImages': SaveImages,
    'VIC_ImageTextTools_SaveTextFile': SaveTextFile,
    'VIC_ImageTextTools_SaveImageDataset': SaveImageDataset,
    'VIC_ImageTextTools_AnySwitch': AnySwitch,
    'VIC_ImageTextTools_DisplayAny': DisplayAny,
    'VIC_ImageTextTools_SmartPhotoFinish': SmartPhotoFinish,
    'VIC_ImageTextTools_SeedVR2NativeAdaptiveSettings': SeedVR2AdaptiveSettings,
    'VIC_ImageTextTools_SeedVR2NativeUpscaler': SeedVR2NativeUpscaler,
}
NODE_DISPLAY_NAME_MAPPINGS = dict(zip(NODE_CLASS_MAPPINGS, ['Load Images From Directory', 'Save Images', 'Save Text File', 'Save Image Dataset', 'Any Switch', 'Display Any', 'Smart Photo Finish', 'SeedVR2 Adaptive Settings', 'SeedVR2 Native Upscaler']))

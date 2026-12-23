"""Local path policy and staged file writes for Image and Text Tools."""
import json
import logging
import os
import re
import shutil
import tempfile
import threading
from pathlib import Path

import folder_paths

CONFIG_PATH = Path(__file__).with_name('.config')
DEFAULT_CONFIG = {'security': {'allowed_read_paths': [], 'allowed_write_paths': [],
                              'allow_comfyui_input': True, 'allow_comfyui_output': True}}
LOCK = threading.RLock()
IMAGE_EXTENSIONS = {'.png', '.jpg', '.jpeg', '.webp', '.bmp', '.tif', '.tiff', '.gif'}


def config():
    if not CONFIG_PATH.exists():
        try:
            with CONFIG_PATH.open('x', encoding='utf-8') as f:
                json.dump(DEFAULT_CONFIG, f, indent=2)
        except FileExistsError:
            pass
    try:
        data = json.loads(CONFIG_PATH.read_text(encoding='utf-8-sig'))['security']
        for key in ('allowed_read_paths', 'allowed_write_paths'):
            if not isinstance(data[key], list) or not all(isinstance(x, str) and x.strip() and Path(os.path.expandvars(x)).expanduser().is_absolute() for x in data[key]):
                raise ValueError(f'{key} must contain absolute paths')
        for key in ('allow_comfyui_input', 'allow_comfyui_output'):
            if type(data[key]) is not bool:
                raise ValueError(f'{key} must be true or false')
        return data
    except (OSError, ValueError, KeyError, TypeError) as e:
        raise RuntimeError(f'Image and Text Tools: invalid .config ({CONFIG_PATH}): {e}') from e


def roots(write=False):
    cfg = config()
    result = [Path(os.path.expandvars(x)).expanduser().resolve() for x in cfg['allowed_write_paths' if write else 'allowed_read_paths']]
    if cfg['allow_comfyui_output']:
        result.append(Path(folder_paths.get_output_directory()).resolve())
    if not write and cfg['allow_comfyui_input']:
        result.append(Path(folder_paths.get_input_directory()).resolve())
    return result


def allowed(path, write=False):
    p = Path(path).resolve()
    if not any(p.is_relative_to(root) for root in roots(write)):
        raise PermissionError(f'Image and Text Tools: {"write" if write else "read"} access denied for {p}. Edit {CONFIG_PATH} and retry.')
    return p


def directory(value, write=False):
    raw = value.strip()
    p = Path(os.path.expandvars(raw)).expanduser() if raw else Path('.')
    if not p.is_absolute():
        p = Path(folder_paths.get_output_directory() if write else folder_paths.get_input_directory()) / p
    p = allowed(p, write)
    if write:
        p.mkdir(parents=True, exist_ok=True)
    if not p.is_dir():
        raise NotADirectoryError(f'Image and Text Tools: not a directory: {p}')
    return p


def natural_key(s):
    return tuple((1, int(x)) if x.isdigit() else (0, x.casefold()) for x in re.split(r'(\d+)', s))


def discover(root, recursive, sort, start, cap):
    files = []
    for p in (root.rglob('*') if recursive else root.iterdir()):
        if p.suffix.lower() in IMAGE_EXTENSIONS and p.is_file():
            allowed(p)
            files.append(p)
    if sort in ('Natural ASC', 'Natural DESC'):
        files.sort(key=lambda p: (natural_key(p.relative_to(root).as_posix()), p.as_posix()), reverse=sort.endswith('DESC'))
    elif sort in ('Alphabetical ASC', 'Alphabetical DESC'):
        files.sort(key=lambda p: (p.relative_to(root).as_posix().casefold(), p.as_posix()), reverse=sort.endswith('DESC'))
    elif sort in ('Modified ASC', 'Modified DESC'):
        files.sort(key=lambda p: (p.stat().st_mtime_ns, p.as_posix()), reverse=sort.endswith('DESC'))
    return files[start:start + cap if cap else None]


INVALID = re.compile(r'[<>:"/\\|?*\x00-\x1f]')
RESERVED = re.compile(r'^(CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)', re.I)


def safe_stem(value):
    value = str(value)
    if not value or value in ('.', '..') or value.endswith((' ', '.')) or INVALID.search(value) or RESERVED.match(value):
        raise ValueError(f'Image and Text Tools: invalid filename: {value!r}. Use a filename, not a path.')
    return value


def original_stem(value):
    # Strip one known extension, including the extension supplied by the loader.
    value = safe_stem(value)
    if Path(value).suffix.lower() in IMAGE_EXTENSIONS | {'.txt', '.md', '.caption'}:
        value = Path(value).stem
    return safe_stem(value)


def make_stem(mode, name, prefix, suffix, delimiter, padding, index):
    if mode == 'Sequential':
        return safe_stem(f'{prefix}{delimiter if prefix else ""}{index:0{padding}d}{suffix}')
    if not name:
        raise ValueError(f'Image and Text Tools: {mode} requires a filename input.')
    if mode == 'Custom Filename':
        return safe_stem(name)
    base = original_stem(name)
    if mode == 'Prefix + Original':
        base = prefix + base
    elif mode == 'Original + Suffix':
        base += suffix
    return safe_stem(base)


def target(root, name):
    p = root / name
    if p.is_symlink() or (hasattr(p, 'is_junction') and p.is_junction()):
        raise PermissionError(f'Image and Text Tools: refusing linked output file: {p}')
    resolved = allowed(p, True)
    if resolved.parent != root or (p.exists() and not p.is_file()):
        raise PermissionError(f'Image and Text Tools: invalid output file: {p}')
    return resolved


def check_root(root):
    if allowed(root, True) != root or not root.is_dir():
        raise PermissionError(f'Image and Text Tools: output directory changed: {root}')


def stage(root, writer):
    check_root(root)
    fd, name = tempfile.mkstemp(prefix='.image-tools-', suffix='.tmp', dir=root)
    os.close(fd)
    p = Path(name)
    try:
        writer(p)
        return p
    except BaseException:
        p.unlink(missing_ok=True)
        raise


def commit(paths, writers, overwrite):
    """Stage every member first, then commit; best-effort rollback on failure."""
    staged, backups, installed = [], {}, []
    preserve = set()
    try:
        for path, writer in zip(paths, writers):
            staged.append(stage(path.parent, writer))
        for path in paths:
            target(path.parent, path.name)
            if path.exists():
                if not overwrite:
                    raise FileExistsError(path)
                backup = stage(path.parent, lambda p: shutil.copy2(path, p))
                backups[path] = backup
        for tmp, path in zip(staged, paths):
            check_root(path.parent)
            target(path.parent, path.name)
            if overwrite:
                os.replace(tmp, path)
                installed.append(path)
            else:
                # Exclusive creation prevents replacing a file created by another process.
                try:
                    os.link(tmp, path)
                    installed.append(path)
                except FileExistsError:
                    raise
                except OSError:
                    with path.open('xb') as out:
                        installed.append(path)
                        with tmp.open('rb') as src:
                            shutil.copyfileobj(src, out)
    except BaseException:
        for path in reversed(installed):
            try:
                check_root(path.parent)
                target(path.parent, path.name)
                if path in backups:
                    os.replace(backups[path], path)
                    del backups[path]
                else:
                    path.unlink(missing_ok=True)
            except Exception:
                if path in backups:
                    preserve.add(backups[path])
                logging.getLogger(__name__).exception('Rollback failed for %s; recovery backup: %s', path, backups.get(path))
        raise
    finally:
        for p in staged + list(backups.values()):
            if p in preserve:
                continue
            try:
                check_root(p.parent)
                p.unlink(missing_ok=True)
            except Exception:
                logging.getLogger(__name__).exception('Temporary file retained: %s', p)


def plan_names(root, stems, extensions, policy, protect_stems=False):
    """Preflight a whole call. Reserve names even before the files exist."""
    reserved = set()
    plans = []
    existing = {p.name.casefold() for p in root.iterdir()}
    for stem in stems:
        n = 0
        while True:
            candidate = stem if not n else f'{stem}_{n}'
            paths = [target(root, candidate + ext) for ext in extensions]
            keys = {p.name.casefold() for p in paths}
            # Existing case-only aliases are conflicts even on case-sensitive systems.
            conflict = bool(keys & (existing | reserved))
            if protect_stems:
                # Never silently create a second image extension for one caption.
                alternatives = {candidate.casefold() + ext for ext in IMAGE_EXTENSIONS} - keys
                if alternatives & (existing | reserved):
                    if policy == 'Rename':
                        n += 1
                        continue
                    if policy == 'Skip':
                        plans.append(None)
                        break
                    raise FileExistsError(f'Image and Text Tools: another image format uses {candidate!r}')
            if not conflict:
                reserved.update(keys)
                plans.append(paths)
                break
            if policy == 'Rename':
                n += 1
                continue
            if policy == 'Skip':
                plans.append(None)
                break
            if policy == 'Overwrite' and not keys & reserved and not any(p.name.casefold() in existing and not p.exists() for p in paths):
                reserved.update(keys)
                plans.append(paths)
                break
            raise FileExistsError(f'Image and Text Tools: conflicting output name {candidate!r}. Choose Rename or a unique name.')
    return plans

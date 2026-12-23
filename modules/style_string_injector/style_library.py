"""Read-only library of filename-paired text prompts and preview images."""

from __future__ import annotations

import hashlib
import logging
from pathlib import Path

STYLES_DIR = Path(__file__).resolve().parent / "styles"
IMAGE_EXTENSIONS = (".png", ".jpg", ".jpeg", ".webp")
MAX_TEXT_BYTES = 256_000
LOG = logging.getLogger("VicNodes.StyleStringInjector.Library")


def _is_link_or_junction(path: Path) -> bool:
    """Reject link-like files, including Windows directory junctions."""
    return path.is_symlink() or bool(getattr(path, "is_junction", lambda: False)())


def _styles_root() -> Path:
    """Use a real directory, never a shortcut to an external style library."""
    try:
        STYLES_DIR.mkdir(parents=True, exist_ok=True)
        if _is_link_or_junction(STYLES_DIR):
            raise OSError("styles/ must be a regular directory, not a symbolic link or junction")
        return STYLES_DIR.resolve(strict=True)
    except (OSError, RuntimeError) as error:
        raise OSError("Style String Injector: unable to access the local styles/ directory") from error


def _local_regular_file(path: Path, root: Path) -> Path | None:
    """Accept regular files located immediately in styles/, never symlinks.

    Returning a resolved path prevents accidental reuse of an unverified
    symlink target by the style text reader and the gallery image route.
    """
    try:
        if _is_link_or_junction(path):
            return None
        resolved = path.resolve(strict=True)
        if resolved.parent != root or not resolved.is_file():
            return None
        return resolved
    except (OSError, RuntimeError):
        return None


def _paired_files() -> dict[str, tuple[Path, Path]]:
    """Return validated pairs keyed by their original filename stem."""
    root = _styles_root()
    try:
        entries = sorted(STYLES_DIR.iterdir(), key=lambda path: path.name.casefold())
    except OSError as error:
        raise OSError("Style String Injector: cannot scan the local styles/ directory") from error
    files: list[tuple[Path, Path]] = []
    for path in entries:
        resolved = _local_regular_file(path, root)
        if resolved is not None:
            files.append((path, resolved))

    images: dict[str, Path] = {}
    for path, resolved in files:
        if path.suffix.lower() in IMAGE_EXTENSIONS:
            images.setdefault(path.stem.casefold(), resolved)
    pairs: dict[str, tuple[Path, Path]] = {}
    seen: set[str] = set()
    for path, resolved in files:
        stem = path.stem
        lookup = stem.casefold()
        if path.suffix.lower() != ".txt" or lookup == "none" or lookup in seen:
            continue
        preview = images.get(lookup)
        if preview is None:
            continue
        try:
            if resolved.stat().st_size > MAX_TEXT_BYTES:
                continue
        except OSError:
            continue
        seen.add(lookup)
        pairs[stem] = (resolved, preview)
    return pairs


def list_style_names() -> list[str]:
    try:
        return ["None", *sorted(_paired_files(), key=str.casefold)]
    except OSError as error:
        LOG.warning("Cannot list the styles library: %s", error)
        return ["None"]


def find_style(name: str) -> tuple[Path, Path] | None:
    if not isinstance(name, str) or name.casefold() == "none":
        return None
    # Use the names from the directory scan, never request-supplied paths.
    for style_name, pair in _paired_files().items():
        if style_name == name or style_name.casefold() == name.casefold():
            return pair
    return None


def read_style(name: str) -> str:
    if not name or name.casefold() == "none":
        return ""
    pair = find_style(name)
    if pair is None:
        raise ValueError(f"Style '{name}' was not found. Ensure it has matching .txt and image files in styles/.")
    # Revalidate after lookup: files may be replaced during a gallery refresh.
    if _local_regular_file(pair[0], _styles_root()) is None:
        raise ValueError("Style String Injector: style file is no longer a safe local file in styles/.")
    return pair[0].read_text(encoding="utf-8-sig").strip()


def merged_positive(style: str, inject_position: str, positive: str) -> str:
    positive_text = (positive or "").strip()
    style_text = read_style(style)
    if not style_text:
        return positive_text
    if not positive_text:
        return style_text
    if inject_position == "After":
        return f"{positive_text}\n\n{style_text}"
    return f"{style_text}\n\n{positive_text}"


def style_fingerprint(name: str) -> str:
    if not name or name.casefold() == "none":
        return "none"
    try:
        pair = find_style(name)
        if pair is None:
            return f"missing:{name}"
        return hashlib.sha256(pair[0].read_bytes()).hexdigest()
    except OSError as error:
        LOG.warning("Cannot fingerprint style %r: %s", name, error)
        return f"unavailable:{name}"

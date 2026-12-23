"""Restricted input/output media upload, preview and download routes for ComfyUI."""

from __future__ import annotations

from pathlib import Path
import asyncio
import os
import re
import shutil
import uuid
from urllib.parse import quote

from aiohttp import web
import folder_paths

from .video_core import VIDEO_EXTENSIONS, safe_prefix, ffprobe_path


def locate_media(location, filename, subfolder=""):
    """Resolve a media path while preventing absolute paths, traversal and symlinks outside root."""
    roots = {"input": folder_paths.get_input_directory(),
             "output": folder_paths.get_output_directory(),
             "temp": folder_paths.get_temp_directory()}
    if location not in roots:
        raise ValueError("Invalid media location")
    if not isinstance(filename, str) or not filename or Path(filename).name != filename or "\\" in filename:
        raise ValueError("Invalid media filename")
    if Path(filename).suffix.lower() not in VIDEO_EXTENSIONS:
        raise ValueError("Unsupported video extension")
    subfolder = str(subfolder or "").replace("\\", "/")
    if subfolder.startswith("/") or re.match(r"^[A-Za-z]:", subfolder):
        raise ValueError("Invalid media subfolder")
    parts = [segment for segment in subfolder.split("/") if segment]
    if any(segment in (".", "..") for segment in parts):
        raise ValueError("Invalid media subfolder")
    root = Path(roots[location]).resolve()
    candidate = root.joinpath(*parts, filename).resolve()
    if not candidate.is_relative_to(root) or not candidate.is_file():
        raise ValueError("Video not found")
    return candidate


def register_routes():
    from server import PromptServer
    routes = PromptServer.instance.routes

    @routes.get("/vicvideo/preview")
    async def preview(request):
        try:
            path = locate_media(request.query.get("type", "input"),
                                request.query.get("filename", ""),
                                request.query.get("subfolder", ""))
        except ValueError:
            raise web.HTTPNotFound(text="Video not found")
        response = web.FileResponse(path)  # HTTP Range streaming for browser-native playback.
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Cache-Control"] = "no-store"
        # Makes browser's own "Save video as" choose the actual filename.
        response.headers["Content-Disposition"] = f"inline; filename*=UTF-8''{quote(path.name, safe='')}"
        return response

    @routes.get("/vicvideo/download")
    async def download(request):
        try:
            path = locate_media(request.query.get("type", "output"),
                                request.query.get("filename", ""),
                                request.query.get("subfolder", ""))
        except ValueError:
            raise web.HTTPNotFound(text="Video not found")
        response = web.FileResponse(path)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Content-Disposition"] = f"attachment; filename*=UTF-8''{quote(path.name, safe='')}"
        return response

    @routes.post("/vicvideo/upload")
    async def upload(request):
        reader = await request.multipart()
        part = await reader.next()
        if part is None or part.name != "video":
            raise web.HTTPBadRequest(text="Expected a video upload")
        filename = Path((part.filename or "").replace("\\", "/")).name
        suffix = Path(filename).suffix.lower()
        if suffix not in VIDEO_EXTENSIONS:
            raise web.HTTPBadRequest(text="Unsupported video extension")
        destination = Path(folder_paths.get_input_directory())
        destination.mkdir(exist_ok=True, parents=True)
        clean_stem = safe_prefix(Path(filename).stem)
        try:
            upload_mb = int(os.getenv("VICVIDEO_MAX_UPLOAD_MB", "3072"))
            quota_mb = int(os.getenv("VICVIDEO_MAX_UPLOAD_TOTAL_MB", "0"))
            if upload_mb <= 0 or quota_mb < 0:
                raise ValueError()
        except ValueError:
            raise web.HTTPInternalServerError(text="Invalid VicVideo upload limit configuration")
        limit = upload_mb * 1024 * 1024
        quota_bytes = quota_mb * 1024 * 1024
        existing_bytes = 0
        if quota_bytes:
            try:
                existing_bytes = sum(item.stat().st_size for item in destination.iterdir()
                                     if item.is_file() and item.suffix.lower() in VIDEO_EXTENSIONS)
            except OSError:
                raise web.HTTPServiceUnavailable(text="Cannot inspect video upload storage")
        temporary = destination / (".upload_" + uuid.uuid4().hex)
        total = 0
        try:
            with temporary.open("xb") as stream:
                while True:
                    chunk = await part.read_chunk(size=2**20)
                    if not chunk:
                        break
                    total += len(chunk)
                    if total > limit:
                        raise web.HTTPRequestEntityTooLarge(max_size=limit, actual_size=total)
                    if quota_bytes and existing_bytes + total > quota_bytes:
                        raise web.HTTPInsufficientStorage(text="Video upload storage quota exceeded")
                    stream.write(chunk)
            if total == 0:
                raise web.HTTPBadRequest(text="Empty video upload")
            # Validate the actual video stream, not just the user-controlled suffix.
            # Async process prevents blocking ComfyUI's aiohttp event loop.
            proc = await asyncio.create_subprocess_exec(
                ffprobe_path(), "-v", "error", "-select_streams", "v:0",
                "-show_entries", "stream=codec_type", "-of", "csv=p=0", str(temporary),
                stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE)
            try:
                output, errors = await asyncio.wait_for(proc.communicate(), timeout=90)
            except asyncio.TimeoutError:
                proc.kill()
                await proc.communicate()
                raise web.HTTPBadRequest(text="Video validation exceeded 90 seconds")
            if proc.returncode != 0 or b"video" not in output.splitlines():
                raise web.HTTPBadRequest(text="Uploaded file is not a decodable video")
            # Atomic no-clobber publish, including simultaneous uploads of the
            # same filename. Both paths live on the same ComfyUI filesystem.
            for index in range(1000):
                name = clean_stem + (f"_{uuid.uuid4().hex[:8]}" if index else "") + suffix
                path = destination / name
                try:
                    os.link(temporary, path)
                    break
                except FileExistsError:
                    continue
                except OSError:
                    try:
                        with path.open("xb") as target, temporary.open("rb") as source:
                            shutil.copyfileobj(source, target, length=2**20)
                        break
                    except FileExistsError:
                        continue
                    except Exception:
                        path.unlink(missing_ok=True)
                        raise
            else:
                raise web.HTTPServiceUnavailable(text="Unable to reserve a video upload filename")
        finally:
            temporary.unlink(missing_ok=True)
        return web.json_response({"name": path.name, "size": total})

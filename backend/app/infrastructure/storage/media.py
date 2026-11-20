import uuid
from pathlib import Path
from typing import BinaryIO

from app.core.config import Settings
from app.core.errors import ApiError

CHUNK = 1024 * 1024


def media_root(settings: Settings) -> Path:
    root = Path(settings.media_dir).resolve()
    root.mkdir(parents=True, exist_ok=True)
    return root


def resolve_media(settings: Settings, storage_ref: str) -> Path:
    """Map a stored reference back to a path, refusing anything outside MEDIA_DIR."""
    root = media_root(settings)
    path = (root / storage_ref).resolve()
    if not path.is_relative_to(root):
        raise ApiError("FORBIDDEN", "Invalid media reference.", 403)
    return path


def save_upload(settings: Settings, source: BinaryIO, ext: str, subdir: str, validate_head=None) -> tuple[str, int]:
    """Stream an upload to MEDIA_DIR/<subdir>/<uuid><ext>; enforce the size limit. Returns (storage_ref, size)."""
    limit = settings.max_upload_mb * 1024 * 1024
    ref = f"{subdir}/{uuid.uuid4()}{ext}"
    dest = resolve_media(settings, ref)
    dest.parent.mkdir(parents=True, exist_ok=True)
    size = 0
    first = True
    try:
        with open(dest, "wb") as out:
            while chunk := source.read(CHUNK):
                if first:
                    first = False
                    if validate_head:
                        validate_head(chunk[:16])
                size += len(chunk)
                if size > limit:
                    raise ApiError("VALIDATION_ERROR", f"File exceeds the {settings.max_upload_mb} MB limit.", 413)
                out.write(chunk)
        if size == 0:
            raise ApiError("VALIDATION_ERROR", "Empty file.", 422)
    except Exception:
        dest.unlink(missing_ok=True)
        raise
    return ref, size

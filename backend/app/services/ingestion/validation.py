"""Input validation helpers: upload checks and SSRF-safe stream source validation."""
import re
from pathlib import Path
from urllib.parse import urlparse
from urllib.request import url2pathname

from app.core.config import Settings
from app.core.errors import ApiError

AUDIO_EXTENSIONS = {".wav", ".mp3", ".m4a", ".ogg", ".flac", ".webm", ".aac"}
AUDIO_CONTENT_PREFIXES = ("audio/",)
GENERIC_CONTENT_TYPES = {"application/octet-stream", "video/webm", "application/ogg"}
VIDEO_FILE_EXTENSIONS = {".avi", ".mp4", ".mkv", ".mov"}
NETWORK_SCHEMES = {"rtsp", "rtsps", "rtmp", "rtmps"}
_SECRET_REF = re.compile(r"^secretref://[A-Za-z0-9_.\-]{1,64}$")
_WIN_PATH = re.compile(r"^[A-Za-z]:[\\/]")
_SAFE_NAME = re.compile(r"[^A-Za-z0-9._\-]")


def invalid(message: str, **details) -> ApiError:
    return ApiError("VALIDATION_ERROR", message, 422, details)


def sanitise_filename(name: str | None) -> str:
    base = (name or "upload").replace("\\", "/").split("/")[-1]
    base = _SAFE_NAME.sub("_", base).lstrip(".")
    return (base or "upload")[:100]


def validate_audio_upload(filename: str | None, content_type: str | None) -> str:
    """Returns the lower-case extension to store under. Raises on disallowed type."""
    ext = Path(sanitise_filename(filename)).suffix.lower()
    if ext not in AUDIO_EXTENSIONS:
        raise invalid("Unsupported audio file type.", allowed_extensions=sorted(AUDIO_EXTENSIONS))
    ctype = (content_type or "").split(";")[0].strip().lower()
    if not (ctype.startswith(AUDIO_CONTENT_PREFIXES) or ctype in GENERIC_CONTENT_TYPES):
        raise invalid("Unsupported audio content type.", content_type=ctype[:60])
    return ext


def check_audio_magic(ext: str, head: bytes) -> None:
    if ext == ".wav" and not (head[:4] == b"RIFF" and head[8:12] == b"WAVE"):
        raise invalid("File content does not match the declared audio type.")


def validate_stream_reference(uri: str, settings: Settings) -> str:
    """Return a credential-free reference to store, or raise. Only configured hosts, fixture files
    and secret references are accepted; the URI is never fetched here."""
    uri = uri.strip()
    if _SECRET_REF.match(uri):
        return uri
    if _WIN_PATH.match(uri):
        return _validate_file(uri, settings)
    parsed = urlparse(uri)
    scheme = parsed.scheme.lower()
    if scheme in NETWORK_SCHEMES:
        if "@" in parsed.netloc:
            raise invalid("Embedded credentials are not accepted; use a secretref:// reference.")
        host = (parsed.hostname or "").lower()
        if not host or host not in settings.allowed_stream_host_list:
            raise invalid("Stream host is not in the allowlist.")
        port = f":{parsed.port}" if parsed.port else ""
        return f"{scheme}://{host}{port}{parsed.path}"  # query string dropped (may carry tokens)
    if scheme in ("file", ""):
        path = url2pathname(parsed.path) if scheme == "file" else uri
        return _validate_file(path, settings)
    raise invalid("Unsupported stream scheme.")


def _validate_file(path: str, settings: Settings) -> str:
    """Recorded sources must be video files inside the fixtures or real-samples directory."""
    roots = [Path(settings.fixtures_dir).resolve(), Path(settings.samples_dir).resolve()]
    candidate = Path(path)
    options = []
    for root in roots:
        resolved = (candidate if candidate.is_absolute() else root / candidate).resolve()
        if resolved.is_relative_to(root) and resolved.suffix.lower() in VIDEO_FILE_EXTENSIONS:
            options.append((root, resolved))
    for root, resolved in options:
        if resolved.is_file():
            return resolved.relative_to(root).as_posix()
    if options:  # not found anywhere: keep the reference; analysis reports file_not_found
        return options[0][1].relative_to(options[0][0]).as_posix()
    raise invalid("Video file is outside the allowed fixtures directory or has an unsupported type.")
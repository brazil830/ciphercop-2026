"""OpenCV capture of recorded fixture files and allowlisted network streams, with frame sampling and quality checks."""
import os
import re
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlparse

import cv2
import numpy as np

from app.core.config import Settings

MIN_DIM = 64


class FeedUnavailable(Exception):
    """The source cannot be opened or yields no usable frames (maps to SOURCE_UNAVAILABLE)."""

    def __init__(self, reason: str):
        super().__init__(reason)
        self.reason = reason


@dataclass
class SampledFrames:
    frames: list[np.ndarray]
    width: int
    height: int
    frames_read: int
    mean_brightness: float


def _network_capture(uri: str, settings: Settings) -> cv2.VideoCapture:
    """Network streams get short open/read timeouts so a dead camera cannot block a worker."""
    ms = settings.stream_timeout_ms
    return cv2.VideoCapture(uri, cv2.CAP_FFMPEG, [cv2.CAP_PROP_OPEN_TIMEOUT_MSEC, ms, cv2.CAP_PROP_READ_TIMEOUT_MSEC, ms])


def feed_roots(settings: Settings) -> list[Path]:
    """Directories a recorded-source reference may point into: fixtures, real samples, and recorded drone feeds."""
    return [Path(settings.fixtures_dir).resolve(), Path(settings.samples_dir).resolve(), (Path(settings.media_dir) / "drone").resolve()]


def _open(storage_ref: str, settings: Settings) -> cv2.VideoCapture:
    ref = (storage_ref or "").strip()
    if not ref:
        raise FeedUnavailable("no_source")
    if ref.startswith("secretref://"):
        name = re.sub(r"[^A-Za-z0-9]", "_", ref[len("secretref://"):]).upper()
        uri = os.environ.get(f"STREAM_SECRET_{name}")  # the real URI/credentials live only in the environment
        if not uri:
            raise FeedUnavailable("secret_reference_not_configured")
        return _network_capture(uri, settings)
    parsed = urlparse(ref)
    if parsed.scheme in ("rtsp", "rtsps", "rtmp", "rtmps"):
        if (parsed.hostname or "").lower() not in settings.allowed_stream_host_list:
            raise FeedUnavailable("host_not_allowlisted")
        return _network_capture(ref, settings)
    for root in feed_roots(settings):
        path = (root / ref).resolve()
        if path.is_relative_to(root) and path.is_file():
            return cv2.VideoCapture(str(path))
    raise FeedUnavailable("file_not_found")


def sample_frames(storage_ref: str, settings: Settings) -> SampledFrames:
    cap = _open(storage_ref, settings)
    try:
        if not cap.isOpened():
            raise FeedUnavailable("cannot_open_source")
        frames: list[np.ndarray] = []
        read = 0
        step = max(1, settings.video_sample_every)
        while len(frames) < settings.video_max_frames:
            ok, frame = cap.read()
            if not ok or frame is None:
                break
            if read % step == 0:
                frames.append(frame)
            read += 1
    finally:
        cap.release()
    if not frames:
        raise FeedUnavailable("no_frames_received")
    h, w = frames[0].shape[:2]
    if min(h, w) < MIN_DIM:
        raise FeedUnavailable("resolution_too_low")
    return SampledFrames(frames, w, h, read, float(np.mean([f.mean() for f in frames])))

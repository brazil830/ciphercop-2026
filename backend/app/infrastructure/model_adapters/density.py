"""People-density models. YoloAdapter (real YOLO person detection) is the default. FixtureDensityModel (bright-blob
counter on synthetic fixtures, labelled simulated) is only used when DENSITY_BACKEND=fixture is set explicitly."""
import os
import statistics
import threading
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol

import cv2
import numpy as np

from app.core.config import Settings


class ModelUnavailable(Exception):
    pass


@dataclass
class DensityResult:
    count: int
    level: str
    confidence: float
    frames_used: int
    per_frame_counts: list[int]
    model_name: str
    is_simulated: bool


def density_level(count: int, settings: Settings) -> str:
    if count >= settings.density_high_min:
        return "high"
    if count >= settings.density_medium_min:
        return "medium"
    return "low"


def smooth_counts(counts: list[int], window: int) -> int:
    """Median of the last `window` per-frame counts; damps frame-to-frame fluctuation."""
    return int(round(statistics.median(counts[-max(1, window):])))


class DensityModel(Protocol):
    model_name: str
    is_simulated: bool

    def estimate(self, frames: list[np.ndarray]) -> DensityResult: ...


class FixtureDensityModel:
    model_name = "fixture-blob-counter-v1"
    is_simulated = True
    MIN_AREA = 12
    MAX_AREA = 400

    def __init__(self, settings: Settings):
        self.settings = settings

    def count_frame(self, frame: np.ndarray) -> int:
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY) if frame.ndim == 3 else frame
        gray = cv2.GaussianBlur(gray, (3, 3), 0)
        _, mask = cv2.threshold(gray, 150, 255, cv2.THRESH_BINARY)
        contours, _h = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        return sum(1 for c in contours if self.MIN_AREA <= cv2.contourArea(c) <= self.MAX_AREA)

    def estimate(self, frames: list[np.ndarray]) -> DensityResult:
        if not frames:
            raise ValueError("no frames")
        s = self.settings
        counts = [self.count_frame(f) for f in frames]
        count = smooth_counts(counts, s.density_smoothing_window)
        if count > s.density_max_plausible:  # plausibility check
            raise ValueError("implausible count")
        spread = (max(counts) - min(counts)) / max(1, count)
        confidence = 0.85 - min(0.5, spread) - (0.15 if len(frames) < 3 else 0.0)
        return DensityResult(count, density_level(count, s), round(max(0.05, min(0.95, confidence)), 2), len(frames),
                             counts, self.model_name, self.is_simulated)


_yolo_models: dict[str, object] = {}
_yolo_lock = threading.Lock()


def _load_yolo(settings: Settings):
    weights = Path(settings.yolo_weights)
    if not weights.is_absolute():
        weights = Path(settings.models_dir) / weights
    if not weights.is_file():
        raise ModelUnavailable("yolo_weights_missing")
    with _yolo_lock:
        if str(weights) not in _yolo_models:
            os.environ.setdefault("YOLO_CONFIG_DIR", str(weights.parent.resolve()))
            try:
                from ultralytics import YOLO  # type: ignore
            except ImportError as exc:
                raise ModelUnavailable("model_unavailable") from exc
            try:
                _yolo_models[str(weights)] = YOLO(str(weights))
            except Exception as exc:
                raise ModelUnavailable("yolo_load_failed") from exc
        return _yolo_models[str(weights)]


class YoloAdapter:
    """Real YOLO person detection on the sampled frames. The count is the number of detected people, which is
    not an exact crowd size (small, occluded or dense people are missed)."""

    is_simulated = False

    def __init__(self, settings: Settings):
        self.settings = settings
        self.model_name = f"yolo-{Path(settings.yolo_weights).stem}"

    def detect(self, frames: list[np.ndarray]) -> tuple[list[int], list[float]]:
        model = _load_yolo(self.settings)
        counts: list[int] = []
        confs: list[float] = []
        s = self.settings
        try:
            with _yolo_lock:
                for f in frames:
                    res = model.predict(f, classes=[0], conf=s.yolo_conf, imgsz=s.yolo_imgsz, device="cpu", verbose=False)[0]
                    c = [float(x) for x in res.boxes.conf.tolist()]
                    counts.append(len(c))
                    confs.extend(c)
        except Exception as exc:
            raise ValueError("inference_error") from exc
        return counts, confs

    def estimate(self, frames: list[np.ndarray]) -> DensityResult:
        if not frames:
            raise ValueError("no frames")
        s = self.settings
        counts, confs = self.detect(frames)
        count = smooth_counts(counts, s.density_smoothing_window)
        if count > s.density_max_plausible:
            raise ValueError("implausible count")
        # Confidence is the mean detector score, lowered when the per-frame counts disagree or no one was detected.
        base = sum(confs) / len(confs) if confs else 0.3
        spread = (max(counts) - min(counts)) / max(1, count)
        confidence = base - min(0.3, spread * 0.5) - (0.1 if len(frames) < 3 else 0.0)
        return DensityResult(count, density_level(count, s), round(max(0.05, min(0.95, confidence)), 2), len(frames),
                             counts, self.model_name, False)


def get_density_model(settings: Settings) -> DensityModel:
    if settings.density_backend == "fixture":  # legacy blob counter, only when explicitly selected
        return FixtureDensityModel(settings)
    return YoloAdapter(settings)
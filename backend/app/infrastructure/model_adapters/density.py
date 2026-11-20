"""People-density models. FixtureDensityModel counts bright blobs with OpenCV (deterministic, offline) and is
labelled simulated: it is a stand-in for a real crowd model and makes no claim about real crowds."""
import statistics
from dataclasses import dataclass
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


class YoloAdapter:
    """Optional. DENSITY_BACKEND=yolo with the [ml] extra; counts 'person' detections (not an exact crowd size)."""

    model_name = "yolo-person-detector"
    is_simulated = False

    def __init__(self, settings: Settings):
        self.settings = settings

    def estimate(self, frames: list[np.ndarray]) -> DensityResult:
        try:
            from ultralytics import YOLO  # type: ignore
        except ImportError as exc:
            raise ModelUnavailable("model_unavailable") from exc
        model = YOLO("yolov8n.pt")
        counts = []
        for f in frames:
            res = model(f, verbose=False)[0]
            counts.append(int(sum(1 for b in res.boxes if int(b.cls[0]) == 0)))
        count = smooth_counts(counts, self.settings.density_smoothing_window)
        return DensityResult(count, density_level(count, self.settings), 0.5, len(frames), counts, self.model_name, False)


def get_density_model(settings: Settings) -> DensityModel:
    return YoloAdapter(settings) if settings.density_backend == "yolo" else FixtureDensityModel(settings)

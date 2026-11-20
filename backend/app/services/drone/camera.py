"""Drone camera: renders what a pinhole camera at the flight engine's pose sees.

The ground plane (z = 0) around the target is projected into the image with a homography computed from the camera
pose and intrinsics. Two layers are drawn: a procedural ground texture (asphalt with 10 m grid lines) and, centred
on the target, a real recorded video frame laid flat on the ground at true metric scale, turned so that its top edge points away from the camera. The result is a real
perspective view of that footage, so the people in it appear at the size, angle and foreshortening that the drone's
altitude and position produce. The footage is real; the viewpoint and the surrounding ground are computed."""
import math
from pathlib import Path

import cv2
import numpy as np

from app.services.drone.flight import Sample

HFOV_DEG = 70.0
FRAME_W, FRAME_H = 1280, 720
GROUND_EXTENT_M = 400.0
GROUND_PX = 2048


class SceneUnavailable(Exception):
    def __init__(self, reason: str):
        super().__init__(reason)
        self.reason = reason


def _intrinsics(w: int, h: int) -> np.ndarray:
    f = (w / 2.0) / math.tan(math.radians(HFOV_DEG) / 2.0)
    return np.array([[f, 0, w / 2.0], [0, f, h / 2.0], [0, 0, 1.0]])


def _rotation(yaw_deg: float, pitch_deg: float) -> np.ndarray:
    """Rows are the camera right / down / forward axes in the east-north-up frame."""
    yaw, pitch = math.radians(yaw_deg), math.radians(pitch_deg)
    fwd = np.array([math.sin(yaw) * math.cos(pitch), math.cos(yaw) * math.cos(pitch), -math.sin(pitch)])
    right = np.cross(fwd, [0.0, 0.0, 1.0])
    right /= np.linalg.norm(right)
    down = np.cross(fwd, right)
    return np.vstack([right, down, fwd])


def ground_homography(pose: Sample, w: int = FRAME_W, h: int = FRAME_H) -> np.ndarray:
    """3x3 matrix mapping ground-plane metres (east, north, 1) to image pixels for a camera at the sample's pose."""
    r = _rotation(pose.camera_yaw, pose.camera_pitch)
    pos = np.array([pose.x, pose.y, pose.z])
    m = np.column_stack([r[:, 0], r[:, 1], -r @ pos])
    return _intrinsics(w, h) @ m


def project(pose: Sample, point_enu: tuple[float, float, float], w: int = FRAME_W, h: int = FRAME_H) -> tuple[float, float] | None:
    """Pixel of a world point, or None if it is behind the camera."""
    r = _rotation(pose.camera_yaw, pose.camera_pitch)
    c = r @ (np.array(point_enu) - np.array([pose.x, pose.y, pose.z]))
    if c[2] <= 1e-6:
        return None
    u = _intrinsics(w, h) @ c
    return float(u[0] / u[2]), float(u[1] / u[2])


def _ground_texture() -> np.ndarray:
    rng = np.random.default_rng(7)  # fixed texture so that every frame sees the same ground
    base = np.full((GROUND_PX, GROUND_PX, 3), (92, 96, 100), np.uint8)
    noise = cv2.GaussianBlur(rng.normal(0, 10, (GROUND_PX, GROUND_PX)).astype(np.float32), (0, 0), 2.0)
    img = np.clip(base.astype(np.float32) + noise[..., None], 0, 255).astype(np.uint8)
    step = int(GROUND_PX * 10.0 / GROUND_EXTENT_M)
    for k in range(0, GROUND_PX, step):
        cv2.line(img, (k, 0), (k, GROUND_PX - 1), (140, 145, 150), 2)
        cv2.line(img, (0, k), (GROUND_PX - 1, k), (140, 145, 150), 2)
    return img


class SceneRenderer:
    """Renders camera frames for one mission around a target at local metres `target_en`."""

    def __init__(self, scene_video: Path, target_en: tuple[float, float], scene_width_m: float = 40.0):
        if not scene_video.is_file():
            raise SceneUnavailable("scene_footage_missing")
        self._cap = cv2.VideoCapture(str(scene_video))
        n = int(self._cap.get(cv2.CAP_PROP_FRAME_COUNT))
        fps = self._cap.get(cv2.CAP_PROP_FPS) or 25.0
        ok, first = self._cap.read()
        if not self._cap.isOpened() or not ok or n <= 0:
            raise SceneUnavailable("scene_footage_unreadable")
        self._n, self._fps = n, fps
        self._sh, self._sw = first.shape[:2]
        self._target = target_en
        self._width_m = scene_width_m
        self._height_m = scene_width_m * self._sh / self._sw
        self._ground = _ground_texture()
        # texture pixel -> ground metres (east, north), centred on the target
        s = GROUND_EXTENT_M / GROUND_PX
        self._ground_to_world = np.array([[s, 0, target_en[0] - GROUND_EXTENT_M / 2], [0, -s, target_en[1] + GROUND_EXTENT_M / 2], [0, 0, 1.0]])
        mx, my = scene_width_m / self._sw, self._height_m / self._sh
        self._scene_local = np.array([[mx, 0, -scene_width_m / 2], [0, -my, self._height_m / 2], [0, 0, 1.0]])

    def close(self) -> None:
        self._cap.release()

    def _scene_frame(self, t: float) -> np.ndarray:
        self._cap.set(cv2.CAP_PROP_POS_FRAMES, int(t * self._fps) % self._n)
        ok, frame = self._cap.read()
        if not ok or frame is None:
            raise SceneUnavailable("scene_footage_unreadable")
        return frame

    def render(self, pose: Sample, w: int = FRAME_W, h: int = FRAME_H) -> np.ndarray:
        hom = ground_homography(pose, w, h)
        out = cv2.warpPerspective(self._ground, hom @ self._ground_to_world, (w, h), flags=cv2.INTER_LINEAR,
                                  borderMode=cv2.BORDER_REPLICATE)
        # The footage is laid flat with its top edge pointing away from the camera (its up direction follows the
        # camera heading), so the people in it are seen upright from the orbiting drone rather than upside down.
        th = math.radians(pose.camera_yaw)
        rot = np.array([[math.cos(th), math.sin(th), self._target[0]], [-math.sin(th), math.cos(th), self._target[1]], [0, 0, 1.0]])
        m = hom @ rot @ self._scene_local
        scene = cv2.warpPerspective(self._scene_frame(pose.t), m, (w, h), flags=cv2.INTER_LINEAR)
        mask = cv2.warpPerspective(np.full((self._sh, self._sw), 255, np.uint8), m, (w, h), flags=cv2.INTER_NEAREST)
        out[mask > 0] = scene[mask > 0]
        return out


def write_feed(frames: list[np.ndarray], path: Path, fps: float = 5.0) -> None:
    """Record rendered frames as an MJPG AVI."""
    path.parent.mkdir(parents=True, exist_ok=True)
    h, w = frames[0].shape[:2]
    writer = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*"MJPG"), fps, (w, h))
    if not writer.isOpened():
        raise SceneUnavailable("video_writer_unavailable")
    try:
        for f in frames:
            writer.write(f)
    finally:
        writer.release()

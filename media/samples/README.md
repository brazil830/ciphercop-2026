# Real sample media (provenance)

These files feed the real Whisper, YOLO and drone-camera paths. Nothing here is synthetic test data except where stated.

| File | What it is | Source |
|---|---|---|
| `crowd_report.wav`, `crime_scene_report.wav`, `protest_report.wav`, `ambiguous_location.wav` | Real speech audio (16 kHz mono, 16-bit): a person-style radio report spoken by the Windows SAPI voice "Microsoft Zira Desktop" (en-US). Generated on the dev machine with `System.Speech.Synthesis`; the spoken sentences are in `scripts/make_speech_samples.ps1`. | Generated locally with Windows text-to-speech |
| `noise.wav` | 4 s of Gaussian noise (no speech). Used to check that unclear audio gives no transcript. | Generated with numpy (seed 0, sigma 0.1) |
| `vtest.avi` | Real surveillance-style footage of pedestrians (768x576, 795 frames). | OpenCV samples: https://github.com/opencv/opencv/blob/4.x/samples/data/vtest.avi (Apache-2.0) |
| `bus.jpg`, `zidane.jpg` | Real photographs with 4 and 2 people. Ground truth used by the YOLO tests. | Ultralytics assets: https://github.com/ultralytics/assets/releases/tag/v0.0.0 (AGPL-3.0) |

Model weights are not stored here. `scripts/fetch_models.py` downloads them to `models/`:
Whisper `base.pt` (OpenAI Whisper, MIT) and `yolov8n.pt` (Ultralytics, AGPL-3.0).

The drone camera lays frames of `vtest.avi` flat on a rendered ground plane and views them from the flight engine's pose,
so frames from the software drone contain real people seen from a computed viewpoint (see `backend/app/services/drone/camera.py`).

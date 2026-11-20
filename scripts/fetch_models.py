"""Download the model weights used by the real pipelines into models/ (needs the backend [ml] extra and network).
Usage: backend/.venv/Scripts/python scripts/fetch_models.py"""
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MODELS = ROOT / "models"
YOLO_URL = "https://github.com/ultralytics/assets/releases/download/v8.3.0/yolov8n.pt"


def main() -> None:
    MODELS.mkdir(exist_ok=True)
    import whisper  # type: ignore

    whisper.load_model("base", download_root=str(MODELS), device="cpu")  # downloads base.pt and verifies its checksum
    yolo = MODELS / "yolov8n.pt"
    if not yolo.is_file():
        urllib.request.urlretrieve(YOLO_URL, yolo)
    print(f"Models ready in {MODELS}: {', '.join(sorted(p.name for p in MODELS.glob('*.pt')))}")


if __name__ == "__main__":
    main()

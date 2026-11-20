import wave
from pathlib import Path

from app.core.config import Settings
from app.infrastructure.model_adapters.speech import TranscriptionResult, get_speech_adapter


def audio_duration_seconds(path: Path) -> float | None:
    """Duration for WAV files; None for formats that cannot be parsed without a decoder."""
    if path.suffix.lower() != ".wav":
        return None
    with wave.open(str(path), "rb") as w:
        rate = w.getframerate()
        if rate <= 0:
            raise wave.Error("bad sample rate")
        return w.getnframes() / rate


def transcribe_audio(path: Path, settings: Settings) -> TranscriptionResult:
    """Validate the stored audio (readable, duration limit) then transcribe. Never invents a transcript."""
    adapter = get_speech_adapter(settings)
    try:
        duration = audio_duration_seconds(path)
    except (wave.Error, EOFError, OSError, RuntimeError):
        return TranscriptionResult("failed", None, None, None, adapter.model_name, adapter.is_simulated, "corrupted_audio")
    if duration is not None and (duration <= 0 or duration > settings.max_audio_seconds):
        return TranscriptionResult("failed", None, None, duration, adapter.model_name, adapter.is_simulated, "audio_duration_invalid")
    return adapter.transcribe(path)

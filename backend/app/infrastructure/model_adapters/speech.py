"""Speech-to-text adapters. The default MockSpeechAdapter is deterministic and offline: it only returns a
transcript that a fixture sidecar supplies, and never invents one."""
import hashlib
import json
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol

from app.core.config import Settings


@dataclass
class TranscriptionResult:
    status: str  # succeeded | failed | unavailable
    transcript: str | None
    language: str | None
    duration_s: float | None
    model_name: str
    is_simulated: bool
    failure_reason: str | None = None


class SpeechAdapter(Protocol):
    model_name: str
    is_simulated: bool

    def transcribe(self, path: Path) -> TranscriptionResult: ...


class MockSpeechAdapter:
    model_name = "mock-sidecar-speech"
    is_simulated = True

    def __init__(self, fixtures_dir: str):
        self._audio_dir = Path(fixtures_dir) / "audio"

    def _fail(self, reason: str) -> TranscriptionResult:
        return TranscriptionResult("failed", None, None, None, self.model_name, True, reason)

    def transcribe(self, path: Path) -> TranscriptionResult:
        try:
            digest = hashlib.sha256(path.read_bytes()).hexdigest()
        except OSError:
            return self._fail("audio_unreadable")
        if self._audio_dir.is_dir():
            for wav in sorted(self._audio_dir.glob("*.wav")):
                if hashlib.sha256(wav.read_bytes()).hexdigest() != digest:
                    continue
                sidecar = wav.with_suffix(".json")
                if not sidecar.is_file():
                    break
                try:
                    meta = json.loads(sidecar.read_text(encoding="utf-8"))
                except ValueError:
                    return self._fail("sidecar_invalid")
                text = (meta.get("transcript") or "").strip()
                if not text:
                    return self._fail("no_speech_detected")
                return TranscriptionResult("succeeded", text, meta.get("language"), meta.get("duration"),
                                           self.model_name, True)
        return self._fail("no_transcript_available")  # unknown audio: never guess


class WhisperAdapter:
    """Optional. Enabled with SPEECH_BACKEND=whisper and the [ml] extra; otherwise reports model-unavailable."""

    model_name = "whisper-base"
    is_simulated = False

    def transcribe(self, path: Path) -> TranscriptionResult:
        try:
            import whisper  # type: ignore
        except ImportError:
            return TranscriptionResult("unavailable", None, None, None, self.model_name, False, "model_unavailable")
        try:
            model = whisper.load_model("base")
            out = model.transcribe(str(path))
        except Exception:
            return TranscriptionResult("failed", None, None, None, self.model_name, False, "transcription_error")
        text = (out.get("text") or "").strip()
        if not text:
            return TranscriptionResult("failed", None, out.get("language"), None, self.model_name, False, "no_speech_detected")
        return TranscriptionResult("succeeded", text, out.get("language"), None, self.model_name, False)


def get_speech_adapter(settings: Settings) -> SpeechAdapter:
    if settings.speech_backend == "whisper":
        return WhisperAdapter()
    return MockSpeechAdapter(settings.fixtures_dir)

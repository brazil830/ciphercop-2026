"""Speech-to-text adapters. WhisperAdapter is the real default. MockSpeechAdapter (sidecar transcripts for
fixture audio) is only used when SPEECH_BACKEND=mock is set explicitly."""
import hashlib
import json
import subprocess
import threading
import wave
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol

import numpy as np

from app.core.config import Settings
from app.infrastructure.model_adapters.density import ModelUnavailable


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


class AudioDecodeError(Exception):
    pass


WHISPER_RATE = 16000


def load_audio(path: Path) -> np.ndarray:
    """Decode audio to mono float32 at 16 kHz. WAV is read natively; other containers need the bundled ffmpeg."""
    if path.suffix.lower() == ".wav":
        try:
            with wave.open(str(path), "rb") as w:
                rate, ch, width = w.getframerate(), w.getnchannels(), w.getsampwidth()
                raw = w.readframes(w.getnframes())
        except (wave.Error, EOFError, OSError, RuntimeError) as exc:
            raise AudioDecodeError("corrupted_audio") from exc
        if width == 1:
            data = (np.frombuffer(raw, dtype=np.uint8).astype(np.float32) - 128.0) / 128.0
        elif width == 2:
            data = np.frombuffer(raw, dtype="<i2").astype(np.float32) / 32768.0
        elif width == 4:
            data = np.frombuffer(raw, dtype="<i4").astype(np.float32) / 2147483648.0
        else:
            raise AudioDecodeError("unsupported_audio_format")
        if ch > 1:
            data = data[: len(data) // ch * ch].reshape(-1, ch).mean(axis=1)
        if rate != WHISPER_RATE and len(data):
            n = int(round(len(data) * WHISPER_RATE / rate))
            data = np.interp(np.linspace(0, len(data) - 1, n), np.arange(len(data)), data).astype(np.float32)
        return data.astype(np.float32)
    try:
        import imageio_ffmpeg  # type: ignore
        exe = imageio_ffmpeg.get_ffmpeg_exe()
    except Exception as exc:
        raise AudioDecodeError("audio_decoder_unavailable") from exc
    proc = subprocess.run([exe, "-nostdin", "-i", str(path), "-f", "s16le", "-ac", "1", "-ar", str(WHISPER_RATE), "-"],
                          capture_output=True, timeout=120)
    if proc.returncode != 0 or not proc.stdout:
        raise AudioDecodeError("corrupted_audio")
    return np.frombuffer(proc.stdout, dtype="<i2").astype(np.float32) / 32768.0


_models: dict[str, object] = {}
_model_lock = threading.Lock()


def _load_whisper(settings: Settings):
    weights = Path(settings.models_dir) / f"{settings.whisper_model}.pt"
    if not weights.is_file():
        raise ModelUnavailable("whisper_weights_missing")
    with _model_lock:
        if str(weights) not in _models:
            try:
                import whisper  # type: ignore
            except ImportError as exc:
                raise ModelUnavailable("model_unavailable") from exc
            try:
                _models[str(weights)] = whisper.load_model(str(weights), device="cpu")
            except Exception as exc:
                raise ModelUnavailable("whisper_load_failed") from exc
        return _models[str(weights)]


class WhisperAdapter:
    """Real speech-to-text with OpenAI Whisper on the actual audio. If the model cannot run the result is
    status 'unavailable' (never a made-up transcript). Segments Whisper itself judges to be non-speech are dropped."""

    is_simulated = False

    def __init__(self, settings: Settings):
        self.settings = settings
        self.model_name = f"whisper-{settings.whisper_model}"

    def _result(self, status: str, reason: str | None, text: str | None = None, lang: str | None = None,
                duration: float | None = None) -> TranscriptionResult:
        return TranscriptionResult(status, text, lang, duration, self.model_name, False, reason)

    def transcribe(self, path: Path) -> TranscriptionResult:
        try:
            audio = load_audio(path)
        except AudioDecodeError as exc:
            return self._result("failed", str(exc))
        duration = round(len(audio) / WHISPER_RATE, 2)
        if len(audio) == 0:
            return self._result("failed", "no_speech_detected", duration=duration)
        try:
            model = _load_whisper(self.settings)
        except ModelUnavailable as exc:
            return self._result("unavailable", str(exc), duration=duration)
        try:
            with _model_lock:  # one transcription at a time on the shared model
                out = model.transcribe(audio, fp16=False, temperature=0.0, condition_on_previous_text=False, verbose=None)
        except Exception:
            return self._result("failed", "transcription_error", duration=duration)
        kept = [s for s in out.get("segments", []) if s.get("no_speech_prob", 0) <= 0.6 and s.get("avg_logprob", 0) >= -1.0]
        text = " ".join((s.get("text") or "").strip() for s in kept).strip()
        if not text:
            return self._result("failed", "no_speech_detected", lang=out.get("language"), duration=duration)
        return self._result("succeeded", None, text, out.get("language"), duration)


def get_speech_adapter(settings: Settings) -> SpeechAdapter:
    if settings.speech_backend == "mock":  # legacy sidecar adapter, only when explicitly selected
        return MockSpeechAdapter(settings.fixtures_dir)
    return WhisperAdapter(settings)
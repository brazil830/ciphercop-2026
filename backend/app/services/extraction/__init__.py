"""Rule-based extraction of the incident type candidate and place text from a transcript.
Keyword rules only; no inference about identity, protected traits or political views."""
import re
from typing import Any

MODEL_NAME = "rule-based-extractor-v1"

KEYWORDS = {
    "crowd": ("crowd", "crowded", "gathering", "congestion", "overcrowd", "stampede", "queue"),
    "protest": ("protest", "march", "demonstration", "rally", "procession", "blockade", "sit-in"),
    "crime_scene": ("robbery", "theft", "assault", "shooting", "stabbing", "burglary", "break-in", "crime scene", "murder", "looting"),
}
_PREPS = r"(?:near|at|outside|opposite|beside|around|behind|in front of|close to|next to)"
_STOP = r"(?:and|where|with|since|due|please|as|after|before|there|is|are|has|have|suspect|heavy|large|a)"
_LOCATION = re.compile(
    rf"\b({_PREPS}\s+(?:the\s+)?[A-Za-z0-9'][A-Za-z0-9' ]*?)(?=\s*[.,;:!?]|\s+{_STOP}\b|$)", re.IGNORECASE)
_DIRECTION = re.compile(r"\b((?:north|south|east|west)(?:ern)?(?:\s+(?:side|end|part))?)\b", re.IGNORECASE)
_TIME = re.compile(r"\b(?:at\s+)?(\d{1,2}:\d{2})\b")


def _classify(text: str) -> tuple[str | None, bool]:
    low = text.lower()
    hits = {s: sum(low.count(k) for k in kws) for s, kws in KEYWORDS.items()}
    specific = {s: n for s, n in hits.items() if s != "crowd" and n > 0}
    if len(specific) == 2 and len(set(specific.values())) == 1:
        return None, True  # protest vs crime_scene tie: leave to the operator
    if specific:
        best = max(specific, key=specific.get)
        if specific[best] >= hits["crowd"] or hits["crowd"] == 0:
            return best, len(specific) > 1
    if hits["crowd"] > 0:
        return "crowd", False
    return None, False


def extract(text: str | None, location_hint: str | None = None) -> dict[str, Any]:
    """Return the extraction contract from docs/ai-video-pipeline.md section 2."""
    text = (text or "").strip()
    candidate, mixed = _classify(text)
    m = _LOCATION.search(text)
    location_text = m.group(1).strip() if m else None
    if location_text is None and location_hint:
        location_text = location_hint.strip()
    d = _DIRECTION.search(text)
    t = _TIME.search(text)
    confidence = 0.2
    confidence += 0.35 if candidate else 0.0
    confidence += 0.35 if location_text else 0.0
    confidence += 0.05 if d else 0.0
    confidence += 0.05 if t else 0.0
    if mixed:
        confidence -= 0.15
    confidence = round(max(0.0, min(0.95, confidence)), 2) if text else 0.0
    return {
        "incident_type_candidate": candidate,
        "location_text": location_text,
        "locality_hint": d.group(1).lower() if d else None,
        "reported_time": t.group(1) if t else None,
        "extraction_confidence": confidence,
        "needs_operator_review": (not text) or candidate is None or location_text is None or confidence < 0.6 or mixed,
    }

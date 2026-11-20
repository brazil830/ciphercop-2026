"""Offline fixture geocoder. A unique, plausible candidate resolves; several candidates are ambiguous
(no coordinate is chosen); no candidate is unresolved. Never guesses."""
import json
import re
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path

from app.core.config import Settings
from app.services.geospatial import haversine_m, valid_wgs84

_LEADING = re.compile(r"^(?:near|at|outside|opposite|beside|around|behind|in front of|close to|next to|by)\s+", re.IGNORECASE)
_ARTICLE = re.compile(r"^(?:the)\s+", re.IGNORECASE)


@dataclass
class GeocodeResult:
    status: str  # resolved | ambiguous | unresolved
    provider: str
    resolved_at: datetime
    query: str
    latitude: float | None = None
    longitude: float | None = None
    candidates: list[dict] = field(default_factory=list)
    reason: str | None = None


def normalise_place(text: str) -> str:
    t = _LEADING.sub("", text.strip())
    t = _ARTICLE.sub("", t)
    return re.sub(r"[^a-z0-9 ]+", "", t.lower()).strip()


class FixtureGeocoder:
    provider = "fixture-gazetteer"

    def __init__(self, settings: Settings):
        self.settings = settings
        path = Path(settings.fixtures_dir) / "gazetteer.json"
        self._places: list[dict] = []
        if path.is_file():
            try:
                data = json.loads(path.read_text(encoding="utf-8"))
                self._places = data.get("places", [])
                self.provider = data.get("provider", self.provider)
            except ValueError:
                self._places = []

    def _plausible(self, c: dict) -> bool:
        s = self.settings
        lat, lon = c.get("latitude"), c.get("longitude")
        return valid_wgs84(lat, lon) and haversine_m(s.service_area_lat, s.service_area_lon, lat, lon) <= s.service_area_radius_km * 1000

    def geocode(self, text: str, locality_hint: str | None = None) -> GeocodeResult:
        now = datetime.now(timezone.utc)
        key = normalise_place(text or "")
        if not key:
            return GeocodeResult("unresolved", self.provider, now, text or "", reason="empty_query")
        cands: list[dict] = []
        for place in self._places:
            names = {normalise_place(place["name"])} | {normalise_place(a) for a in place.get("aliases", [])}
            if key in names:
                cands.extend(c for c in place.get("candidates", []) if self._plausible(c))
        if len(cands) > 1 and locality_hint:
            narrowed = [c for c in cands if (c.get("locality") or "").lower() and locality_hint.lower().startswith(c["locality"].lower())]
            if len(narrowed) == 1:
                cands = narrowed
        if not cands:
            return GeocodeResult("unresolved", self.provider, now, text, reason="no_match")
        out = [{"latitude": c["latitude"], "longitude": c["longitude"], "label": c.get("label")} for c in cands]
        if len(cands) > 1:
            return GeocodeResult("ambiguous", self.provider, now, text, candidates=out, reason="multiple_candidates")
        return GeocodeResult("resolved", self.provider, now, text, out[0]["latitude"], out[0]["longitude"], out)


def get_geocoder(settings: Settings) -> FixtureGeocoder:
    return FixtureGeocoder(settings)  # GEOCODER=fixture is the only offline provider

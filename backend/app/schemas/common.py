from datetime import datetime, timezone
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

Latitude = Field(ge=-90, le=90)
Longitude = Field(ge=-180, le=180)


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Coordinates(Strict):
    latitude: float = Latitude
    longitude: float = Longitude


def to_utc(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


def iso(value: datetime | None) -> str | None:
    return value.isoformat().replace("+00:00", "Z") if value else None


__all__ = ["Strict", "Coordinates", "Latitude", "Longitude", "Literal", "Field", "field_validator", "to_utc", "iso"]

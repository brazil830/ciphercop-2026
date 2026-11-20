from datetime import datetime
from typing import Literal

from pydantic import Field, model_validator

from app.schemas.common import Coordinates, Strict


class LoginRequest(Strict):
    username: str = Field(min_length=1, max_length=128)
    password: str = Field(min_length=1, max_length=256)


class IncidentCreate(Strict):
    reported_location_text: str | None = Field(default=None, max_length=500)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    location_source: Literal["walkie_talkie", "cctv", "public_info", "cell_tower", "drone_feed", "operator"] | None = None
    location_status: Literal["unresolved", "ambiguous"] | None = None
    candidate_count: int | None = Field(default=None, ge=0, le=100)
    input_ids: list[str] = Field(default_factory=list, max_length=20)

    @model_validator(mode="after")
    def _coords(self):
        if (self.latitude is None) != (self.longitude is None):
            raise ValueError("latitude and longitude must be provided together")
        if self.latitude is not None and self.location_status is not None:
            raise ValueError("location_status cannot be set when coordinates are supplied")
        return self


class IncidentPatch(Strict):
    reported_location_text: str | None = Field(default=None, max_length=500)
    status: Literal["processing", "awaiting_review", "ready_for_dispatch", "completed", "cancelled"] | None = None

    @model_validator(mode="after")
    def _nonempty(self):
        if self.reported_location_text is None and self.status is None:
            raise ValueError("at least one field must be provided")
        return self


class ClassifyRequest(Strict):
    scenario: Literal["crowd", "protest", "crime_scene"]
    operator_confirmed: bool
    reason: str | None = Field(default=None, max_length=500)


class ResolveLocationRequest(Coordinates):
    operator_confirmed: bool
    reason: str | None = Field(default=None, max_length=500)


class DispatchCreate(Strict):
    mode: str = Field(max_length=32)
    target: Coordinates | None = None
    operator_confirmed: bool = False


class ReportInput(Strict):
    source: Literal["walkie_talkie", "public_info"] = "walkie_talkie"
    transcript: str = Field(min_length=1, max_length=5000)
    reported_at: datetime | None = None
    reported_by: str | None = Field(default=None, max_length=64)  # accepted but ignored: actor comes from the token
    video_feed_id: str | None = Field(default=None, max_length=36)  # optional registered CCTV feed to analyse


class VideoFeedInput(Strict):
    source_type: Literal["cctv", "drone_feed"] = "cctv"
    label: str = Field(min_length=1, max_length=120)
    stream_uri: str = Field(min_length=1, max_length=1024)
    location: Coordinates | None = None
    location_verified: bool = False  # camera position may be used only when marked verified


class PublicTipInput(Strict):
    text: str = Field(min_length=1, max_length=2000)
    reported_at: datetime | None = None
    location_text: str | None = Field(default=None, max_length=500)
    incident_id: str | None = Field(default=None, max_length=36)  # attach the tip to an existing incident


class DensityAnalysisRequest(Strict):
    input_id: str | None = Field(default=None, max_length=36)  # feed to analyse; default: the incident's associated feed
    sources: list[Literal["cctv", "cell_tower"]] = Field(default_factory=lambda: ["cctv"], min_length=1, max_length=2)
    cell_tower_scale: float | None = Field(default=None, ge=0.05, le=5.0)  # demo knob for the simulated cell-tower estimate


class TranscriptEntry(Strict):
    transcript: str = Field(min_length=1, max_length=5000)


class ReportCreate(Strict):
    scenario: Literal["crowd", "protest", "crime_scene"] | None = None


class ReportShareBody(Strict):
    shared_with: list[str] = Field(min_length=1, max_length=20)  # field officer user ids or usernames


class ApprovalRequestBody(Strict):
    action_type: Literal["face_match"] = "face_match"
    reason: str = Field(min_length=1, max_length=500)
    ttl_minutes: int = Field(default=60, ge=1, le=240)


class ApprovalDecision(Strict):
    decision: Literal["approved", "rejected"]
    reason: str = Field(min_length=1, max_length=500)


class FaceMatchJobCreate(Strict):
    approval_id: str = Field(max_length=36)
    watchlist_reference: str = Field(min_length=1, max_length=200)

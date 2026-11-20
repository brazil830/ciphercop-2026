"""Single place that decides what each scenario may do. Routes call this; clients never choose capabilities.

Face matching is possible only for crime_scene AND the FACE_MATCH_ENABLED flag AND a valid supervisor approval
(the approval itself is verified by the approvals routes). Crowd and protest never allow it.
"""
from app.core.config import Settings, get_settings

FACE_MATCH_SCENARIOS = frozenset({"crime_scene"})


def scenario_allows_face_match(scenario: str | None) -> bool:
    """Scenario-level eligibility only (no flag/approval)."""
    return scenario in FACE_MATCH_SCENARIOS


def face_match_possible(scenario: str | None, settings: Settings | None = None) -> bool:
    return scenario_allows_face_match(scenario) and (settings or get_settings()).face_match_enabled


def capabilities(scenario: str | None, settings: Settings | None = None) -> dict:
    return {
        "density_analysis": scenario in ("crowd", "protest", "crime_scene"),
        "perimeter_suggestion": scenario == "crime_scene",
        "face_match_possible": face_match_possible(scenario, settings),
        "face_match_requires_supervisor_approval": True,
    }

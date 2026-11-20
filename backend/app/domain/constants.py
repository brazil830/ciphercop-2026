ROLES = ("operator", "field_officer", "supervisor", "admin")
SCENARIOS = ("crowd", "protest", "crime_scene")
INCIDENT_STATUSES = ("received", "processing", "awaiting_review", "ready_for_dispatch", "dispatched", "completed", "failed", "cancelled")
LOCATION_STATUSES = ("unresolved", "ambiguous", "resolved", "operator_confirmed")
SOURCE_TYPES = ("walkie_talkie", "cctv", "public_info", "cell_tower", "drone_feed")
PROCESSING_STATUSES = ("queued", "running", "succeeded", "failed", "needs_review")
DISPATCH_STATUSES = ("queued", "takeoff", "en_route", "on_station", "returning", "completed", "failed", "cancelled")
DISPATCH_TERMINAL = ("completed", "failed", "cancelled")
APPROVAL_STATUSES = ("pending", "approved", "rejected", "expired", "revoked")
AUDIT_RESULTS = ("success", "denied", "failure")
REVIEW_STATUSES = ("unreviewed", "accepted", "rejected", "corrected")
DENSITY_LEVELS = ("low", "medium", "high")
DENSITY_SOURCES = ("cctv", "drone_feed", "cell_tower")
FACE_MATCH_JOB_STATUSES = ("queued", "running", "completed", "failed", "cancelled")

SOURCE_PRIORITY = {"walkie_talkie": 1, "cctv": 2, "drone_feed": 2, "public_info": 3, "cell_tower": 3}
FACE_MATCH_ACTION = "face_match"

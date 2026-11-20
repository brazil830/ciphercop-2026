"""initial schema

Revision ID: 0001
Revises:
Create Date: 2026-01-01
"""
from alembic import op

from app.core.config import get_settings
from app.infrastructure.database.models import Base

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None

# Tables carrying a PostGIS geography column, derived from the lat/lon float columns:
# (table, geography column, latitude column, longitude column)
GEOGRAPHY_COLUMNS = [
    ("incidents", "location", "latitude", "longitude"),
    ("dispatches", "target", "target_latitude", "target_longitude"),
    ("telemetry_points", "location", "latitude", "longitude"),
]


def _tables(include_face_match: bool):
    return [t for t in Base.metadata.sorted_tables if t.name != "face_match_jobs" or include_face_match]


def upgrade() -> None:
    bind = op.get_bind()
    # Initial baseline: created from the model metadata. Later revisions must be explicit operations.
    Base.metadata.create_all(bind, tables=_tables(get_settings().face_match_enabled))

    if bind.dialect.name == "postgresql":
        op.execute("CREATE EXTENSION IF NOT EXISTS postgis")
        for table, geo, lat, lon in GEOGRAPHY_COLUMNS:
            op.execute(
                f"ALTER TABLE {table} ADD COLUMN {geo} geography(Point,4326) GENERATED ALWAYS AS ("
                f"CASE WHEN {lat} IS NOT NULL AND {lon} IS NOT NULL "
                f"THEN ST_SetSRID(ST_MakePoint({lon}, {lat}), 4326)::geography END) STORED"
            )
            op.execute(f"CREATE INDEX {table}_{geo}_gix ON {table} USING GIST ({geo})")


def downgrade() -> None:
    bind = op.get_bind()
    Base.metadata.drop_all(bind)

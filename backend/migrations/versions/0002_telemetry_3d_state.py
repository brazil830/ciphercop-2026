"""telemetry 3D state columns

Revision ID: 0002
Revises: 0001
Create Date: 2026-01-02
"""
import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None

COLUMNS = ("east_m", "north_m", "climb_rate_mps", "camera_pitch_deg", "flight_time_s")


def upgrade() -> None:
    existing = {c["name"] for c in sa.inspect(op.get_bind()).get_columns("telemetry_points")}
    for name in COLUMNS:  # a fresh database already has them from the 0001 baseline (built from current metadata)
        if name not in existing:
            op.add_column("telemetry_points", sa.Column(name, sa.Float(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("telemetry_points") as batch:
        for name in COLUMNS:
            batch.drop_column(name)

"""Basins, aquifers and weekly drought maps.

Revision ID: 0008
Revises: 0007
Create Date: 2026-12-20
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from geoalchemy2 import Geometry

revision: str = "0008"
down_revision: str | None = "0007"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    now = sa.text("now()")
    at = sa.DateTime(timezone=True)
    # GeoAlchemy adds an index on each geometry.
    op.create_table(
        "area",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("kind", sa.String(32), nullable=False),
        sa.Column("name", sa.String(), nullable=False),
        sa.Column("geom", Geometry("MULTIPOLYGON", srid=4326), nullable=False),
        sa.Column("created_at", at, server_default=now, nullable=False),
        sa.Column("updated_at", at, server_default=now, nullable=False),
        sa.UniqueConstraint("kind", "name", name="uq_area_kind"),
    )
    op.create_table(
        "drought_area",
        sa.Column("week", sa.Date(), primary_key=True),
        sa.Column("level", sa.Integer(), primary_key=True, autoincrement=False),
        sa.Column("geom", Geometry("MULTIPOLYGON", srid=4326), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("drought_area")
    op.drop_table("area")

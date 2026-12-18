"""Site catalog, observations and ingestion runs.

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-18
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from geoalchemy2 import Geometry

revision: str = "0002"
down_revision: str | None = "0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "site",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("source", sa.String(32), nullable=False),
        sa.Column("source_id", sa.String(), nullable=False),
        sa.Column("series_id", sa.String(), nullable=True),
        sa.Column("site_type", sa.String(32), nullable=False),
        sa.Column("name", sa.String(), nullable=False),
        sa.Column(
            "geom", Geometry("POINT", srid=4326, spatial_index=False), nullable=False
        ),
        sa.Column("unit", sa.String(), nullable=False),
        sa.Column("url", sa.String(), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id", name="pk_site"),
        sa.UniqueConstraint("source", "source_id", "site_type", name="uq_site_source"),
    )
    op.create_index("ix_site_site_type", "site", ["site_type"])

    op.create_table(
        "observation",
        sa.Column("site_id", sa.Integer(), nullable=False),
        sa.Column("observed_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("value", sa.Float(), nullable=False),
        sa.Column("qualifier", sa.String(), nullable=True),
        sa.ForeignKeyConstraint(
            ["site_id"],
            ["site.id"],
            name="fk_observation_site_id_site",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("site_id", "observed_at", name="pk_observation"),
    )

    op.create_table(
        "ingestion_run",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("source", sa.String(32), nullable=False),
        sa.Column("kind", sa.String(32), nullable=False),
        sa.Column("status", sa.String(32), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("row_count", sa.Integer(), nullable=False),
        sa.Column("error", sa.String(), nullable=True),
        sa.PrimaryKeyConstraint("id", name="pk_ingestion_run"),
    )
    op.create_index(
        "ix_ingestion_run_source_kind_started_at",
        "ingestion_run",
        ["source", "kind", "started_at"],
    )


def downgrade() -> None:
    op.drop_table("ingestion_run")
    op.drop_table("observation")
    op.drop_table("site")

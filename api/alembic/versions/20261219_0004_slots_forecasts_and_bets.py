"""Weeks in three-hour steps, forecasts and bets.

Revision ID: 0004
Revises: 0003
Create Date: 2026-12-19
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0004"
down_revision: str | None = "0003"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # Only a copy of app/data/history.csv, which now has the steps. The ingest worker
    # loads it again.
    op.execute("DELETE FROM site_week")
    op.add_column("site_week", sa.Column("slots", sa.ARRAY(sa.Float()), nullable=False))
    op.create_table(
        "site_forecast",
        sa.Column("site_id", sa.Integer(), nullable=False),
        sa.Column("week", sa.Date(), nullable=False),
        sa.Column("first", sa.Float(), nullable=False),
        sa.Column("lowest", sa.Float(), nullable=False),
        sa.Column("highest", sa.Float(), nullable=False),
        sa.Column("total", sa.Float(), nullable=False),
        sa.Column("slots", sa.ARRAY(sa.Float()), nullable=False),
        sa.ForeignKeyConstraint(
            ["site_id"],
            ["site.id"],
            name=op.f("fk_site_forecast_site_id_site"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("site_id", "week", name=op.f("pk_site_forecast")),
    )
    op.create_index(op.f("ix_site_forecast_week"), "site_forecast", ["week"])
    op.create_table(
        "replay_bet",
        sa.Column("replay_id", sa.Integer(), nullable=False),
        sa.Column("turn", sa.Integer(), nullable=False),
        sa.Column("site_id", sa.Integer(), nullable=False),
        sa.Column("over", sa.Boolean(), nullable=False),
        sa.Column("line", sa.Float(), nullable=False),
        sa.ForeignKeyConstraint(
            ["replay_id"],
            ["replay.id"],
            name=op.f("fk_replay_bet_replay_id_replay"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["site_id"], ["site.id"], name=op.f("fk_replay_bet_site_id_site")
        ),
        sa.PrimaryKeyConstraint(
            "replay_id", "turn", "site_id", name=op.f("pk_replay_bet")
        ),
    )


def downgrade() -> None:
    op.drop_table("replay_bet")
    op.drop_table("site_forecast")
    op.drop_column("site_week", "slots")

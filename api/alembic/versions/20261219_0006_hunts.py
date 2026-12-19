"""Scavenger hunts.

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-19
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0006"
down_revision: str | None = "0005"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "hunt",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("week", sa.Date(), nullable=True),
        sa.Column("player_sub", sa.String(), nullable=True),
        sa.Column("clues", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_hunt")),
        sa.UniqueConstraint("week", name=op.f("uq_hunt_week")),
    )
    op.create_index(op.f("ix_hunt_player_sub"), "hunt", ["player_sub"], unique=False)
    op.create_table(
        "hunt_move",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("hunt_id", sa.Integer(), nullable=False),
        sa.Column("player_sub", sa.String(), nullable=False),
        sa.Column("clue", sa.Integer(), nullable=False),
        sa.Column(
            "kind",
            sa.Enum(
                "guess", "hint", "reveal", name="movekind", native_enum=False, length=32
            ),
            nullable=False,
        ),
        sa.Column("site_id", sa.Integer(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["hunt_id"],
            ["hunt.id"],
            name=op.f("fk_hunt_move_hunt_id_hunt"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["site_id"],
            ["site.id"],
            name=op.f("fk_hunt_move_site_id_site"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_hunt_move")),
    )
    op.create_index(
        "uq_hunt_move_guess",
        "hunt_move",
        ["hunt_id", "player_sub", "clue", "site_id"],
        unique=True,
    )
    op.create_index(
        "uq_hunt_move_once",
        "hunt_move",
        ["hunt_id", "player_sub", "clue", "kind"],
        unique=True,
        postgresql_where=sa.text("kind <> 'guess'"),
    )


def downgrade() -> None:
    op.drop_index(
        "uq_hunt_move_once",
        table_name="hunt_move",
        postgresql_where=sa.text("kind <> 'guess'"),
    )
    op.drop_index("uq_hunt_move_guess", table_name="hunt_move")
    op.drop_table("hunt_move")
    op.drop_index(op.f("ix_hunt_player_sub"), table_name="hunt")
    op.drop_table("hunt")

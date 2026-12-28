"""Add end-to-end booking details, players roster, and richer Stumps-style match metadata.

Revision ID: 0002_e2e_scoring_booking
Revises: 0001_initial_schema_and_rls
Create Date: 2026-12-27
"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0002_e2e_scoring_booking"
down_revision: Union[str, None] = "0001_initial_schema_and_rls"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Booking customer & payment metadata
    op.add_column("bookings", sa.Column("booking_code", sa.String(length=32), nullable=True))
    op.add_column("bookings", sa.Column("customer_name", sa.String(length=160), nullable=True))
    op.add_column("bookings", sa.Column("customer_phone", sa.String(length=32), nullable=True))
    op.add_column("bookings", sa.Column("team_name", sa.String(length=140), nullable=True))
    op.add_column("bookings", sa.Column("notes", sa.String(length=500), nullable=True))
    op.add_column("bookings", sa.Column("payment_ref", sa.String(length=120), nullable=True))
    op.create_index("ix_bookings_booking_code", "bookings", ["booking_code"])

    # Tenant-scoped players roster
    op.create_table(
        "players",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("tenant_id", sa.String(length=36), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False),
        sa.Column("team_id", sa.String(length=36), sa.ForeignKey("teams.id", ondelete="SET NULL"), nullable=True),
        sa.Column("full_name", sa.String(length=140), nullable=False),
        sa.Column("jersey_number", sa.Integer(), nullable=True),
        sa.Column("role", sa.String(length=32), nullable=False, server_default="all_rounder"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_players_tenant_id", "players", ["tenant_id"])
    op.create_index("ix_players_team_id", "players", ["team_id"])

    # Richer match metadata for Stumps-style live scoring
    op.add_column("matches", sa.Column("team_a_name", sa.String(length=140), nullable=True))
    op.add_column("matches", sa.Column("team_b_name", sa.String(length=140), nullable=True))
    op.add_column("matches", sa.Column("venue_name", sa.String(length=160), nullable=True))
    op.add_column("matches", sa.Column("batting_first_team_id", sa.String(length=36), nullable=True))
    op.add_column("matches", sa.Column("player_of_the_match", sa.String(length=140), nullable=True))
    op.add_column("matches", sa.Column("match_notes", sa.String(length=500), nullable=True))

    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute("ALTER TABLE players ENABLE ROW LEVEL SECURITY;")
        op.execute("ALTER TABLE players FORCE ROW LEVEL SECURITY;")
        op.execute(
            """
            CREATE POLICY players_tenant_isolation ON players
            USING (tenant_id = current_setting('app.tenant_id', true))
            WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
            """
        )


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute("DROP POLICY IF EXISTS players_tenant_isolation ON players;")

    op.drop_column("matches", "match_notes")
    op.drop_column("matches", "player_of_the_match")
    op.drop_column("matches", "batting_first_team_id")
    op.drop_column("matches", "venue_name")
    op.drop_column("matches", "team_b_name")
    op.drop_column("matches", "team_a_name")

    op.drop_index("ix_players_team_id", table_name="players")
    op.drop_index("ix_players_tenant_id", table_name="players")
    op.drop_table("players")

    op.drop_index("ix_bookings_booking_code", table_name="bookings")
    op.drop_column("bookings", "payment_ref")
    op.drop_column("bookings", "notes")
    op.drop_column("bookings", "team_name")
    op.drop_column("bookings", "customer_phone")
    op.drop_column("bookings", "customer_name")
    op.drop_column("bookings", "booking_code")

"""Initial multi-tenant schema, double-booking constraints, and PostgreSQL RLS policies.

Revision ID: 0001_initial_schema_and_rls
Revises:
Create Date: 2026-12-27
"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0001_initial_schema_and_rls"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TENANT_SCOPED_TABLES = [
    "tenant_memberships",
    "grounds",
    "slots",
    "bookings",
    "tournaments",
    "teams",
    "matches",
    "ball_events",
    "notification_logs",
]


def upgrade() -> None:
    op.create_table(
        "tenants",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("slug", sa.String(length=80), nullable=False, unique=True),
        sa.Column("name", sa.String(length=160), nullable=False),
        sa.Column("timezone", sa.String(length=64), nullable=False, server_default="Asia/Kolkata"),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_tenants_slug", "tenants", ["slug"], unique=True)

    op.create_table(
        "users",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("email", sa.String(length=255), nullable=False, unique=True),
        sa.Column("full_name", sa.String(length=160), nullable=False),
        sa.Column("phone", sa.String(length=32), nullable=True),
        sa.Column("password_hash", sa.String(length=255), nullable=False),
        sa.Column("fcm_token", sa.String(length=512), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_users_email", "users", ["email"], unique=True)

    op.create_table(
        "tenant_memberships",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("tenant_id", sa.String(length=36), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", sa.String(length=36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("role", sa.String(length=40), nullable=False, server_default="player"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("tenant_id", "user_id", name="uq_tenant_membership_user"),
    )
    op.create_index("ix_tenant_memberships_tenant_id", "tenant_memberships", ["tenant_id"])

    op.create_table(
        "grounds",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("tenant_id", sa.String(length=36), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False),
        sa.Column("name", sa.String(length=160), nullable=False),
        sa.Column("location", sa.String(length=240), nullable=False),
        sa.Column("surface", sa.String(length=32), nullable=False, server_default="turf"),
        sa.Column("hourly_rate", sa.Numeric(10, 2), nullable=False),
        sa.Column("currency", sa.String(length=8), nullable=False, server_default="INR"),
        sa.Column("has_floodlights", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("is_published", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_grounds_tenant_id", "grounds", ["tenant_id"])

    op.create_table(
        "slots",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("tenant_id", sa.String(length=36), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False),
        sa.Column("ground_id", sa.String(length=36), sa.ForeignKey("grounds.id", ondelete="CASCADE"), nullable=False),
        sa.Column("start_time", sa.DateTime(timezone=True), nullable=False),
        sa.Column("end_time", sa.DateTime(timezone=True), nullable=False),
        sa.Column("price", sa.Numeric(10, 2), nullable=False),
        sa.Column("is_blocked", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("ground_id", "start_time", "end_time", name="uq_ground_slot_window"),
        sa.CheckConstraint("end_time > start_time", name="ck_slot_valid_window"),
    )
    op.create_index("ix_slots_tenant_id", "slots", ["tenant_id"])
    op.create_index("ix_slots_start_time", "slots", ["start_time"])

    op.create_table(
        "bookings",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("tenant_id", sa.String(length=36), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False),
        sa.Column("ground_id", sa.String(length=36), sa.ForeignKey("grounds.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("slot_id", sa.String(length=36), sa.ForeignKey("slots.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("booked_by_user_id", sa.String(length=36), sa.ForeignKey("users.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("status", sa.String(length=24), nullable=False, server_default="HELD"),
        sa.Column("amount", sa.Numeric(10, 2), nullable=False),
        sa.Column("currency", sa.String(length=8), nullable=False, server_default="INR"),
        sa.Column("hold_expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("confirmed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("cancelled_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("refund_status", sa.String(length=32), nullable=True),
        sa.Column("idempotency_key", sa.String(length=128), nullable=False),
        sa.Column("reminder_24h_sent", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("reminder_2h_sent", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("tenant_id", "idempotency_key", name="uq_booking_idempotency"),
    )
    op.create_index("ix_bookings_tenant_id", "bookings", ["tenant_id"])
    op.create_index("ix_bookings_slot_id", "bookings", ["slot_id"])
    op.create_index("ix_bookings_status", "bookings", ["status"])

    op.create_table(
        "tournaments",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("tenant_id", sa.String(length=36), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False),
        sa.Column("name", sa.String(length=180), nullable=False),
        sa.Column("format", sa.String(length=32), nullable=False, server_default="round_robin"),
        sa.Column("match_format", sa.String(length=24), nullable=False, server_default="T20"),
        sa.Column("overs_per_innings", sa.Integer(), nullable=False, server_default="20"),
        sa.Column("balls_per_over", sa.Integer(), nullable=False, server_default="6"),
        sa.Column("players_per_side", sa.Integer(), nullable=False, server_default="11"),
        sa.Column("status", sa.String(length=24), nullable=False, server_default="ACTIVE"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_tournaments_tenant_id", "tournaments", ["tenant_id"])

    op.create_table(
        "teams",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("tenant_id", sa.String(length=36), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False),
        sa.Column("tournament_id", sa.String(length=36), sa.ForeignKey("tournaments.id", ondelete="CASCADE"), nullable=False),
        sa.Column("name", sa.String(length=140), nullable=False),
        sa.Column("short_code", sa.String(length=10), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_teams_tenant_id", "teams", ["tenant_id"])

    op.create_table(
        "matches",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("tenant_id", sa.String(length=36), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False),
        sa.Column("tournament_id", sa.String(length=36), sa.ForeignKey("tournaments.id", ondelete="SET NULL"), nullable=True),
        sa.Column("ground_id", sa.String(length=36), sa.ForeignKey("grounds.id", ondelete="SET NULL"), nullable=True),
        sa.Column("team_a_id", sa.String(length=36), sa.ForeignKey("teams.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("team_b_id", sa.String(length=36), sa.ForeignKey("teams.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("scheduled_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("status", sa.String(length=24), nullable=False, server_default="SCHEDULED"),
        sa.Column("match_format", sa.String(length=24), nullable=False, server_default="T20"),
        sa.Column("overs_per_innings", sa.Integer(), nullable=False, server_default="20"),
        sa.Column("balls_per_over", sa.Integer(), nullable=False, server_default="6"),
        sa.Column("players_per_side", sa.Integer(), nullable=False, server_default="11"),
        sa.Column("allow_consecutive_overs", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("free_hit_on_no_ball", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("round_label", sa.String(length=64), nullable=False, server_default="League"),
        sa.Column("toss_winner_team_id", sa.String(length=36), nullable=True),
        sa.Column("toss_decision", sa.String(length=16), nullable=True),
        sa.Column("winner_team_id", sa.String(length=36), nullable=True),
        sa.Column("result_text", sa.String(length=240), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_matches_tenant_id", "matches", ["tenant_id"])

    op.create_table(
        "ball_events",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("tenant_id", sa.String(length=36), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False),
        sa.Column("match_id", sa.String(length=36), sa.ForeignKey("matches.id", ondelete="CASCADE"), nullable=False),
        sa.Column("client_event_id", sa.String(length=64), nullable=False),
        sa.Column("sequence_no", sa.Integer(), nullable=False),
        sa.Column("event_type", sa.String(length=32), nullable=False, server_default="DELIVERY"),
        sa.Column("innings_number", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("striker_id", sa.String(length=64), nullable=False),
        sa.Column("non_striker_id", sa.String(length=64), nullable=False),
        sa.Column("bowler_id", sa.String(length=64), nullable=False),
        sa.Column("runs_off_bat", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("extra_type", sa.String(length=16), nullable=False, server_default="NONE"),
        sa.Column("extra_runs", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("overthrow_runs", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("is_wicket", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("dismissal_type", sa.String(length=32), nullable=True),
        sa.Column("dismissed_batter_id", sa.String(length=64), nullable=True),
        sa.Column("fielder_id", sa.String(length=64), nullable=True),
        sa.Column("next_batter_id", sa.String(length=64), nullable=True),
        sa.Column("replaces_event_id", sa.String(length=36), nullable=True),
        sa.Column("revised_target", sa.Integer(), nullable=True),
        sa.Column("revised_overs", sa.Float(), nullable=True),
        sa.Column("allow_consecutive_override", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("is_voided", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("commentary", sa.String(length=500), nullable=True),
        sa.Column("recorded_by_user_id", sa.String(length=36), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("tenant_id", "match_id", "client_event_id", name="uq_ball_event_idempotency"),
    )
    op.create_index("ix_ball_events_tenant_id", "ball_events", ["tenant_id"])
    op.create_index("ix_ball_events_match_id", "ball_events", ["match_id"])

    op.create_table(
        "notification_logs",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("tenant_id", sa.String(length=36), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False),
        sa.Column("channel", sa.String(length=24), nullable=False),
        sa.Column("template_name", sa.String(length=120), nullable=True),
        sa.Column("recipient_masked", sa.String(length=64), nullable=False),
        sa.Column("provider_message_id", sa.String(length=160), nullable=True),
        sa.Column("status", sa.String(length=24), nullable=False, server_default="queued"),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("payload_summary", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("provider_message_id", name="uq_notification_provider_msg_id"),
    )
    op.create_index("ix_notification_logs_tenant_id", "notification_logs", ["tenant_id"])

    # PostgreSQL-specific double-booking constraints & Row-Level Security (RLS)
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute("CREATE EXTENSION IF NOT EXISTS btree_gist;")
        # Prevent overlapping slots on the same ground
        op.execute(
            """
            ALTER TABLE slots
            ADD CONSTRAINT ex_slots_no_overlap
            EXCLUDE USING gist (
                ground_id WITH =,
                tstzrange(start_time, end_time, '[)') WITH &&
            );
            """
        )
        # Prevent double active bookings on the same slot
        op.execute(
            """
            CREATE UNIQUE INDEX uq_active_booking_per_slot
            ON bookings (tenant_id, slot_id)
            WHERE status IN ('HELD', 'CONFIRMED');
            """
        )
        # Enforce Row-Level Security on every tenant-scoped table
        for table in TENANT_SCOPED_TABLES:
            op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY;")
            op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY;")
            op.execute(
                f"""
                CREATE POLICY {table}_tenant_isolation ON {table}
                USING (tenant_id = current_setting('app.tenant_id', true))
                WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
                """
            )


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        for table in TENANT_SCOPED_TABLES:
            op.execute(f"DROP POLICY IF EXISTS {table}_tenant_isolation ON {table};")
        op.execute("DROP INDEX IF EXISTS uq_active_booking_per_slot;")
        op.execute("ALTER TABLE slots DROP CONSTRAINT IF EXISTS ex_slots_no_overlap;")

    for table in [
        "notification_logs",
        "ball_events",
        "matches",
        "teams",
        "tournaments",
        "bookings",
        "slots",
        "grounds",
        "tenant_memberships",
        "users",
        "tenants",
    ]:
        op.drop_table(table)

from __future__ import annotations

from sqlalchemy import Boolean, Float, ForeignKey, Integer, JSON, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TenantScopedMixin, TimestampMixin, new_uuid


class BallEvent(Base, TenantScopedMixin, TimestampMixin):
    """Immutable, append-only Stumps-style scoring event log."""

    __tablename__ = "ball_events"
    __table_args__ = (
        UniqueConstraint("tenant_id", "match_id", "client_event_id", name="uq_ball_event_idempotency"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    match_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("matches.id", ondelete="CASCADE"), index=True, nullable=False
    )
    client_event_id: Mapped[str] = mapped_column(String(64), nullable=False)
    sequence_no: Mapped[int] = mapped_column(Integer, index=True, nullable=False)
    event_type: Mapped[str] = mapped_column(String(32), default="DELIVERY", nullable=False)
    innings_number: Mapped[int] = mapped_column(Integer, default=1, nullable=False)

    striker_id: Mapped[str] = mapped_column(String(64), nullable=False)
    non_striker_id: Mapped[str] = mapped_column(String(64), nullable=False)
    bowler_id: Mapped[str] = mapped_column(String(64), nullable=False)

    runs_off_bat: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    extra_type: Mapped[str] = mapped_column(String(16), default="NONE", nullable=False)
    extra_runs: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    overthrow_runs: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    is_wicket: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    dismissal_type: Mapped[str | None] = mapped_column(String(32), nullable=True)
    dismissed_batter_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    fielder_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    next_batter_id: Mapped[str | None] = mapped_column(String(64), nullable=True)

    replaces_event_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    revised_target: Mapped[int | None] = mapped_column(Integer, nullable=True)
    revised_overs: Mapped[float | None] = mapped_column(Float, nullable=True)
    allow_consecutive_override: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    is_voided: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    commentary: Mapped[str | None] = mapped_column(String(500), nullable=True)
    recorded_by_user_id: Mapped[str | None] = mapped_column(String(36), nullable=True)


class MatchScore(Base, TenantScopedMixin, TimestampMixin):
    """Persisted canonical match score snapshot (JSON + indexed summary columns)."""

    __tablename__ = "match_score"
    __table_args__ = (
        UniqueConstraint("tenant_id", "match_id", name="uq_match_score_tenant_match"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    match_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("matches.id", ondelete="CASCADE"), index=True, nullable=False
    )
    status: Mapped[str] = mapped_column(String(24), default="LIVE", nullable=False)
    current_innings: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    result_text: Mapped[str | None] = mapped_column(String(255), nullable=True)

    innings_1_runs: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    innings_1_wickets: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    innings_1_overs: Mapped[str] = mapped_column(String(16), default="0.0", nullable=False)

    innings_2_runs: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    innings_2_wickets: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    innings_2_overs: Mapped[str] = mapped_column(String(16), default="0.0", nullable=False)

    event_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    snapshot_json: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)

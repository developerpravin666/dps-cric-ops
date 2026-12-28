from __future__ import annotations

from datetime import datetime
from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TenantScopedMixin, TimestampMixin, new_uuid


class Tournament(Base, TenantScopedMixin, TimestampMixin):
    __tablename__ = "tournaments"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    name: Mapped[str] = mapped_column(String(180), nullable=False)
    format: Mapped[str] = mapped_column(String(32), default="round_robin", nullable=False)
    match_format: Mapped[str] = mapped_column(String(24), default="T20", nullable=False)
    overs_per_innings: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    balls_per_over: Mapped[int] = mapped_column(Integer, default=6, nullable=False)
    players_per_side: Mapped[int] = mapped_column(Integer, default=11, nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="ACTIVE", nullable=False)


class Team(Base, TenantScopedMixin, TimestampMixin):
    __tablename__ = "teams"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    tournament_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("tournaments.id", ondelete="CASCADE"), index=True, nullable=False
    )
    name: Mapped[str] = mapped_column(String(140), nullable=False)
    short_code: Mapped[str] = mapped_column(String(10), nullable=False)


class Player(Base, TenantScopedMixin, TimestampMixin):
    __tablename__ = "players"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    team_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("teams.id", ondelete="SET NULL"), index=True, nullable=True
    )
    full_name: Mapped[str] = mapped_column(String(140), nullable=False)
    nickname: Mapped[str | None] = mapped_column(String(80), nullable=True)
    jersey_number: Mapped[int | None] = mapped_column(Integer, nullable=True)
    role: Mapped[str] = mapped_column(String(32), default="all_rounder", nullable=False)


class Match(Base, TenantScopedMixin, TimestampMixin):
    __tablename__ = "matches"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    tournament_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("tournaments.id", ondelete="SET NULL"), index=True, nullable=True
    )
    ground_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("grounds.id", ondelete="SET NULL"), nullable=True
    )
    team_a_id: Mapped[str] = mapped_column(String(36), ForeignKey("teams.id", ondelete="RESTRICT"), nullable=False)
    team_b_id: Mapped[str] = mapped_column(String(36), ForeignKey("teams.id", ondelete="RESTRICT"), nullable=False)
    team_a_name: Mapped[str | None] = mapped_column(String(140), nullable=True)
    team_b_name: Mapped[str | None] = mapped_column(String(140), nullable=True)
    venue_name: Mapped[str | None] = mapped_column(String(160), nullable=True)
    scheduled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    status: Mapped[str] = mapped_column(String(24), default="SCHEDULED", index=True, nullable=False)
    match_format: Mapped[str] = mapped_column(String(24), default="T20", nullable=False)
    overs_per_innings: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    balls_per_over: Mapped[int] = mapped_column(Integer, default=6, nullable=False)
    players_per_side: Mapped[int] = mapped_column(Integer, default=11, nullable=False)
    allow_consecutive_overs: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    free_hit_on_no_ball: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    round_label: Mapped[str] = mapped_column(String(64), default="League", nullable=False)
    toss_winner_team_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    toss_decision: Mapped[str | None] = mapped_column(String(16), nullable=True)
    batting_first_team_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    winner_team_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    result_text: Mapped[str | None] = mapped_column(String(240), nullable=True)
    player_of_the_match: Mapped[str | None] = mapped_column(String(140), nullable=True)
    match_notes: Mapped[str | None] = mapped_column(String(500), nullable=True)

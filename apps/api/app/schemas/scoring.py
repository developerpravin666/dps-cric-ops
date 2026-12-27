from __future__ import annotations

from typing import Literal
from pydantic import BaseModel, ConfigDict, Field

ExtraType = Literal["NONE", "WIDE", "NO_BALL", "BYE", "LEG_BYE", "PENALTY"]
DismissalType = Literal[
    "BOWLED",
    "CAUGHT",
    "LBW",
    "RUN_OUT",
    "STUMPED",
    "HIT_WICKET",
    "RETIRED_HURT",
    "RETIRED_OUT",
    "OBSTRUCTING_FIELD",
]
BallEventType = Literal[
    "DELIVERY",
    "UNDO",
    "EDIT",
    "SWAP_STRIKE",
    "CHANGE_BOWLER",
    "RETIRE_HURT",
    "END_INNINGS",
    "START_SUPER_OVER",
    "REVISE_TARGET",
]


class MatchRulesConfig(BaseModel):
    match_format: str = "T20"
    overs_per_innings: int = Field(default=20, ge=1, le=90)
    balls_per_over: int = Field(default=6, ge=4, le=8)
    players_per_side: int = Field(default=11, ge=2, le=15)
    allow_consecutive_overs: bool = False
    free_hit_on_no_ball: bool = True
    wide_penalty_runs: int = 1
    no_ball_penalty_runs: int = 1
    penalty_runs_default: int = 5


class BallEventInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    client_event_id: str = Field(min_length=1, max_length=64)
    event_type: BallEventType = "DELIVERY"
    innings_number: int = Field(default=1, ge=1, le=6)
    striker_id: str = Field(min_length=1, max_length=64)
    non_striker_id: str = Field(min_length=1, max_length=64)
    bowler_id: str = Field(min_length=1, max_length=64)
    runs_off_bat: int = Field(default=0, ge=0, le=7)
    extra_type: ExtraType = "NONE"
    extra_runs: int = Field(default=0, ge=0, le=10)
    overthrow_runs: int = Field(default=0, ge=0, le=10)
    is_wicket: bool = False
    dismissal_type: DismissalType | None = None
    dismissed_batter_id: str | None = Field(default=None, max_length=64)
    fielder_id: str | None = Field(default=None, max_length=64)
    next_batter_id: str | None = Field(default=None, max_length=64)
    replaces_event_id: str | None = Field(default=None, max_length=36)
    revised_target: int | None = Field(default=None, ge=1)
    revised_overs: float | None = Field(default=None, ge=0.1)
    allow_consecutive_override: bool = False
    commentary: str | None = Field(default=None, max_length=500)

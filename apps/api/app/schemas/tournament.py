from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field


class TournamentCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=2, max_length=180)
    format: str = Field(default="round_robin", pattern="^(round_robin|knockout|hybrid)$")
    match_format: str = Field(default="T20", max_length=24)
    overs_per_innings: int = Field(default=20, ge=1, le=90)
    balls_per_over: int = Field(default=6, ge=4, le=8)
    players_per_side: int = Field(default=11, ge=2, le=15)


class TeamResultInput(BaseModel):
    team_id: str
    team_name: str
    runs_scored: int = Field(ge=0)
    legal_balls_faced: int = Field(ge=0)
    all_out: bool = False
    runs_conceded: int = Field(ge=0)
    legal_balls_bowled: int = Field(ge=0)
    opponent_all_out: bool = False
    outcome: str = Field(pattern="^(WIN|LOSS|TIE|NO_RESULT)$")
    wickets_taken: int = Field(default=0, ge=0)


class StandingRowOut(BaseModel):
    team_id: str
    team_name: str
    played: int
    won: int
    lost: int
    tied: int
    no_result: int
    points: int
    runs_scored: int
    overs_faced_decimal: float
    runs_conceded: int
    overs_bowled_decimal: float
    nrr: float

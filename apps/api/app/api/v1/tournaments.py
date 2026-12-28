from __future__ import annotations

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, require_roles, resolve_public_tenant
from app.core.database import get_db
from app.core.errors import AppError
from app.models.tenant import Tenant
from app.models.tournament import Match, Team, Tournament
from app.schemas.tournament import StandingRowOut, TeamResultInput, TournamentCreate
from app.services.tournament_service import (
    compute_standings,
    generate_knockout_bracket,
    generate_round_robin_fixtures,
)

router = APIRouter(prefix="/tournaments", tags=["tournaments"])


class TeamCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=2, max_length=140)
    short_code: str = Field(min_length=2, max_length=10)


@router.get("/public/{tenant_slug}")
async def list_public_tournaments(
    tenant: Tenant = Depends(resolve_public_tenant),
    session: AsyncSession = Depends(get_db),
) -> list[dict]:
    res = await session.execute(
        select(Tournament)
        .where(Tournament.tenant_id == tenant.id)
        .order_by(Tournament.created_at.desc())
    )
    return [
        {
            "id": t.id,
            "name": t.name,
            "format": t.format,
            "match_format": t.match_format,
            "overs_per_innings": t.overs_per_innings,
            "balls_per_over": t.balls_per_over,
            "players_per_side": t.players_per_side,
            "status": t.status,
        }
        for t in res.scalars().all()
    ]


@router.get("/public/{tenant_slug}/{tournament_id}/teams")
async def list_tournament_teams(
    tournament_id: str,
    tenant: Tenant = Depends(resolve_public_tenant),
    session: AsyncSession = Depends(get_db),
) -> list[dict]:
    res = await session.execute(
        select(Team).where(and_(Team.tenant_id == tenant.id, Team.tournament_id == tournament_id))
    )
    return [{"id": t.id, "name": t.name, "short_code": t.short_code} for t in res.scalars().all()]


@router.post("", status_code=201)
async def create_tournament(
    payload: TournamentCreate,
    ctx: AuthContext = Depends(require_roles("tenant_owner", "tenant_admin")),
    session: AsyncSession = Depends(get_db),
) -> dict:
    t = Tournament(
        tenant_id=ctx.tenant_id,
        name=payload.name,
        format=payload.format,
        match_format=payload.match_format,
        overs_per_innings=payload.overs_per_innings,
        balls_per_over=payload.balls_per_over,
        players_per_side=payload.players_per_side,
    )
    session.add(t)
    await session.flush()
    await session.refresh(t)
    out = {"id": t.id, "name": t.name, "format": t.format, "status": t.status}
    await session.commit()
    return out


class TournamentUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=2, max_length=180)
    status: str = Field(default="ACTIVE", pattern="^(ACTIVE|COMPLETED|INACTIVE)$")


@router.put("/{tournament_id}")
async def update_tournament(
    tournament_id: str,
    payload: TournamentUpdate,
    ctx: AuthContext = Depends(require_roles("tenant_owner", "tenant_admin")),
    session: AsyncSession = Depends(get_db),
) -> dict:
    res = await session.execute(
        select(Tournament).where(and_(Tournament.tenant_id == ctx.tenant_id, Tournament.id == tournament_id))
    )
    t = res.scalar_one_or_none()
    if t is None:
        raise AppError("TOURNAMENT_NOT_FOUND", "Tournament not found.", status_code=404)
    t.name = payload.name.strip()
    t.status = payload.status
    await session.flush()
    await session.refresh(t)
    out = {"id": t.id, "name": t.name, "format": t.format, "status": t.status}
    await session.commit()
    return out


@router.delete("/{tournament_id}")
async def delete_tournament(
    tournament_id: str,
    ctx: AuthContext = Depends(require_roles("tenant_owner", "tenant_admin")),
    session: AsyncSession = Depends(get_db),
) -> dict:
    res = await session.execute(
        select(Tournament).where(and_(Tournament.tenant_id == ctx.tenant_id, Tournament.id == tournament_id))
    )
    t = res.scalar_one_or_none()
    if t is None:
        raise AppError("TOURNAMENT_NOT_FOUND", "Tournament not found.", status_code=404)
    await session.delete(t)
    await session.commit()
    return {"deleted": True, "id": tournament_id}


@router.delete("/{tournament_id}/teams/{team_id}")
async def delete_team(
    tournament_id: str,
    team_id: str,
    ctx: AuthContext = Depends(require_roles("tenant_owner", "tenant_admin")),
    session: AsyncSession = Depends(get_db),
) -> dict:
    res = await session.execute(
        select(Team).where(
            and_(Team.tenant_id == ctx.tenant_id, Team.tournament_id == tournament_id, Team.id == team_id)
        )
    )
    team = res.scalar_one_or_none()
    if team is None:
        raise AppError("TEAM_NOT_FOUND", "Team not found.", status_code=404)
    await session.delete(team)
    await session.commit()
    return {"deleted": True, "id": team_id}


@router.post("/{tournament_id}/teams", status_code=201)
async def add_team(
    tournament_id: str,
    payload: TeamCreate,
    ctx: AuthContext = Depends(require_roles("tenant_owner", "tenant_admin")),
    session: AsyncSession = Depends(get_db),
) -> dict:
    t_res = await session.execute(
        select(Tournament).where(and_(Tournament.tenant_id == ctx.tenant_id, Tournament.id == tournament_id))
    )
    if t_res.scalar_one_or_none() is None:
        raise AppError("TOURNAMENT_NOT_FOUND", "Tournament not found.", status_code=404)
    team = Team(
        tenant_id=ctx.tenant_id,
        tournament_id=tournament_id,
        name=payload.name,
        short_code=payload.short_code.upper(),
    )
    session.add(team)
    await session.flush()
    await session.refresh(team)
    out = {"id": team.id, "name": team.name, "short_code": team.short_code}
    await session.commit()
    return out


@router.post("/{tournament_id}/fixtures/generate", status_code=201)
async def generate_fixtures(
    tournament_id: str,
    ctx: AuthContext = Depends(require_roles("tenant_owner", "tenant_admin")),
    session: AsyncSession = Depends(get_db),
) -> dict:
    t_res = await session.execute(
        select(Tournament).where(and_(Tournament.tenant_id == ctx.tenant_id, Tournament.id == tournament_id))
    )
    tournament = t_res.scalar_one_or_none()
    if tournament is None:
        raise AppError("TOURNAMENT_NOT_FOUND", "Tournament not found.", status_code=404)

    teams_res = await session.execute(
        select(Team).where(and_(Team.tenant_id == ctx.tenant_id, Team.tournament_id == tournament_id))
    )
    teams = teams_res.scalars().all()
    if len(teams) < 2:
        raise AppError("INVALID_TOURNAMENT_TEAMS", "Need at least 2 teams to generate fixtures.", status_code=400)

    name_by_id = {tm.id: tm.name for tm in teams}
    team_ids = [tm.id for tm in teams]
    created_matches: list[dict] = []

    if tournament.format == "knockout":
        pairings = generate_knockout_bracket(team_ids)
        for p in pairings:
            m = Match(
                tenant_id=ctx.tenant_id,
                tournament_id=tournament.id,
                team_a_id=p["team_a_id"],
                team_b_id=p["team_b_id"],
                team_a_name=name_by_id[p["team_a_id"]],
                team_b_name=name_by_id[p["team_b_id"]],
                match_format=tournament.match_format,
                overs_per_innings=tournament.overs_per_innings,
                balls_per_over=tournament.balls_per_over,
                players_per_side=tournament.players_per_side,
                round_label=p["round_label"],
                status="SCHEDULED",
            )
            session.add(m)
            await session.flush()
            created_matches.append({"id": m.id, "round_label": m.round_label, "team_a_name": m.team_a_name, "team_b_name": m.team_b_name})
    else:
        rr = generate_round_robin_fixtures(team_ids)
        for idx, (ta, tb) in enumerate(rr, start=1):
            m = Match(
                tenant_id=ctx.tenant_id,
                tournament_id=tournament.id,
                team_a_id=ta,
                team_b_id=tb,
                team_a_name=name_by_id[ta],
                team_b_name=name_by_id[tb],
                match_format=tournament.match_format,
                overs_per_innings=tournament.overs_per_innings,
                balls_per_over=tournament.balls_per_over,
                players_per_side=tournament.players_per_side,
                round_label=f"League Match {idx}",
                status="SCHEDULED",
            )
            session.add(m)
            await session.flush()
            created_matches.append({"id": m.id, "round_label": m.round_label, "team_a_name": m.team_a_name, "team_b_name": m.team_b_name})

    await session.commit()
    return {"tournament_id": tournament.id, "created": len(created_matches), "matches": created_matches}


@router.post("/standings/calculate", response_model=list[StandingRowOut])
async def calculate_standings(
    results: list[TeamResultInput],
    overs_per_innings: int = 20,
    balls_per_over: int = 6,
) -> list[StandingRowOut]:
    rows = compute_standings([r.model_dump() for r in results], overs_per_innings, balls_per_over)
    return [StandingRowOut(**r) for r in rows]


@router.post("/brackets/preview")
async def preview_bracket(team_ids: list[str], format: str = "knockout") -> dict:
    if format == "round_robin":
        return {"format": format, "fixtures": generate_round_robin_fixtures(team_ids)}
    return {"format": format, "fixtures": generate_knockout_bracket(team_ids)}

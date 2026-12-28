from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, get_auth_context, require_roles
from app.core.database import get_db
from app.core.errors import AppError
from app.models.tournament import Match, Player, Team, Tournament

router = APIRouter(prefix="/teams", tags=["teams"])


class TeamCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=2, max_length=140)
    short_code: str = Field(min_length=2, max_length=10)
    tournament_id: str | None = None


class TeamUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=2, max_length=140)
    short_code: str = Field(min_length=2, max_length=10)
    tournament_id: str | None = None


class TeamOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    tenant_id: str
    tournament_id: str
    tournament_name: str | None = None
    name: str
    short_code: str
    player_count: int = 0


async def _resolve_tournament_id(
    session: AsyncSession, tenant_id: str, tournament_id: str | None
) -> str:
    if tournament_id:
        res = await session.execute(
            select(Tournament).where(
                and_(Tournament.tenant_id == tenant_id, Tournament.id == tournament_id)
            )
        )
        t = res.scalar_one_or_none()
        if t is None:
            raise AppError("TOURNAMENT_NOT_FOUND", "Tournament not found.", status_code=404)
        return t.id

    res = await session.execute(
        select(Tournament).where(Tournament.tenant_id == tenant_id).order_by(Tournament.created_at.asc()).limit(1)
    )
    t = res.scalar_one_or_none()
    if t is None:
        t = Tournament(
            tenant_id=tenant_id,
            name="Club Teams",
            format="round_robin",
            match_format="T20",
            overs_per_innings=20,
            balls_per_over=6,
            players_per_side=11,
        )
        session.add(t)
        await session.flush()
    return t.id


@router.get("", response_model=list[TeamOut])
async def list_teams(
    tournament_id: str | None = Query(default=None),
    search: str | None = Query(default=None),
    ctx: AuthContext = Depends(get_auth_context),
    session: AsyncSession = Depends(get_db),
) -> list[TeamOut]:
    conditions = [Team.tenant_id == ctx.tenant_id]
    if tournament_id and tournament_id != "all":
        conditions.append(Team.tournament_id == tournament_id)
    if search and search.strip():
        q = f"%{search.strip().lower()}%"
        conditions.append(
            or_(func.lower(Team.name).like(q), func.lower(Team.short_code).like(q))
        )

    res = await session.execute(
        select(Team, Tournament.name)
        .outerjoin(Tournament, Team.tournament_id == Tournament.id)
        .where(and_(*conditions))
        .order_by(Team.name.asc())
        .limit(200)
    )
    rows = res.all()

    count_res = await session.execute(
        select(Player.team_id, func.count(Player.id))
        .where(and_(Player.tenant_id == ctx.tenant_id, Player.team_id.is_not(None)))
        .group_by(Player.team_id)
    )
    counts = {tid: int(cnt) for tid, cnt in count_res.all()}

    out: list[TeamOut] = []
    for team, t_name in rows:
        item = TeamOut.model_validate(team)
        item.tournament_name = t_name
        item.player_count = counts.get(team.id, 0)
        out.append(item)
    return out


@router.get("/{team_id}", response_model=TeamOut)
async def get_team(
    team_id: str,
    ctx: AuthContext = Depends(get_auth_context),
    session: AsyncSession = Depends(get_db),
) -> TeamOut:
    res = await session.execute(
        select(Team, Tournament.name)
        .outerjoin(Tournament, Team.tournament_id == Tournament.id)
        .where(and_(Team.tenant_id == ctx.tenant_id, Team.id == team_id))
    )
    row = res.first()
    if row is None:
        raise AppError("TEAM_NOT_FOUND", "Team not found.", status_code=404)
    team, t_name = row
    item = TeamOut.model_validate(team)
    item.tournament_name = t_name
    return item


@router.post("", response_model=TeamOut, status_code=201)
async def create_team(
    payload: TeamCreateRequest,
    ctx: AuthContext = Depends(require_roles("tenant_owner", "tenant_admin", "scorer")),
    session: AsyncSession = Depends(get_db),
) -> TeamOut:
    name = payload.name.strip()
    dup = await session.execute(
        select(Team).where(
            and_(Team.tenant_id == ctx.tenant_id, func.lower(Team.name) == name.lower())
        )
    )
    if dup.scalar_one_or_none() is not None:
        raise AppError("TEAM_EXISTS", f"Team '{name}' already exists.", status_code=409)

    tournament_id = await _resolve_tournament_id(session, ctx.tenant_id, payload.tournament_id)
    team = Team(
        tenant_id=ctx.tenant_id,
        tournament_id=tournament_id,
        name=name,
        short_code=payload.short_code.strip().upper(),
    )
    session.add(team)
    await session.flush()
    await session.refresh(team)
    out = TeamOut.model_validate(team)
    await session.commit()
    return out


@router.put("/{team_id}", response_model=TeamOut)
async def update_team(
    team_id: str,
    payload: TeamUpdateRequest,
    ctx: AuthContext = Depends(require_roles("tenant_owner", "tenant_admin", "scorer")),
    session: AsyncSession = Depends(get_db),
) -> TeamOut:
    res = await session.execute(
        select(Team).where(and_(Team.tenant_id == ctx.tenant_id, Team.id == team_id))
    )
    team = res.scalar_one_or_none()
    if team is None:
        raise AppError("TEAM_NOT_FOUND", "Team not found.", status_code=404)

    name = payload.name.strip()
    dup = await session.execute(
        select(Team).where(
            and_(
                Team.tenant_id == ctx.tenant_id,
                Team.id != team_id,
                func.lower(Team.name) == name.lower(),
            )
        )
    )
    if dup.scalar_one_or_none() is not None:
        raise AppError("TEAM_EXISTS", f"Team '{name}' already exists.", status_code=409)

    team.name = name
    team.short_code = payload.short_code.strip().upper()
    if payload.tournament_id:
        team.tournament_id = await _resolve_tournament_id(session, ctx.tenant_id, payload.tournament_id)

    await session.flush()
    await session.refresh(team)
    out = TeamOut.model_validate(team)
    await session.commit()
    return out


@router.delete("/{team_id}")
async def delete_team(
    team_id: str,
    ctx: AuthContext = Depends(require_roles("tenant_owner", "tenant_admin")),
    session: AsyncSession = Depends(get_db),
) -> dict:
    res = await session.execute(
        select(Team).where(and_(Team.tenant_id == ctx.tenant_id, Team.id == team_id))
    )
    team = res.scalar_one_or_none()
    if team is None:
        raise AppError("TEAM_NOT_FOUND", "Team not found.", status_code=404)

    has_match = (
        await session.execute(
            select(Match.id)
            .where(
                and_(
                    Match.tenant_id == ctx.tenant_id,
                    or_(Match.team_a_id == team_id, Match.team_b_id == team_id),
                )
            )
            .limit(1)
        )
    ).scalar_one_or_none()
    if has_match is not None:
        raise AppError(
            "TEAM_HAS_MATCHES",
            "Cannot delete a team that is linked to existing matches.",
            status_code=409,
        )

    # Detach assigned players before deleting
    p_res = await session.execute(
        select(Player).where(and_(Player.tenant_id == ctx.tenant_id, Player.team_id == team_id))
    )
    for player in p_res.scalars().all():
        player.team_id = None

    await session.delete(team)
    await session.commit()
    return {"deleted": True, "id": team_id}

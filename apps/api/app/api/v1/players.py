from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, get_auth_context, require_roles
from app.core.database import get_db
from app.core.errors import AppError
from app.models.tournament import Player, Team

router = APIRouter(prefix="/players", tags=["players"])

PlayerRole = Literal["batter", "bowler", "all_rounder", "wicket_keeper"]


class PlayerCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    full_name: str = Field(min_length=2, max_length=140)
    nickname: str | None = Field(default=None, max_length=80)
    jersey_number: int | None = Field(default=None, ge=0, le=999)
    role: PlayerRole = "all_rounder"
    team_id: str | None = None


class PlayerUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    full_name: str = Field(min_length=2, max_length=140)
    nickname: str | None = Field(default=None, max_length=80)
    jersey_number: int | None = Field(default=None, ge=0, le=999)
    role: PlayerRole = "all_rounder"
    team_id: str | None = None


class PlayerBulkImportRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    players: list[PlayerCreate] = Field(min_length=1, max_length=500)


class AssignTeamRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    team_id: str | None = None
    player_ids: list[str] = Field(min_length=1, max_length=500)


class PlayerOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    tenant_id: str
    team_id: str | None = None
    team_name: str | None = None
    full_name: str
    nickname: str | None = None
    jersey_number: int | None = None
    role: str


@router.get("/teams")
async def list_all_teams(
    ctx: AuthContext = Depends(get_auth_context),
    session: AsyncSession = Depends(get_db),
) -> list[dict]:
    res = await session.execute(
        select(Team).where(Team.tenant_id == ctx.tenant_id).order_by(Team.name.asc())
    )
    return [
        {"id": t.id, "name": t.name, "short_code": t.short_code, "tournament_id": t.tournament_id}
        for t in res.scalars().all()
    ]


@router.get("", response_model=list[PlayerOut])
async def list_players(
    role: str | None = Query(default=None),
    team_id: str | None = Query(default=None),
    search: str | None = Query(default=None),
    ctx: AuthContext = Depends(get_auth_context),
    session: AsyncSession = Depends(get_db),
) -> list[PlayerOut]:
    conditions = [Player.tenant_id == ctx.tenant_id]
    if role and role.lower() != "all":
        conditions.append(Player.role == role.lower())
    if team_id and team_id != "all":
        if team_id == "unassigned":
            conditions.append(Player.team_id.is_(None))
        else:
            conditions.append(Player.team_id == team_id)
    if search and search.strip():
        q = f"%{search.strip().lower()}%"
        conditions.append(
            or_(
                func.lower(Player.full_name).like(q),
                func.lower(func.coalesce(Player.nickname, "")).like(q),
            )
        )

    res = await session.execute(
        select(Player, Team.name)
        .outerjoin(Team, Player.team_id == Team.id)
        .where(and_(*conditions))
        .order_by(Player.full_name.asc())
        .limit(500)
    )
    out: list[PlayerOut] = []
    for player, tname in res.all():
        item = PlayerOut.model_validate(player)
        item.team_name = tname
        out.append(item)
    return out


@router.get("/{player_id}", response_model=PlayerOut)
async def get_player(
    player_id: str,
    ctx: AuthContext = Depends(get_auth_context),
    session: AsyncSession = Depends(get_db),
) -> PlayerOut:
    res = await session.execute(
        select(Player).where(and_(Player.tenant_id == ctx.tenant_id, Player.id == player_id))
    )
    player = res.scalar_one_or_none()
    if player is None:
        raise AppError("PLAYER_NOT_FOUND", "Player not found.", status_code=404)
    return PlayerOut.model_validate(player)


@router.post("", response_model=PlayerOut, status_code=201)
async def create_player(
    payload: PlayerCreate,
    ctx: AuthContext = Depends(require_roles("tenant_owner", "tenant_admin", "scorer", "umpire")),
    session: AsyncSession = Depends(get_db),
) -> PlayerOut:
    name = payload.full_name.strip()
    dup = await session.execute(
        select(Player).where(
            and_(Player.tenant_id == ctx.tenant_id, func.lower(Player.full_name) == name.lower())
        )
    )
    if dup.scalar_one_or_none() is not None:
        raise AppError("PLAYER_EXISTS", f"Player '{name}' already exists.", status_code=409)

    player = Player(
        tenant_id=ctx.tenant_id,
        team_id=payload.team_id,
        full_name=name,
        nickname=(payload.nickname or "").strip() or None,
        jersey_number=payload.jersey_number,
        role=payload.role,
    )
    session.add(player)
    await session.flush()
    await session.refresh(player)
    out = PlayerOut.model_validate(player)
    await session.commit()
    return out


@router.post("/import", status_code=201)
async def bulk_import_players(
    payload: PlayerBulkImportRequest,
    ctx: AuthContext = Depends(require_roles("tenant_owner", "tenant_admin", "scorer", "umpire")),
    session: AsyncSession = Depends(get_db),
) -> dict:
    existing_res = await session.execute(
        select(func.lower(Player.full_name)).where(Player.tenant_id == ctx.tenant_id)
    )
    existing_names = {row[0] for row in existing_res.all()}

    created_objs: list[Player] = []
    skipped = 0

    for item in payload.players:
        name = item.full_name.strip()
        key = name.lower()
        if not name or key in existing_names:
            skipped += 1
            continue
        p = Player(
            tenant_id=ctx.tenant_id,
            team_id=item.team_id,
            full_name=name,
            nickname=(item.nickname or "").strip() or None,
            jersey_number=item.jersey_number,
            role=item.role,
        )
        session.add(p)
        existing_names.add(key)
        created_objs.append(p)

    await session.flush()
    out_players = [PlayerOut.model_validate(p) for p in created_objs]
    await session.commit()
    return {"created": len(out_players), "skipped": skipped, "players": out_players}


@router.post("/assign-team")
async def assign_players_to_team(
    payload: AssignTeamRequest,
    ctx: AuthContext = Depends(require_roles("tenant_owner", "tenant_admin", "scorer", "umpire")),
    session: AsyncSession = Depends(get_db),
) -> dict:
    if payload.team_id:
        t_res = await session.execute(
            select(Team).where(and_(Team.tenant_id == ctx.tenant_id, Team.id == payload.team_id))
        )
        if t_res.scalar_one_or_none() is None:
            raise AppError("TEAM_NOT_FOUND", "Selected team not found.", status_code=404)

    res = await session.execute(
        select(Player).where(
            and_(Player.tenant_id == ctx.tenant_id, Player.id.in_(payload.player_ids))
        )
    )
    players = res.scalars().all()
    for p in players:
        p.team_id = payload.team_id or None

    await session.flush()
    count = len(players)
    await session.commit()
    return {"updated_count": count, "team_id": payload.team_id}


@router.put("/{player_id}", response_model=PlayerOut)
async def update_player(
    player_id: str,
    payload: PlayerUpdate,
    ctx: AuthContext = Depends(require_roles("tenant_owner", "tenant_admin", "scorer", "umpire")),
    session: AsyncSession = Depends(get_db),
) -> PlayerOut:
    res = await session.execute(
        select(Player).where(and_(Player.tenant_id == ctx.tenant_id, Player.id == player_id))
    )
    player = res.scalar_one_or_none()
    if player is None:
        raise AppError("PLAYER_NOT_FOUND", "Player not found.", status_code=404)

    name = payload.full_name.strip()
    dup = await session.execute(
        select(Player).where(
            and_(
                Player.tenant_id == ctx.tenant_id,
                Player.id != player_id,
                func.lower(Player.full_name) == name.lower(),
            )
        )
    )
    if dup.scalar_one_or_none() is not None:
        raise AppError("PLAYER_EXISTS", f"Player '{name}' already exists.", status_code=409)

    player.full_name = name
    player.nickname = (payload.nickname or "").strip() or None
    player.jersey_number = payload.jersey_number
    player.role = payload.role
    player.team_id = payload.team_id
    await session.flush()
    await session.refresh(player)
    out = PlayerOut.model_validate(player)
    await session.commit()
    return out


@router.delete("/{player_id}")
async def delete_player(
    player_id: str,
    ctx: AuthContext = Depends(require_roles("tenant_owner", "tenant_admin", "scorer")),
    session: AsyncSession = Depends(get_db),
) -> dict:
    res = await session.execute(
        select(Player).where(and_(Player.tenant_id == ctx.tenant_id, Player.id == player_id))
    )
    player = res.scalar_one_or_none()
    if player is None:
        raise AppError("PLAYER_NOT_FOUND", "Player not found.", status_code=404)
    await session.delete(player)
    await session.commit()
    return {"deleted": True, "id": player_id}

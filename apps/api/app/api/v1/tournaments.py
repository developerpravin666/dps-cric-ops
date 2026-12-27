from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, require_roles, resolve_public_tenant
from app.core.database import get_db
from app.models.tenant import Tenant
from app.models.tournament import Tournament
from app.schemas.tournament import StandingRowOut, TeamResultInput, TournamentCreate
from app.services.tournament_service import (
    compute_standings,
    generate_knockout_bracket,
    generate_round_robin_fixtures,
)

router = APIRouter(prefix="/tournaments", tags=["tournaments"])


@router.get("/public/{tenant_slug}")
async def list_public_tournaments(
    tenant: Tenant = Depends(resolve_public_tenant),
    session: AsyncSession = Depends(get_db),
) -> list[dict]:
    res = await session.execute(select(Tournament).where(Tournament.tenant_id == tenant.id))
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
    await session.commit()
    await session.refresh(t)
    return {"id": t.id, "name": t.name, "format": t.format, "status": t.status}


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

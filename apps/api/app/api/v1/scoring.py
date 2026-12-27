from __future__ import annotations

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, require_roles, resolve_public_tenant
from app.core.cache import cache
from app.core.database import get_db
from app.core.errors import AppError
from app.models.scoring import BallEvent
from app.models.tenant import Tenant
from app.models.tournament import Match
from app.schemas.scoring import BallEventInput
from app.services.scoring_engine import compute_match_snapshot
from app.services.sse_hub import sse_hub

router = APIRouter(prefix="/scoring", tags=["scoring"])


def _event_to_dict(ev: BallEvent) -> dict:
    return {
        "id": ev.id,
        "client_event_id": ev.client_event_id,
        "sequence_no": ev.sequence_no,
        "event_type": ev.event_type,
        "innings_number": ev.innings_number,
        "striker_id": ev.striker_id,
        "non_striker_id": ev.non_striker_id,
        "bowler_id": ev.bowler_id,
        "runs_off_bat": ev.runs_off_bat,
        "extra_type": ev.extra_type,
        "extra_runs": ev.extra_runs,
        "overthrow_runs": ev.overthrow_runs,
        "is_wicket": ev.is_wicket,
        "dismissal_type": ev.dismissal_type,
        "dismissed_batter_id": ev.dismissed_batter_id,
        "fielder_id": ev.fielder_id,
        "next_batter_id": ev.next_batter_id,
        "replaces_event_id": ev.replaces_event_id,
        "revised_target": ev.revised_target,
        "revised_overs": ev.revised_overs,
        "allow_consecutive_override": ev.allow_consecutive_override,
        "is_voided": ev.is_voided,
        "commentary": ev.commentary,
    }


def _match_rules(match: Match) -> dict:
    return {
        "match_format": match.match_format,
        "overs_per_innings": match.overs_per_innings,
        "balls_per_over": match.balls_per_over,
        "players_per_side": match.players_per_side,
        "allow_consecutive_overs": match.allow_consecutive_overs,
        "free_hit_on_no_ball": match.free_hit_on_no_ball,
    }


async def _rebuild_and_broadcast(session: AsyncSession, match: Match) -> dict:
    ev_res = await session.execute(
        select(BallEvent)
        .where(and_(BallEvent.tenant_id == match.tenant_id, BallEvent.match_id == match.id))
        .order_by(BallEvent.sequence_no.asc())
    )
    events = [_event_to_dict(e) for e in ev_res.scalars().all()]
    snapshot = compute_match_snapshot(match.id, _match_rules(match), events)
    await cache.set_json(f"match:snapshot:{match.id}", snapshot, ttl_seconds=10)
    await sse_hub.publish(match.id, snapshot)
    return snapshot


@router.get("/public/{tenant_slug}/matches/{match_id}/snapshot")
async def get_public_snapshot(
    match_id: str,
    tenant: Tenant = Depends(resolve_public_tenant),
    session: AsyncSession = Depends(get_db),
) -> dict:
    cached = await cache.get_json(f"match:snapshot:{match_id}")
    if cached is not None:
        return cached
    match_res = await session.execute(
        select(Match).where(and_(Match.tenant_id == tenant.id, Match.id == match_id))
    )
    match = match_res.scalar_one_or_none()
    if match is None:
        raise AppError("MATCH_NOT_FOUND", "Match not found.", status_code=404)
    return await _rebuild_and_broadcast(session, match)


@router.get("/matches/{match_id}/stream")
async def stream_match_snapshot(match_id: str) -> StreamingResponse:
    return StreamingResponse(sse_hub.subscribe(match_id), media_type="text/event-stream")


@router.post("/matches/{match_id}/events")
async def append_ball_event(
    match_id: str,
    payload: BallEventInput,
    ctx: AuthContext = Depends(require_roles("tenant_owner", "tenant_admin", "scorer", "umpire")),
    session: AsyncSession = Depends(get_db),
) -> dict:
    match_res = await session.execute(
        select(Match).where(and_(Match.tenant_id == ctx.tenant_id, Match.id == match_id))
    )
    match = match_res.scalar_one_or_none()
    if match is None:
        raise AppError("MATCH_NOT_FOUND", "Match not found.", status_code=404)

    # Idempotent replay check for offline mobile scorer queue
    existing_res = await session.execute(
        select(BallEvent).where(
            and_(
                BallEvent.tenant_id == ctx.tenant_id,
                BallEvent.match_id == match_id,
                BallEvent.client_event_id == payload.client_event_id,
            )
        )
    )
    if existing_res.scalar_one_or_none() is not None:
        snapshot = await _rebuild_and_broadcast(session, match)
        return {"idempotent_replay": True, "snapshot": snapshot}

    seq_res = await session.execute(
        select(func.coalesce(func.max(BallEvent.sequence_no), 0)).where(
            and_(BallEvent.tenant_id == ctx.tenant_id, BallEvent.match_id == match_id)
        )
    )
    next_seq = int(seq_res.scalar_one()) + 1

    ev = BallEvent(
        tenant_id=ctx.tenant_id,
        match_id=match_id,
        client_event_id=payload.client_event_id,
        sequence_no=next_seq,
        event_type=payload.event_type,
        innings_number=payload.innings_number,
        striker_id=payload.striker_id,
        non_striker_id=payload.non_striker_id,
        bowler_id=payload.bowler_id,
        runs_off_bat=payload.runs_off_bat,
        extra_type=payload.extra_type,
        extra_runs=payload.extra_runs,
        overthrow_runs=payload.overthrow_runs,
        is_wicket=payload.is_wicket,
        dismissal_type=payload.dismissal_type,
        dismissed_batter_id=payload.dismissed_batter_id,
        fielder_id=payload.fielder_id,
        next_batter_id=payload.next_batter_id,
        replaces_event_id=payload.replaces_event_id,
        revised_target=payload.revised_target,
        revised_overs=payload.revised_overs,
        allow_consecutive_override=payload.allow_consecutive_override,
        commentary=payload.commentary,
        recorded_by_user_id=ctx.user_id,
    )
    session.add(ev)
    await session.flush()

    # Validate replay before committing so illegal events never corrupt the stream
    ev_res = await session.execute(
        select(BallEvent)
        .where(and_(BallEvent.tenant_id == ctx.tenant_id, BallEvent.match_id == match_id))
        .order_by(BallEvent.sequence_no.asc())
    )
    events = [_event_to_dict(e) for e in ev_res.scalars().all()]
    snapshot = compute_match_snapshot(match.id, _match_rules(match), events)

    match.status = snapshot["status"]
    match.result_text = snapshot["result_text"]
    await session.commit()

    await cache.set_json(f"match:snapshot:{match.id}", snapshot, ttl_seconds=10)
    await sse_hub.publish(match.id, snapshot)
    return {"idempotent_replay": False, "event_id": ev.id, "snapshot": snapshot}


@router.post("/matches/{match_id}/undo")
async def undo_last_ball(
    match_id: str,
    ctx: AuthContext = Depends(require_roles("tenant_owner", "tenant_admin", "scorer", "umpire")),
    session: AsyncSession = Depends(get_db),
) -> dict:
    match_res = await session.execute(
        select(Match).where(and_(Match.tenant_id == ctx.tenant_id, Match.id == match_id))
    )
    match = match_res.scalar_one_or_none()
    if match is None:
        raise AppError("MATCH_NOT_FOUND", "Match not found.", status_code=404)

    last_res = await session.execute(
        select(BallEvent)
        .where(
            and_(
                BallEvent.tenant_id == ctx.tenant_id,
                BallEvent.match_id == match_id,
                BallEvent.is_voided.is_(False),
            )
        )
        .order_by(BallEvent.sequence_no.desc())
        .limit(1)
    )
    last_event = last_res.scalar_one_or_none()
    if last_event is not None:
        last_event.is_voided = True
        await session.commit()

    snapshot = await _rebuild_and_broadcast(session, match)
    return {"undone_event_id": last_event.id if last_event else None, "snapshot": snapshot}

from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, require_roles, resolve_public_tenant
from app.core.cache import cache
from app.core.database import get_db
from app.core.errors import AppError
from app.models.scoring import BallEvent, MatchScore
from app.models.tenant import Tenant
from app.models.tournament import Match, Player, Team, Tournament
from app.schemas.scoring import BallEventInput, MatchCreateRequest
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


def _format_result_text(
    match: Match, team_a_name: str, team_b_name: str, raw_result: str | None, status: str
) -> str | None:
    res_txt = raw_result or ""
    if status == "COMPLETED" and res_txt.startswith("Won by "):
        a_bats_first = (match.batting_first_team_id or match.team_a_id) == match.team_a_id
        bat_first_name = team_a_name if a_bats_first else team_b_name
        bat_second_name = team_b_name if a_bats_first else team_a_name
        winner_name = bat_second_name if "wicket" in res_txt.lower() else bat_first_name
        return f"{winner_name} {res_txt[0].lower()}{res_txt[1:]}"
    return raw_result


def _enrich_snapshot(snapshot: dict, match: Match, team_names: dict[str, str]) -> dict:
    snapshot["team_a_name"] = match.team_a_name or team_names.get(match.team_a_id, "Team A")
    snapshot["team_b_name"] = match.team_b_name or team_names.get(match.team_b_id, "Team B")
    snapshot["venue_name"] = match.venue_name
    snapshot["toss_decision"] = match.toss_decision
    snapshot["toss_winner_name"] = (
        snapshot["team_a_name"]
        if match.toss_winner_team_id == match.team_a_id
        else (snapshot["team_b_name"] if match.toss_winner_team_id == match.team_b_id else None)
    )
    snapshot["round_label"] = match.round_label
    snapshot["result_text"] = _format_result_text(
        match,
        snapshot["team_a_name"],
        snapshot["team_b_name"],
        snapshot.get("result_text"),
        str(snapshot.get("status", "")),
    )
    return snapshot


async def _team_name_map(session: AsyncSession, tenant_id: str, team_ids: list[str]) -> dict[str, str]:
    if not team_ids:
        return {}
    res = await session.execute(
        select(Team).where(and_(Team.tenant_id == tenant_id, Team.id.in_(team_ids)))
    )
    return {t.id: t.name for t in res.scalars().all()}


async def _upsert_match_score(session: AsyncSession, match: Match, snapshot: dict) -> None:
    """Persist the canonical match score JSON and summary columns in match_score."""
    innings_list = snapshot.get("innings") or []
    inn1 = next((i for i in innings_list if i.get("innings_number") == 1), None)
    inn2 = next((i for i in innings_list if i.get("innings_number") == 2), None)

    res = await session.execute(
        select(MatchScore).where(
            and_(MatchScore.tenant_id == match.tenant_id, MatchScore.match_id == match.id)
        )
    )
    record = res.scalar_one_or_none()
    if record is None:
        record = MatchScore(
            tenant_id=match.tenant_id,
            match_id=match.id,
        )
        session.add(record)

    record.status = snapshot.get("status", match.status)
    record.current_innings = int(snapshot.get("current_innings", 1))
    record.result_text = snapshot.get("result_text")
    record.innings_1_runs = int(inn1["runs"]) if inn1 else 0
    record.innings_1_wickets = int(inn1["wickets"]) if inn1 else 0
    record.innings_1_overs = str(inn1["overs_display"]) if inn1 else "0.0"
    record.innings_2_runs = int(inn2["runs"]) if inn2 else 0
    record.innings_2_wickets = int(inn2["wickets"]) if inn2 else 0
    record.innings_2_overs = str(inn2["overs_display"]) if inn2 else "0.0"
    record.event_count = int(snapshot.get("event_count", 0))
    record.snapshot_json = snapshot
    await session.flush()


async def _rebuild_and_broadcast(session: AsyncSession, match: Match) -> dict:
    ev_res = await session.execute(
        select(BallEvent)
        .where(and_(BallEvent.tenant_id == match.tenant_id, BallEvent.match_id == match.id))
        .order_by(BallEvent.sequence_no.asc())
    )
    events = [_event_to_dict(e) for e in ev_res.scalars().all()]
    snapshot = compute_match_snapshot(match.id, _match_rules(match), events)
    team_names = await _team_name_map(session, match.tenant_id, [match.team_a_id, match.team_b_id])
    _enrich_snapshot(snapshot, match, team_names)
    match.status = snapshot["status"]
    match.result_text = snapshot["result_text"]
    await _upsert_match_score(session, match, snapshot)
    await cache.set_json(f"match:snapshot:{match.id}", snapshot, ttl_seconds=10)
    await sse_hub.publish(match.id, snapshot)
    return snapshot


@router.get("/public/{tenant_slug}/matches")
async def list_public_matches(
    tenant: Tenant = Depends(resolve_public_tenant),
    session: AsyncSession = Depends(get_db),
) -> list[dict]:
    res = await session.execute(
        select(Match)
        .where(Match.tenant_id == tenant.id)
        .order_by(Match.created_at.desc())
        .limit(50)
    )
    matches = res.scalars().all()
    team_ids = list({tid for m in matches for tid in (m.team_a_id, m.team_b_id)})
    names = await _team_name_map(session, tenant.id, team_ids)
    return [
        {
            "id": m.id,
            "team_a_name": m.team_a_name or names.get(m.team_a_id, "Team A"),
            "team_b_name": m.team_b_name or names.get(m.team_b_id, "Team B"),
            "venue_name": m.venue_name,
            "status": m.status,
            "match_format": m.match_format,
            "overs_per_innings": m.overs_per_innings,
            "balls_per_over": m.balls_per_over,
            "players_per_side": m.players_per_side,
            "round_label": m.round_label,
            "result_text": _format_result_text(
                m,
                m.team_a_name or names.get(m.team_a_id, "Team A"),
                m.team_b_name or names.get(m.team_b_id, "Team B"),
                m.result_text,
                m.status,
            ),
            "scheduled_at": m.scheduled_at,
        }
        for m in matches
    ]


async def _get_or_create_team(
    session: AsyncSession,
    tenant_id: str,
    tournament_id: str,
    raw_name: str,
) -> Team:
    name = raw_name.strip()
    existing_res = await session.execute(
        select(Team).where(
            and_(Team.tenant_id == tenant_id, func.lower(Team.name) == name.lower())
        ).limit(1)
    )
    existing = existing_res.scalar_one_or_none()
    if existing is not None:
        return existing

    code = "".join(ch for ch in name.upper() if ch.isalnum())[:3] or "TM"
    team = Team(
        tenant_id=tenant_id,
        tournament_id=tournament_id,
        name=name,
        short_code=code,
    )
    session.add(team)
    await session.flush()
    return team


@router.post("/matches", status_code=201)
async def create_match(
    payload: MatchCreateRequest,
    ctx: AuthContext = Depends(require_roles("tenant_owner", "tenant_admin", "scorer", "umpire")),
    session: AsyncSession = Depends(get_db),
) -> dict:
    team_a_name = payload.team_a_name.strip()
    team_b_name = payload.team_b_name.strip()
    if team_a_name.lower() == team_b_name.lower():
        raise AppError(
            "SAME_TEAM_NOT_ALLOWED",
            "Team A and Team B must be different teams.",
            status_code=400,
        )

    # Ensure a tournament container exists for teams when creating a quick/friendly match
    tournament_id = payload.tournament_id
    if not tournament_id:
        t_res = await session.execute(
            select(Tournament).where(Tournament.tenant_id == ctx.tenant_id).limit(1)
        )
        t = t_res.scalar_one_or_none()
        if t is None:
            t = Tournament(
                tenant_id=ctx.tenant_id,
                name="Quick Matches",
                format="round_robin",
                match_format=payload.match_format,
                overs_per_innings=payload.overs_per_innings,
                balls_per_over=payload.balls_per_over,
                players_per_side=payload.players_per_side,
            )
            session.add(t)
            await session.flush()
        tournament_id = t.id

    team_a = await _get_or_create_team(session, ctx.tenant_id, tournament_id, team_a_name)
    team_b = await _get_or_create_team(session, ctx.tenant_id, tournament_id, team_b_name)

    toss_winner_id = team_a.id if payload.toss_winner == "team_a" else team_b.id
    batting_first_id = (
        toss_winner_id
        if payload.toss_decision == "bat"
        else (team_b.id if toss_winner_id == team_a.id else team_a.id)
    )

    match = Match(
        tenant_id=ctx.tenant_id,
        tournament_id=tournament_id,
        ground_id=payload.ground_id,
        team_a_id=team_a.id,
        team_b_id=team_b.id,
        team_a_name=team_a.name,
        team_b_name=team_b.name,
        venue_name=payload.venue_name,
        scheduled_at=datetime.now(timezone.utc),
        status="LIVE",
        match_format=payload.match_format,
        overs_per_innings=payload.overs_per_innings,
        balls_per_over=payload.balls_per_over,
        players_per_side=payload.players_per_side,
        allow_consecutive_overs=payload.allow_consecutive_overs,
        free_hit_on_no_ball=payload.free_hit_on_no_ball,
        round_label=payload.round_label,
        toss_winner_team_id=toss_winner_id,
        toss_decision=payload.toss_decision,
        batting_first_team_id=batting_first_id,
    )
    session.add(match)
    await session.flush()
    await session.refresh(match)
    snapshot = await _rebuild_and_broadcast(session, match)
    await session.commit()
    return {"id": match.id, "snapshot": snapshot}


@router.get("/public/{tenant_slug}/matches/{match_id}")
async def get_public_match(
    match_id: str,
    tenant: Tenant = Depends(resolve_public_tenant),
    session: AsyncSession = Depends(get_db),
) -> dict:
    res = await session.execute(
        select(Match).where(and_(Match.tenant_id == tenant.id, Match.id == match_id))
    )
    m = res.scalar_one_or_none()
    if m is None:
        raise AppError("MATCH_NOT_FOUND", "Match not found.", status_code=404)
    names = await _team_name_map(session, tenant.id, [m.team_a_id, m.team_b_id])
    return {
        "id": m.id,
        "team_a_name": m.team_a_name or names.get(m.team_a_id, "Team A"),
        "team_b_name": m.team_b_name or names.get(m.team_b_id, "Team B"),
        "venue_name": m.venue_name,
        "status": m.status,
        "match_format": m.match_format,
        "overs_per_innings": m.overs_per_innings,
        "balls_per_over": m.balls_per_over,
        "players_per_side": m.players_per_side,
        "allow_consecutive_overs": m.allow_consecutive_overs,
        "free_hit_on_no_ball": m.free_hit_on_no_ball,
        "round_label": m.round_label,
        "toss_winner": "team_b" if m.toss_winner_team_id == m.team_b_id else "team_a",
        "toss_decision": m.toss_decision or "bat",
    }


@router.put("/matches/{match_id}")
async def update_match(
    match_id: str,
    payload: MatchCreateRequest,
    ctx: AuthContext = Depends(require_roles("tenant_owner", "tenant_admin", "scorer", "umpire")),
    session: AsyncSession = Depends(get_db),
) -> dict:
    res = await session.execute(
        select(Match).where(and_(Match.tenant_id == ctx.tenant_id, Match.id == match_id))
    )
    match = res.scalar_one_or_none()
    if match is None:
        raise AppError("MATCH_NOT_FOUND", "Match not found.", status_code=404)
    if match.status == "COMPLETED":
        raise AppError(
            "MATCH_LOCKED",
            "Completed matches are locked and cannot be edited.",
            status_code=400,
        )

    match.team_a_name = payload.team_a_name.strip()
    match.team_b_name = payload.team_b_name.strip()
    match.venue_name = payload.venue_name
    match.match_format = payload.match_format
    match.overs_per_innings = payload.overs_per_innings
    match.balls_per_over = payload.balls_per_over
    match.players_per_side = payload.players_per_side
    match.allow_consecutive_overs = payload.allow_consecutive_overs
    match.free_hit_on_no_ball = payload.free_hit_on_no_ball
    match.round_label = payload.round_label
    match.toss_winner_team_id = match.team_a_id if payload.toss_winner == "team_a" else match.team_b_id
    match.toss_decision = payload.toss_decision
    await session.flush()
    await session.refresh(match)
    out = {"id": match.id, "team_a_name": match.team_a_name, "team_b_name": match.team_b_name}
    await session.commit()
    return out


@router.delete("/matches/{match_id}")
async def delete_match(
    match_id: str,
    ctx: AuthContext = Depends(require_roles("tenant_owner", "tenant_admin")),
    session: AsyncSession = Depends(get_db),
) -> dict:
    res = await session.execute(
        select(Match).where(and_(Match.tenant_id == ctx.tenant_id, Match.id == match_id))
    )
    match = res.scalar_one_or_none()
    if match is None:
        raise AppError("MATCH_NOT_FOUND", "Match not found.", status_code=404)
    await session.delete(match)
    await session.commit()
    return {"deleted": True, "id": match_id}


@router.get("/public/{tenant_slug}/matches/{match_id}/players")
async def get_match_players(
    match_id: str,
    tenant: Tenant = Depends(resolve_public_tenant),
    session: AsyncSession = Depends(get_db),
) -> dict:
    res = await session.execute(
        select(Match).where(and_(Match.tenant_id == tenant.id, Match.id == match_id))
    )
    match = res.scalar_one_or_none()
    if match is None:
        raise AppError("MATCH_NOT_FOUND", "Match not found.", status_code=404)

    names = await _team_name_map(session, tenant.id, [match.team_a_id, match.team_b_id])
    team_a_name = match.team_a_name or names.get(match.team_a_id, "Team A")
    team_b_name = match.team_b_name or names.get(match.team_b_id, "Team B")

    p_res = await session.execute(
        select(Player).where(Player.tenant_id == tenant.id).order_by(Player.full_name.asc())
    )
    players = p_res.scalars().all()

    def _ser(p: Player) -> dict:
        return {
            "id": p.id,
            "full_name": p.full_name,
            "nickname": p.nickname,
            "jersey_number": p.jersey_number,
            "role": p.role,
            "team_id": p.team_id,
        }

    return {
        "match_id": match.id,
        "team_a_id": match.team_a_id,
        "team_a_name": team_a_name,
        "team_b_id": match.team_b_id,
        "team_b_name": team_b_name,
        "batting_first_team_id": match.batting_first_team_id or match.team_a_id,
        "team_a_players": [_ser(p) for p in players if p.team_id == match.team_a_id],
        "team_b_players": [_ser(p) for p in players if p.team_id == match.team_b_id],
        "all_players": [_ser(p) for p in players],
    }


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


@router.get("/public/{tenant_slug}/matches/{match_id}/events")
async def list_public_match_events(
    match_id: str,
    tenant: Tenant = Depends(resolve_public_tenant),
    session: AsyncSession = Depends(get_db),
) -> list[dict]:
    ev_res = await session.execute(
        select(BallEvent)
        .where(and_(BallEvent.tenant_id == tenant.id, BallEvent.match_id == match_id))
        .order_by(BallEvent.sequence_no.desc())
        .limit(1000)
    )
    return [_event_to_dict(e) for e in ev_res.scalars().all()]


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

    ev_res = await session.execute(
        select(BallEvent)
        .where(and_(BallEvent.tenant_id == ctx.tenant_id, BallEvent.match_id == match_id))
        .order_by(BallEvent.sequence_no.asc())
    )
    events = [_event_to_dict(e) for e in ev_res.scalars().all()]
    snapshot = compute_match_snapshot(match.id, _match_rules(match), events)
    team_names = await _team_name_map(session, ctx.tenant_id, [match.team_a_id, match.team_b_id])
    _enrich_snapshot(snapshot, match, team_names)

    match.status = snapshot["status"]
    match.result_text = snapshot["result_text"]
    await _upsert_match_score(session, match, snapshot)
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
    if match.status == "COMPLETED":
        raise AppError(
            "MATCH_LOCKED",
            "Completed matches are locked and cannot be undone.",
            status_code=400,
        )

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
        await session.flush()

    snapshot = await _rebuild_and_broadcast(session, match)
    await session.commit()
    return {"undone_event_id": last_event.id if last_event else None, "snapshot": snapshot}

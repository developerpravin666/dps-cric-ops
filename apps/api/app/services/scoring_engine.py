from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from app.core.errors import AppError

BOWLER_CREDITED_DISMISSALS = {"BOWLED", "CAUGHT", "LBW", "STUMPED", "HIT_WICKET"}
NON_OUT_DISMISSALS = {"RETIRED_HURT"}


def format_overs(legal_balls: int, balls_per_over: int = 6) -> str:
    overs, rem = divmod(max(legal_balls, 0), balls_per_over)
    return f"{overs}.{rem}"


def balls_to_decimal_overs(legal_balls: int, balls_per_over: int = 6) -> float:
    return legal_balls / balls_per_over if balls_per_over > 0 else 0.0


@dataclass
class _BatterState:
    player_id: str
    runs: int = 0
    balls: int = 0
    fours: int = 0
    sixes: int = 0
    is_out: bool = False
    dismissal_text: str = "not out"


@dataclass
class _BowlerState:
    player_id: str
    legal_balls: int = 0
    runs: int = 0
    wickets: int = 0
    wides: int = 0
    no_balls: int = 0
    maidens: int = 0
    current_over_runs: int = 0
    current_over_legal_balls: int = 0


@dataclass
class _InningsState:
    innings_number: int
    overs_limit: float
    balls_per_over: int
    players_per_side: int
    runs: int = 0
    wickets: int = 0
    legal_balls: int = 0
    target: int | None = None
    is_free_hit: bool = False
    is_complete: bool = False
    wides: int = 0
    no_balls: int = 0
    byes: int = 0
    leg_byes: int = 0
    penalties: int = 0
    striker_id: str | None = None
    non_striker_id: str | None = None
    current_bowler_id: str | None = None
    last_over_bowler_id: str | None = None
    needs_next_bowler: bool = False
    needs_next_batter: bool = False
    partnership_runs: int = 0
    partnership_balls: int = 0
    current_over_balls: list[dict[str, Any]] = field(default_factory=list)
    batters: dict[str, _BatterState] = field(default_factory=dict)
    bowlers: dict[str, _BowlerState] = field(default_factory=dict)
    fall_of_wickets: list[str] = field(default_factory=list)


def _get_batter(state: _InningsState, player_id: str) -> _BatterState:
    if player_id not in state.batters:
        state.batters[player_id] = _BatterState(player_id=player_id)
    return state.batters[player_id]


def _get_bowler(state: _InningsState, player_id: str) -> _BowlerState:
    if player_id not in state.bowlers:
        state.bowlers[player_id] = _BowlerState(player_id=player_id)
    return state.bowlers[player_id]


def _badge_for_delivery(
    runs_off_bat: int,
    extra_type: str,
    extra_runs: int,
    overthrow_runs: int,
    is_wicket: bool,
    dismissal_type: str | None,
    wide_penalty_runs: int = 1,
) -> tuple[str, str]:
    total_bat = runs_off_bat + overthrow_runs
    if is_wicket and dismissal_type != "RETIRED_HURT":
        if extra_type == "WIDE":
            return ("W+Wd", "wicket")
        if extra_type == "NO_BALL":
            return ("W+Nb", "wicket")
        return ("W", "wicket")
    if extra_type == "WIDE":
        total_wd = wide_penalty_runs + extra_runs
        if wide_penalty_runs == 0 and extra_runs == 0:
            return ("0Wd", "extra")
        return (f"{total_wd}Wd" if extra_runs else "Wd", "extra")
    if extra_type == "NO_BALL":
        add = runs_off_bat + extra_runs + overthrow_runs
        if total_bat == 0 and extra_runs == 0 and wide_penalty_runs == -1:
            return ("0Nb", "extra")
        return (f"{add}Nb" if add else "Nb", "extra")
    if extra_type == "BYE":
        return (f"{extra_runs}B", "extra")
    if extra_type == "LEG_BYE":
        return (f"{extra_runs}Lb", "extra")
    if extra_type == "PENALTY":
        return (f"+{extra_runs}P", "extra")
    if total_bat == 4:
        return ("4", "four")
    if total_bat == 6:
        return ("6", "six")
    if total_bat == 0:
        return ("0", "dot")
    return (str(total_bat), "run")


def compute_match_snapshot(
    match_id: str,
    rules: dict[str, Any],
    raw_events: list[dict[str, Any]],
) -> dict[str, Any]:
    """Deterministically replay immutable ball_events to build a Stumps-style MatchSnapshot."""
    overs_per_innings = int(rules.get("overs_per_innings", 20))
    balls_per_over = int(rules.get("balls_per_over", 6))
    players_per_side = int(rules.get("players_per_side", 11))
    allow_consecutive_overs = bool(rules.get("allow_consecutive_overs", False))
    free_hit_on_no_ball = bool(rules.get("free_hit_on_no_ball", True))
    wide_penalty_runs = int(rules.get("wide_penalty_runs", 1))
    no_ball_penalty_runs = int(rules.get("no_ball_penalty_runs", 1))

    # Resolve active (non-voided, non-superseded) events in sequence order
    superseded_ids = {
        e["replaces_event_id"]
        for e in raw_events
        if e.get("replaces_event_id") and not e.get("is_voided", False)
    }
    active_events = [
        e
        for e in sorted(raw_events, key=lambda x: x.get("sequence_no", 0))
        if not e.get("is_voided", False) and e.get("id") not in superseded_ids
    ]

    innings_map: dict[int, _InningsState] = {}
    current_innings_num = 1
    match_status = "SCHEDULED"
    result_text: str | None = None

    def get_innings(num: int) -> _InningsState:
        if num not in innings_map:
            overs_limit = 1.0 if num >= 3 else float(overs_per_innings)
            innings_map[num] = _InningsState(
                innings_number=num,
                overs_limit=overs_limit,
                balls_per_over=balls_per_over,
                players_per_side=players_per_side,
            )
            if num == 2 and 1 in innings_map:
                innings_map[num].target = innings_map[1].runs + 1
            if num == 4 and 3 in innings_map:
                innings_map[num].target = innings_map[3].runs + 1
        return innings_map[num]

    for ev in active_events:
        ev_type = ev.get("event_type", "DELIVERY")
        inn_num = int(ev.get("innings_number", current_innings_num))
        inn = get_innings(inn_num)
        current_innings_num = max(current_innings_num, inn_num)
        if match_status in ("SCHEDULED", "INNINGS_BREAK"):
            match_status = "LIVE"

        striker_id = ev.get("striker_id")
        non_striker_id = ev.get("non_striker_id")
        bowler_id = ev.get("bowler_id")

        if inn.striker_id is None and striker_id:
            inn.striker_id = striker_id
        if inn.non_striker_id is None and non_striker_id:
            inn.non_striker_id = non_striker_id

        if ev_type == "SWAP_STRIKE":
            inn.striker_id, inn.non_striker_id = inn.non_striker_id, inn.striker_id
            continue

        if ev_type == "CHANGE_BOWLER":
            if (
                not allow_consecutive_overs
                and not ev.get("allow_consecutive_override", False)
                and inn.last_over_bowler_id
                and bowler_id == inn.last_over_bowler_id
                and inn.needs_next_bowler
            ):
                raise AppError(
                    code="CONSECUTIVE_OVER_NOT_ALLOWED",
                    message="Same bowler cannot bowl consecutive overs unless overridden.",
                    status_code=400,
                )
            inn.current_bowler_id = bowler_id
            if inn.needs_next_bowler:
                inn.current_over_balls = []
            inn.needs_next_bowler = False
            _get_bowler(inn, bowler_id)
            continue

        if ev_type == "REVISE_TARGET":
            if ev.get("revised_target") is not None:
                inn.target = int(ev["revised_target"])
            if ev.get("revised_overs") is not None:
                inn.overs_limit = float(ev["revised_overs"])
            continue

        if ev_type == "END_INNINGS":
            inn.is_complete = True
            inn.needs_next_batter = False
            inn.needs_next_bowler = False
            if inn_num == 1:
                match_status = "INNINGS_BREAK"
                get_innings(2)
                current_innings_num = 2
            elif inn_num == 3:
                match_status = "INNINGS_BREAK"
                get_innings(4)
                current_innings_num = 4
            continue

        if ev_type == "START_SUPER_OVER":
            match_status = "SUPER_OVER"
            current_innings_num = 3
            get_innings(3)
            continue

        if ev_type in ("DELIVERY", "EDIT", "RETIRE_HURT", "SWAP_STRIKE") and (
            inn.is_complete or match_status == "COMPLETED"
        ):
            raise AppError(
                code="INNINGS_COMPLETE",
                message=(
                    "Match is already completed. No more deliveries can be scored."
                    if match_status == "COMPLETED"
                    else f"Innings {inn_num} is already complete. No more deliveries can be scored."
                ),
                status_code=400,
            )

        if ev_type == "RETIRE_HURT":
            dismissed_id = ev.get("dismissed_batter_id") or striker_id
            next_id = ev.get("next_batter_id")
            if dismissed_id:
                b = _get_batter(inn, dismissed_id)
                b.dismissal_text = "retired hurt"
            if inn.striker_id == dismissed_id:
                inn.striker_id = next_id
            elif inn.non_striker_id == dismissed_id:
                inn.non_striker_id = next_id
            inn.needs_next_batter = next_id is None
            continue

        if ev_type not in ("DELIVERY", "EDIT"):
            continue

        # Consecutive over guard at start of a new over
        if (
            inn.needs_next_bowler
            and not allow_consecutive_overs
            and not ev.get("allow_consecutive_override", False)
            and inn.last_over_bowler_id
            and bowler_id == inn.last_over_bowler_id
        ):
            raise AppError(
                code="CONSECUTIVE_OVER_NOT_ALLOWED",
                message="Same bowler cannot bowl consecutive overs unless overridden.",
                status_code=400,
            )

        if inn.needs_next_bowler:
            inn.current_over_balls = []
            inn.needs_next_bowler = False

        # Once a delivery arrives with both crease batters set, clear the pending new-batter prompt
        if inn.needs_next_batter and striker_id and non_striker_id:
            inn.needs_next_batter = False

        inn.striker_id = striker_id
        inn.non_striker_id = non_striker_id
        inn.current_bowler_id = bowler_id

        batter = _get_batter(inn, striker_id)
        _get_batter(inn, non_striker_id)
        bowler = _get_bowler(inn, bowler_id)

        runs_off_bat = int(ev.get("runs_off_bat", 0))
        extra_type = ev.get("extra_type", "NONE")
        extra_runs = int(ev.get("extra_runs", 0))
        overthrow_runs = int(ev.get("overthrow_runs", 0))
        is_wicket = bool(ev.get("is_wicket", False))
        dismissal_type = ev.get("dismissal_type")
        dismissed_batter_id = ev.get("dismissed_batter_id") or striker_id
        next_batter_id = ev.get("next_batter_id")

        # Free Hit dismissal protection (MCC Law 21.19)
        if (
            is_wicket
            and dismissal_type
            and inn.is_free_hit
            and dismissal_type in BOWLER_CREDITED_DISMISSALS
        ):
            raise AppError(
                code="FREE_HIT_DISMISSAL_NOT_ALLOWED",
                message=f"Batter cannot be out {dismissal_type.replace('_', ' ').title()} on a Free Hit (only Run Out / Obstructing Field).",
                status_code=400,
            )

        # No Ball dismissal guard (cannot be Bowled, Caught, LBW, Stumped, or Hit Wicket off a No Ball)
        if (
            is_wicket
            and dismissal_type
            and extra_type == "NO_BALL"
            and dismissal_type in BOWLER_CREDITED_DISMISSALS
        ):
            raise AppError(
                code="NO_BALL_DISMISSAL_NOT_ALLOWED",
                message=f"Batter cannot be out {dismissal_type.replace('_', ' ').title()} off a No Ball.",
                status_code=400,
            )

        is_legal = extra_type not in ("WIDE", "NO_BALL", "PENALTY")
        total_delivery_runs = 0
        bowler_charged_runs = 0
        physical_runs_for_swap = 0

        is_zero_run_extra = ev.get("commentary") == "ZERO_RUN"
        eff_wd_penalty = 0 if is_zero_run_extra else wide_penalty_runs
        eff_nb_penalty = 0 if is_zero_run_extra else no_ball_penalty_runs

        if extra_type == "WIDE":
            wide_total = eff_wd_penalty + extra_runs + overthrow_runs
            total_delivery_runs = wide_total
            bowler_charged_runs = wide_total
            inn.wides += wide_total
            bowler.wides += 1
            physical_runs_for_swap = extra_runs + overthrow_runs
        elif extra_type == "NO_BALL":
            nb_total = eff_nb_penalty + runs_off_bat + extra_runs + overthrow_runs
            total_delivery_runs = nb_total
            bowler_charged_runs = eff_nb_penalty + runs_off_bat + overthrow_runs
            inn.no_balls += eff_nb_penalty
            if extra_runs > 0:
                inn.byes += extra_runs
            bowler.no_balls += 1
            batter.runs += runs_off_bat + overthrow_runs
            batter.balls += 1
            if runs_off_bat == 4:
                batter.fours += 1
            elif runs_off_bat == 6:
                batter.sixes += 1
            physical_runs_for_swap = runs_off_bat + extra_runs + overthrow_runs
            if free_hit_on_no_ball:
                inn.is_free_hit = True
        elif extra_type == "BYE":
            bye_total = extra_runs + overthrow_runs
            total_delivery_runs = bye_total
            inn.byes += bye_total
            batter.balls += 1
            physical_runs_for_swap = bye_total
        elif extra_type == "LEG_BYE":
            lb_total = extra_runs + overthrow_runs
            total_delivery_runs = lb_total
            inn.leg_byes += lb_total
            batter.balls += 1
            physical_runs_for_swap = lb_total
        elif extra_type == "PENALTY":
            pen_total = extra_runs if extra_runs > 0 else int(rules.get("penalty_runs_default", 5))
            total_delivery_runs = pen_total
            inn.penalties += pen_total
            physical_runs_for_swap = 0
        else:
            bat_total = runs_off_bat + overthrow_runs
            total_delivery_runs = bat_total
            bowler_charged_runs = bat_total
            batter.runs += bat_total
            batter.balls += 1
            if runs_off_bat == 4:
                batter.fours += 1
            elif runs_off_bat == 6:
                batter.sixes += 1
            physical_runs_for_swap = bat_total

        inn.runs += total_delivery_runs
        inn.partnership_runs += total_delivery_runs
        bowler.runs += bowler_charged_runs
        bowler.current_over_runs += bowler_charged_runs

        if is_legal:
            inn.legal_balls += 1
            inn.partnership_balls += 1
            bowler.legal_balls += 1
            bowler.current_over_legal_balls += 1
            # Clear free hit after a legal delivery
            inn.is_free_hit = False

        badge_label, badge_kind = _badge_for_delivery(
            runs_off_bat,
            extra_type,
            extra_runs,
            overthrow_runs,
            is_wicket,
            dismissal_type,
            wide_penalty_runs=(-1 if extra_type == "NO_BALL" and eff_nb_penalty == 0 else eff_wd_penalty),
        )
        inn.current_over_balls.append(
            {
                "event_id": ev.get("id", ev.get("client_event_id")),
                "client_event_id": ev.get("client_event_id"),
                "label": badge_label,
                "kind": badge_kind,
                "is_legal": is_legal,
                "runs_total": total_delivery_runs,
            }
        )

        # Handle wickets & dismissals
        if is_wicket and dismissal_type:
            d_batter = _get_batter(inn, dismissed_batter_id)
            if dismissal_type in NON_OUT_DISMISSALS:
                d_batter.dismissal_text = "retired hurt"
            else:
                d_batter.is_out = True
                fielder_id = ev.get("fielder_id")
                if dismissal_type == "CAUGHT" and fielder_id:
                    if fielder_id == bowler_id:
                        d_batter.dismissal_text = f"c & b {bowler_id}"
                    else:
                        d_batter.dismissal_text = f"c {fielder_id} b {bowler_id}"
                elif dismissal_type == "RUN_OUT" and fielder_id:
                    d_batter.dismissal_text = f"run out ({fielder_id})"
                elif dismissal_type == "STUMPED" and fielder_id:
                    d_batter.dismissal_text = f"st {fielder_id} b {bowler_id}"
                elif dismissal_type == "LBW":
                    d_batter.dismissal_text = f"lbw b {bowler_id}"
                elif dismissal_type == "BOWLED":
                    d_batter.dismissal_text = f"b {bowler_id}"
                else:
                    d_batter.dismissal_text = dismissal_type.lower().replace("_", " ")

                inn.wickets += 1
                inn.fall_of_wickets.append(
                    f"{inn.runs}/{inn.wickets} ({dismissed_batter_id}, {format_overs(inn.legal_balls, balls_per_over)})"
                )
                if dismissal_type in BOWLER_CREDITED_DISMISSALS:
                    bowler.wickets += 1

            inn.partnership_runs = 0
            inn.partnership_balls = 0

            # Rotate strike for completed runs before replacing dismissed batter
            if physical_runs_for_swap % 2 == 1:
                inn.striker_id, inn.non_striker_id = inn.non_striker_id, inn.striker_id

            if inn.striker_id == dismissed_batter_id:
                inn.striker_id = next_batter_id
            elif inn.non_striker_id == dismissed_batter_id:
                inn.non_striker_id = next_batter_id
            inn.needs_next_batter = next_batter_id is None and inn.wickets < (inn.players_per_side - 1)
        else:
            # Normal odd-run strike rotation
            if physical_runs_for_swap % 2 == 1:
                inn.striker_id, inn.non_striker_id = inn.non_striker_id, inn.striker_id

        # Check end of over
        if is_legal and inn.legal_balls > 0 and inn.legal_balls % balls_per_over == 0:
            if bowler.current_over_legal_balls == balls_per_over and bowler.current_over_runs == 0:
                bowler.maidens += 1
            bowler.current_over_runs = 0
            bowler.current_over_legal_balls = 0
            inn.last_over_bowler_id = bowler_id
            inn.needs_next_bowler = True
            inn.striker_id, inn.non_striker_id = inn.non_striker_id, inn.striker_id

        # Check innings completion (all out / overs finished / target chased)
        max_balls = int(round(inn.overs_limit * balls_per_over))
        if inn.wickets >= (inn.players_per_side - 1) or inn.legal_balls >= max_balls:
            inn.is_complete = True
            inn.needs_next_batter = False
            inn.needs_next_bowler = False
            if inn_num == 1:
                match_status = "INNINGS_BREAK"
                get_innings(2)
                current_innings_num = 2
            elif inn_num == 3:
                match_status = "INNINGS_BREAK"
                get_innings(4)
                current_innings_num = 4

        if inn.target is not None and inn.runs >= inn.target:
            inn.is_complete = True
            inn.needs_next_batter = False
            inn.needs_next_bowler = False
            match_status = "COMPLETED"
            wkts_left = (inn.players_per_side - 1) - inn.wickets
            result_text = f"Won by {wkts_left} wickets"
        elif inn.is_complete and inn.target is not None:
            inn.needs_next_batter = False
            inn.needs_next_bowler = False
            match_status = "COMPLETED"
            margin = (inn.target - 1) - inn.runs
            if margin == 0:
                result_text = "Match tied"
            else:
                result_text = f"Won by {margin} runs"

    if not innings_map:
        get_innings(1)

    serialized_innings: list[dict[str, Any]] = []
    for inn_num in sorted(innings_map.keys()):
        inn = innings_map[inn_num]
        overs_dec = balls_to_decimal_overs(inn.legal_balls, balls_per_over)
        crr = round(inn.runs / overs_dec, 2) if overs_dec > 0 else 0.0
        max_balls = int(round(inn.overs_limit * balls_per_over))
        balls_remaining = max(max_balls - inn.legal_balls, 0) if inn.target is not None else None
        required_runs = max(inn.target - inn.runs, 0) if inn.target is not None else None
        rrr = (
            round(required_runs / (balls_remaining / balls_per_over), 2)
            if (inn.target is not None and required_runs is not None and balls_remaining and balls_remaining > 0)
            else (0.0 if (inn.target is not None and required_runs == 0) else None)
        )

        batters_out = [
            {
                "player_id": b.player_id,
                "runs": b.runs,
                "balls": b.balls,
                "fours": b.fours,
                "sixes": b.sixes,
                "strike_rate": round((b.runs / b.balls) * 100, 1) if b.balls > 0 else 0.0,
                "is_out": b.is_out,
                "dismissal_text": b.dismissal_text,
                "is_on_strike": b.player_id == inn.striker_id,
            }
            for b in inn.batters.values()
        ]
        bowlers_out = [
            {
                "player_id": bw.player_id,
                "overs_display": format_overs(bw.legal_balls, balls_per_over),
                "legal_balls": bw.legal_balls,
                "maidens": bw.maidens,
                "runs": bw.runs,
                "wickets": bw.wickets,
                "wides": bw.wides,
                "no_balls": bw.no_balls,
                "economy": round(bw.runs / balls_to_decimal_overs(bw.legal_balls, balls_per_over), 2)
                if bw.legal_balls > 0
                else 0.0,
            }
            for bw in inn.bowlers.values()
        ]

        serialized_innings.append(
            {
                "innings_number": inn.innings_number,
                "runs": inn.runs,
                "wickets": inn.wickets,
                "legal_balls": inn.legal_balls,
                "overs_display": format_overs(inn.legal_balls, balls_per_over),
                "overs_limit": inn.overs_limit,
                "balls_per_over": balls_per_over,
                "crr": crr,
                "rrr": rrr,
                "target": inn.target,
                "required_runs": required_runs,
                "balls_remaining": balls_remaining,
                "is_free_hit": inn.is_free_hit,
                "is_complete": inn.is_complete,
                "extras": {
                    "total": inn.wides + inn.no_balls + inn.byes + inn.leg_byes + inn.penalties,
                    "wides": inn.wides,
                    "no_balls": inn.no_balls,
                    "byes": inn.byes,
                    "leg_byes": inn.leg_byes,
                    "penalties": inn.penalties,
                },
                "striker_id": inn.striker_id,
                "non_striker_id": inn.non_striker_id,
                "current_bowler_id": inn.current_bowler_id,
                "last_over_bowler_id": inn.last_over_bowler_id,
                "needs_next_bowler": inn.needs_next_bowler,
                "needs_next_batter": inn.needs_next_batter,
                "partnership": {
                    "runs": inn.partnership_runs,
                    "balls": inn.partnership_balls,
                    "batter_one_id": inn.striker_id or "",
                    "batter_two_id": inn.non_striker_id or "",
                },
                "current_over_balls": inn.current_over_balls,
                "batters": batters_out,
                "bowlers": bowlers_out,
                "fall_of_wickets": inn.fall_of_wickets,
            }
        )

    return {
        "match_id": match_id,
        "status": match_status,
        "current_innings": current_innings_num,
        "result_text": result_text,
        "rules": {
            "match_format": rules.get("match_format", "T20"),
            "overs_per_innings": overs_per_innings,
            "balls_per_over": balls_per_over,
            "players_per_side": players_per_side,
            "allow_consecutive_overs": allow_consecutive_overs,
            "free_hit_on_no_ball": free_hit_on_no_ball,
            "wide_penalty_runs": wide_penalty_runs,
            "no_ball_penalty_runs": no_ball_penalty_runs,
            "penalty_runs_default": int(rules.get("penalty_runs_default", 5)),
        },
        "innings": serialized_innings,
        "event_count": len(active_events),
    }

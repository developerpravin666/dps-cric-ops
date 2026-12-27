from __future__ import annotations

import pytest

from app.core.errors import AppError
from app.services.scoring_engine import compute_match_snapshot, format_overs


def _ev(
    seq: int,
    striker: str = "A1",
    non_striker: str = "A2",
    bowler: str = "B1",
    **kwargs,
) -> dict:
    base = {
        "id": f"ev-{seq}",
        "client_event_id": f"c-{seq}",
        "sequence_no": seq,
        "event_type": "DELIVERY",
        "innings_number": 1,
        "striker_id": striker,
        "non_striker_id": non_striker,
        "bowler_id": bowler,
        "runs_off_bat": 0,
        "extra_type": "NONE",
        "extra_runs": 0,
        "overthrow_runs": 0,
        "is_wicket": False,
        "dismissal_type": None,
        "dismissed_batter_id": None,
        "fielder_id": None,
        "next_batter_id": None,
        "replaces_event_id": None,
        "is_voided": False,
    }
    base.update(kwargs)
    return base


def test_format_overs_handles_custom_balls_per_over() -> None:
    assert format_overs(14, 6) == "2.2"
    assert format_overs(11, 5) == "2.1"


def test_extras_free_hit_and_strike_rotation() -> None:
    rules = {"overs_per_innings": 20, "balls_per_over": 6, "players_per_side": 11, "free_hit_on_no_ball": True}
    events = [
        _ev(1, runs_off_bat=1),  # 1/0 (0.1), strike rotates to A2
        _ev(2, striker="A2", non_striker="A1", extra_type="WIDE", extra_runs=1),  # +2 (Wd+1), illegal, odd extra swaps
        _ev(3, striker="A1", non_striker="A2", extra_type="NO_BALL", runs_off_bat=4),  # +5, illegal, free hit next
        _ev(4, striker="A1", non_striker="A2", extra_type="LEG_BYE", extra_runs=2),  # +2, legal, clears free hit
        _ev(5, striker="A1", non_striker="A2", extra_type="PENALTY", extra_runs=5),  # +5, illegal
    ]
    snap = compute_match_snapshot("m1", rules, events)
    inn = snap["innings"][0]

    assert inn["runs"] == 15
    assert inn["wickets"] == 0
    assert inn["legal_balls"] == 2
    assert inn["overs_display"] == "0.2"
    assert inn["is_free_hit"] is False
    assert inn["extras"] == {"total": 10, "wides": 2, "no_balls": 1, "byes": 0, "leg_byes": 2, "penalties": 5}


def test_no_ball_sets_free_hit_flag() -> None:
    rules = {"overs_per_innings": 20, "balls_per_over": 6, "players_per_side": 11, "free_hit_on_no_ball": True}
    snap = compute_match_snapshot("m1", rules, [_ev(1, extra_type="NO_BALL", runs_off_bat=0)])
    assert snap["innings"][0]["is_free_hit"] is True
    assert snap["innings"][0]["runs"] == 1
    assert snap["innings"][0]["legal_balls"] == 0


def test_wicket_run_out_and_retired_hurt() -> None:
    rules = {"overs_per_innings": 20, "balls_per_over": 6, "players_per_side": 11}
    events = [
        _ev(
            1,
            striker="A1",
            non_striker="A2",
            bowler="B1",
            runs_off_bat=1,
            is_wicket=True,
            dismissal_type="RUN_OUT",
            dismissed_batter_id="A2",
            fielder_id="F1",
            next_batter_id="A3",
        ),
        _ev(
            2,
            event_type="RETIRE_HURT",
            striker="A1",
            non_striker="A3",
            bowler="B1",
            dismissed_batter_id="A1",
            next_batter_id="A4",
        ),
    ]
    snap = compute_match_snapshot("m1", rules, events)
    inn = snap["innings"][0]

    assert inn["wickets"] == 1
    assert inn["runs"] == 1
    bowler = inn["bowlers"][0]
    assert bowler["wickets"] == 0  # Run out not credited to bowler
    assert any(b["player_id"] == "A2" and b["is_out"] for b in inn["batters"])
    assert any(b["player_id"] == "A1" and not b["is_out"] and b["dismissal_text"] == "retired hurt" for b in inn["batters"])


def test_over_completion_and_consecutive_bowler_guard() -> None:
    rules = {"overs_per_innings": 2, "balls_per_over": 6, "players_per_side": 11, "allow_consecutive_overs": False}
    events = [_ev(i, runs_off_bat=0, bowler="B1") for i in range(1, 7)]
    snap = compute_match_snapshot("m1", rules, events)
    inn = snap["innings"][0]

    assert inn["overs_display"] == "1.0"
    assert inn["needs_next_bowler"] is True
    assert inn["bowlers"][0]["maidens"] == 1
    assert inn["striker_id"] == "A2"  # End of over strike swap

    with pytest.raises(AppError) as exc:
        compute_match_snapshot("m1", rules, events + [_ev(7, striker="A2", non_striker="A1", bowler="B1")])
    assert exc.value.code == "CONSECUTIVE_OVER_NOT_ALLOWED"


def test_undo_and_edit_previous_ball_recompute_cleanly() -> None:
    rules = {"overs_per_innings": 20, "balls_per_over": 6, "players_per_side": 11}
    events = [
        _ev(1, runs_off_bat=4),
        _ev(2, runs_off_bat=6),
    ]
    # Undo ball 2
    events[1]["is_voided"] = True
    snap_undone = compute_match_snapshot("m1", rules, events)
    assert snap_undone["innings"][0]["runs"] == 4
    assert snap_undone["innings"][0]["legal_balls"] == 1

    # Edit ball 1 (4 -> 2) via superseding event
    events.append(_ev(3, event_type="EDIT", replaces_event_id="ev-1", runs_off_bat=2))
    snap_edited = compute_match_snapshot("m1", rules, events)
    assert snap_edited["innings"][0]["runs"] == 2
    assert snap_edited["innings"][0]["legal_balls"] == 1


def test_dls_revised_target_chase_and_box_cricket_format() -> None:
    rules = {"match_format": "BOX_6", "overs_per_innings": 6, "balls_per_over": 5, "players_per_side": 6}
    events = [
        _ev(1, innings_number=1, runs_off_bat=6),
        _ev(2, innings_number=1, event_type="END_INNINGS"),
        _ev(3, innings_number=2, event_type="REVISE_TARGET", revised_target=10, revised_overs=2.0),
        _ev(4, innings_number=2, striker="B1", non_striker="B2", bowler="A1", runs_off_bat=4),
        _ev(5, innings_number=2, striker="B1", non_striker="B2", bowler="A1", runs_off_bat=6),
    ]
    snap = compute_match_snapshot("m1", rules, events)
    assert snap["status"] == "COMPLETED"
    assert snap["result_text"] == "Won by 5 wickets"
    assert snap["innings"][1]["target"] == 10
    assert snap["innings"][1]["overs_display"] == "0.2"

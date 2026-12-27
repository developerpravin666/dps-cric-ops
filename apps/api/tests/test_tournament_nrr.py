from __future__ import annotations

from app.services.tournament_service import (
    compute_standings,
    generate_knockout_bracket,
    generate_round_robin_fixtures,
)


def test_nrr_all_out_rule_and_sorting() -> None:
    results = [
        {
            "team_id": "t1",
            "team_name": "Royal Strikers",
            "runs_scored": 180,
            "legal_balls_faced": 120,
            "all_out": False,
            "runs_conceded": 120,
            "legal_balls_bowled": 90,  # Bowled out in 15 overs -> counts as 20 overs!
            "opponent_all_out": True,
            "outcome": "WIN",
            "wickets_taken": 10,
        },
        {
            "team_id": "t2",
            "team_name": "Thunder XI",
            "runs_scored": 120,
            "legal_balls_faced": 90,
            "all_out": True,
            "runs_conceded": 180,
            "legal_balls_bowled": 120,
            "opponent_all_out": False,
            "outcome": "LOSS",
            "wickets_taken": 4,
        },
    ]
    standings = compute_standings(results, overs_per_innings=20, balls_per_over=6)
    assert standings[0]["team_id"] == "t1"
    assert standings[0]["points"] == 2
    assert standings[0]["nrr"] == 3.0  # 180/20 - 120/20
    assert standings[1]["nrr"] == -3.0


def test_fixture_and_bracket_generators() -> None:
    rr = generate_round_robin_fixtures(["A", "B", "C", "D"])
    assert len(rr) == 6
    ko = generate_knockout_bracket(["A", "B", "C", "D"])
    assert len(ko) == 2
    assert ko[0]["round_label"] == "Semi-Final"
    assert ko[0]["team_a_id"] == "A"
    assert ko[0]["team_b_id"] == "D"

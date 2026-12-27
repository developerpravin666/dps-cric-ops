from __future__ import annotations

from dataclasses import dataclass

from app.services.scoring_engine import balls_to_decimal_overs


@dataclass
class _TeamStanding:
    team_id: str
    team_name: str
    played: int = 0
    won: int = 0
    lost: int = 0
    tied: int = 0
    no_result: int = 0
    points: int = 0
    runs_scored: int = 0
    balls_faced_for_nrr: int = 0
    runs_conceded: int = 0
    balls_bowled_for_nrr: int = 0
    wickets_taken: int = 0


def compute_standings(
    results: list[dict],
    overs_per_innings: int = 20,
    balls_per_over: int = 6,
) -> list[dict]:
    """Compute tournament standings with official ICC all-out NRR rule."""
    full_quota_balls = overs_per_innings * balls_per_over
    table: dict[str, _TeamStanding] = {}

    for row in results:
        tid = row["team_id"]
        if tid not in table:
            table[tid] = _TeamStanding(team_id=tid, team_name=row["team_name"])
        st = table[tid]
        st.played += 1
        outcome = row["outcome"]
        if outcome == "WIN":
            st.won += 1
            st.points += 2
        elif outcome == "LOSS":
            st.lost += 1
        elif outcome == "TIE":
            st.tied += 1
            st.points += 1
        elif outcome == "NO_RESULT":
            st.no_result += 1
            st.points += 1

        if outcome != "NO_RESULT":
            st.runs_scored += int(row["runs_scored"])
            st.runs_conceded += int(row["runs_conceded"])
            st.balls_faced_for_nrr += (
                full_quota_balls if row.get("all_out") else int(row["legal_balls_faced"])
            )
            st.balls_bowled_for_nrr += (
                full_quota_balls if row.get("opponent_all_out") else int(row["legal_balls_bowled"])
            )
        st.wickets_taken += int(row.get("wickets_taken", 0))

    standings = []
    for st in table.values():
        of = balls_to_decimal_overs(st.balls_faced_for_nrr, balls_per_over)
        ob = balls_to_decimal_overs(st.balls_bowled_for_nrr, balls_per_over)
        for_rate = (st.runs_scored / of) if of > 0 else 0.0
        against_rate = (st.runs_conceded / ob) if ob > 0 else 0.0
        nrr = round(for_rate - against_rate, 3)
        standings.append(
            {
                "team_id": st.team_id,
                "team_name": st.team_name,
                "played": st.played,
                "won": st.won,
                "lost": st.lost,
                "tied": st.tied,
                "no_result": st.no_result,
                "points": st.points,
                "runs_scored": st.runs_scored,
                "overs_faced_decimal": round(of, 3),
                "runs_conceded": st.runs_conceded,
                "overs_bowled_decimal": round(ob, 3),
                "nrr": nrr,
                "_wickets_taken": st.wickets_taken,
            }
        )

    standings.sort(key=lambda r: (r["points"], r["nrr"], r["_wickets_taken"]), reverse=True)
    for r in standings:
        r.pop("_wickets_taken", None)
    return standings


def generate_round_robin_fixtures(team_ids: list[str]) -> list[tuple[str, str]]:
    """Generate single round-robin pairings."""
    fixtures: list[tuple[str, str]] = []
    for i in range(len(team_ids)):
        for j in range(i + 1, len(team_ids)):
            fixtures.append((team_ids[i], team_ids[j]))
    return fixtures


def generate_knockout_bracket(team_ids: list[str]) -> list[dict]:
    """Generate initial knockout round pairings (top vs bottom seeding)."""
    n = len(team_ids)
    if n < 2:
        return []
    label = "Final" if n == 2 else ("Semi-Final" if n <= 4 else "Quarter-Final")
    pairings: list[dict] = []
    for i in range(n // 2):
        pairings.append(
            {
                "round_label": label,
                "match_no": i + 1,
                "team_a_id": team_ids[i],
                "team_b_id": team_ids[n - 1 - i],
            }
        )
    return pairings

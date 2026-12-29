import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { apiRequest, DEFAULT_TENANT_SLUG, type AuthSession } from "../lib/api";
import { exportMatchReportPdf, type PdfBowlerExtras } from "../lib/exportMatchPdf";
import { StumpsSummaryCard } from "./StumpsSummaryCard";

interface BatterLine {
  player_id: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strike_rate: number;
  is_out: boolean;
  dismissal_text: string;
  is_on_strike: boolean;
}

interface BowlerLine {
  player_id: string;
  overs_display: string;
  maidens: number;
  runs: number;
  wickets: number;
  wides: number;
  no_balls: number;
  economy: number;
}

interface InningsSnapshot {
  innings_number: number;
  runs: number;
  wickets: number;
  legal_balls: number;
  overs_display: string;
  overs_limit: number;
  balls_per_over: number;
  crr: number;
  rrr: number | null;
  target: number | null;
  is_complete: boolean;
  extras: {
    total: number;
    wides: number;
    no_balls: number;
    byes: number;
    leg_byes: number;
    penalties: number;
  };
  batters: BatterLine[];
  bowlers: BowlerLine[];
  fall_of_wickets: string[];
}

interface MatchSnapshot {
  match_id: string;
  status: string;
  current_innings: number;
  result_text: string | null;
  team_a_name?: string;
  team_b_name?: string;
  venue_name?: string | null;
  toss_winner_name?: string | null;
  toss_decision?: string | null;
  rules: {
    match_format: string;
    overs_per_innings: number;
    balls_per_over: number;
    players_per_side: number;
  };
  innings: InningsSnapshot[];
  event_count: number;
}

interface MatchTeamsPayload {
  team_a_id: string;
  team_a_name: string;
  team_b_id: string;
  team_b_name: string;
  batting_first_team_id: string;
  team_a_players: { id: string; full_name: string; nickname?: string | null; role: string }[];
  team_b_players: { id: string; full_name: string; nickname?: string | null; role: string }[];
}

interface BallEventRecord {
  id: string;
  sequence_no: number;
  event_type: string;
  innings_number: number;
  striker_id: string;
  non_striker_id: string;
  bowler_id: string;
  runs_off_bat: number;
  extra_type: string;
  extra_runs: number;
  overthrow_runs: number;
  is_wicket: boolean;
  dismissal_type: string | null;
  dismissed_batter_id: string | null;
  fielder_id: string | null;
  replaces_event_id?: string | null;
  commentary?: string | null;
  is_voided: boolean;
}

interface OverGroup {
  innings_number: number;
  over_number: number;
  overs_label?: string;
  bowler_id: string;
  bowler_figures?: string;
  batters_line?: { name: string; score: string }[];
  runs_in_over: number;
  wickets_in_over: number;
  score_after: string;
  balls: { label: string; kind: string; id: string }[];
}

interface Props {
  session: AuthSession | null;
}

function ballDisplay(ev: BallEventRecord): { label: string; kind: string; runs: number; isLegal: boolean } {
  const isLegal = !["WIDE", "NO_BALL", "PENALTY"].includes(ev.extra_type);
  const overthrow = ev.overthrow_runs || 0;
  if (ev.is_wicket && ev.dismissal_type !== "RETIRED_HURT") {
    const runs =
      ev.extra_type === "WIDE"
        ? 1 + ev.extra_runs + overthrow
        : ev.extra_type === "NO_BALL"
        ? 1 + ev.runs_off_bat + ev.extra_runs + overthrow
        : ev.runs_off_bat + ev.extra_runs + overthrow;
    return { label: "W", kind: "wicket", runs, isLegal };
  }
  if (ev.extra_type === "WIDE") {
    const total = 1 + ev.extra_runs + overthrow;
    return { label: ev.extra_runs ? `${total}Wd` : "Wd", kind: "extra", runs: total, isLegal: false };
  }
  if (ev.extra_type === "NO_BALL") {
    const total = 1 + ev.runs_off_bat + ev.extra_runs + overthrow;
    const add = ev.runs_off_bat + ev.extra_runs + overthrow;
    return { label: add ? `${add}Nb` : "Nb", kind: "extra", runs: total, isLegal: false };
  }
  if (ev.extra_type === "BYE") {
    const total = ev.extra_runs + overthrow;
    return { label: `${total}B`, kind: "extra", runs: total, isLegal: true };
  }
  if (ev.extra_type === "LEG_BYE") {
    const total = ev.extra_runs + overthrow;
    return { label: `${total}Lb`, kind: "extra", runs: total, isLegal: true };
  }
  if (ev.extra_type === "PENALTY") {
    const total = ev.extra_runs || 5;
    return { label: `+${total}P`, kind: "extra", runs: total, isLegal: false };
  }
  const total = ev.runs_off_bat + overthrow;
  if (total === 4) return { label: "4", kind: "four", runs: 4, isLegal: true };
  if (total === 6) return { label: "6", kind: "six", runs: 6, isLegal: true };
  if (total === 0) return { label: "0", kind: "dot", runs: 0, isLegal: true };
  return { label: String(total), kind: "run", runs: total, isLegal: true };
}

export function MatchDetailsPage({ session }: Props) {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const tenantSlug = session?.tenant_slug || DEFAULT_TENANT_SLUG;

  const [snapshot, setSnapshot] = useState<MatchSnapshot | null>(null);
  const [matchTeams, setMatchTeams] = useState<MatchTeamsPayload | null>(null);
  const [events, setEvents] = useState<BallEventRecord[]>([]);
  const [tab, setTab] = useState<"summary" | "scorecard" | "overs" | "ballbyball">("summary");
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const loadDetails = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setErr(null);
    try {
      const [snap, evs, teams] = await Promise.all([
        apiRequest<MatchSnapshot>(`/scoring/public/${tenantSlug}/matches/${id}/snapshot`),
        apiRequest<BallEventRecord[]>(`/scoring/public/${tenantSlug}/matches/${id}/events`),
        apiRequest<MatchTeamsPayload>(`/scoring/public/${tenantSlug}/matches/${id}/players`).catch(
          () => null
        ),
      ]);
      setSnapshot(snap);
      setEvents(evs);
      setMatchTeams(teams);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to load match details");
    } finally {
      setLoading(false);
    }
  }, [id, tenantSlug]);

  useEffect(() => {
    void loadDetails();
  }, [loadDetails]);

  const getTeamNameForInnings = useCallback(
    (innNum: number) => {
      if (!snapshot) return `Innings ${innNum}`;
      const isOdd = innNum % 2 === 1;
      if (matchTeams) {
        const aFirst = matchTeams.batting_first_team_id === matchTeams.team_a_id;
        return (isOdd ? aFirst : !aFirst) ? matchTeams.team_a_name : matchTeams.team_b_name;
      }
      return isOdd ? snapshot.team_a_name || "Team A" : snapshot.team_b_name || "Team B";
    },
    [snapshot, matchTeams]
  );

  const getDidNotBat = useCallback(
    (inn: InningsSnapshot) => {
      if (!matchTeams) return [];
      const isOdd = inn.innings_number % 2 === 1;
      const aFirst = matchTeams.batting_first_team_id === matchTeams.team_a_id;
      const squad = (isOdd ? aFirst : !aFirst) ? matchTeams.team_a_players : matchTeams.team_b_players;
      const batted = new Set(inn.batters.map((b) => b.player_id));
      return squad.filter((p) => !batted.has(p.full_name));
    },
    [matchTeams]
  );

  // Auto-computed MVP / Player of the Match (Stumps "Super Stars" style)
  const mvp = useMemo(() => {
    if (!snapshot) return null;
    const points = new Map<string, { name: string; pts: number; detail: string[] }>();
    const add = (name: string, p: number, note: string) => {
      const prev = points.get(name) || { name, pts: 0, detail: [] };
      prev.pts += p;
      prev.detail.push(note);
      points.set(name, prev);
    };
    for (const inn of snapshot.innings) {
      for (const b of inn.batters) {
        if (b.runs > 0 || b.balls > 0) {
          add(b.player_id, b.runs + b.fours + b.sixes * 2, `${b.runs}(${b.balls})`);
        }
      }
      for (const bw of inn.bowlers) {
        if (bw.wickets > 0 || bw.maidens > 0) {
          add(bw.player_id, bw.wickets * 25 + bw.maidens * 10, `${bw.wickets}-${bw.runs}`);
        }
      }
    }
    const sorted = [...points.values()].sort((a, b) => b.pts - a.pts);
    return sorted[0] && sorted[0].pts > 0 ? sorted[0] : null;
  }, [snapshot]);

  // Over-by-over breakdown & per-bowler 0s/4s/6s computed chronologically from active deliveries
  const { oversByInnings, bowlerExtrasByInnings } = useMemo(() => {
    const ballsPerOver = snapshot?.rules.balls_per_over || 6;
    const superseded = new Set(
      events.filter((e) => e.replaces_event_id && !e.is_voided).map((e) => e.replaces_event_id!)
    );
    const activeChron = [...events]
      .filter(
        (e) =>
          !e.is_voided && !superseded.has(e.id) && ["DELIVERY", "EDIT"].includes(e.event_type)
      )
      .sort((a, b) => a.sequence_no - b.sequence_no);

    const map = new Map<number, OverGroup[]>();
    const bxMap = new Map<number, Map<string, PdfBowlerExtras>>();
    const tracker = new Map<
      number,
      {
        legal: number;
        runs: number;
        wkts: number;
        current: OverGroup | null;
        batStats: Map<string, { runs: number; balls: number }>;
        bowlStats: Map<
          string,
          { legal: number; maidens: number; runs: number; wkts: number; ovRuns: number; ovLegal: number }
        >;
      }
    >();

    for (const ev of activeChron) {
      const t = tracker.get(ev.innings_number) || {
        legal: 0,
        runs: 0,
        wkts: 0,
        current: null,
        batStats: new Map(),
        bowlStats: new Map(),
      };
      const disp = ballDisplay(ev);
      const overNum = Math.floor(t.legal / ballsPerOver) + 1;

      if (!t.current || t.current.over_number !== overNum) {
        t.current = {
          innings_number: ev.innings_number,
          over_number: overNum,
          overs_label: String(overNum),
          bowler_id: ev.bowler_id,
          bowler_figures: "0.0 - 0 - 0 - 0",
          batters_line: [],
          runs_in_over: 0,
          wickets_in_over: 0,
          score_after: "0/0",
          balls: [],
        };
        const arr = map.get(ev.innings_number) || [];
        arr.push(t.current);
        map.set(ev.innings_number, arr);
      }

      // Per-bowler 0s/4s/6s
      const innBx = bxMap.get(ev.innings_number) || new Map<string, PdfBowlerExtras>();
      const bStatEx = innBx.get(ev.bowler_id) || { zeros: 0, fours: 0, sixes: 0 };
      if (disp.isLegal && disp.runs === 0 && disp.kind !== "wicket") bStatEx.zeros += 1;
      if (ev.runs_off_bat === 4) bStatEx.fours += 1;
      if (ev.runs_off_bat === 6) bStatEx.sixes += 1;
      innBx.set(ev.bowler_id, bStatEx);
      bxMap.set(ev.innings_number, innBx);

      // Cumulative batter stats
      const bs = t.batStats.get(ev.striker_id) || { runs: 0, balls: 0 };
      if (ev.extra_type !== "WIDE" && ev.extra_type !== "PENALTY") {
        bs.balls += 1;
      }
      if (ev.extra_type === "NONE" || ev.extra_type === "NO_BALL") {
        bs.runs += ev.runs_off_bat + (ev.overthrow_runs || 0);
      }
      t.batStats.set(ev.striker_id, bs);
      if (!t.batStats.has(ev.non_striker_id)) {
        t.batStats.set(ev.non_striker_id, { runs: 0, balls: 0 });
      }

      // Cumulative bowler stats
      const bw = t.bowlStats.get(ev.bowler_id) || {
        legal: 0,
        maidens: 0,
        runs: 0,
        wkts: 0,
        ovRuns: 0,
        ovLegal: 0,
      };
      const bowlRuns =
        ev.extra_type === "BYE" || ev.extra_type === "LEG_BYE" || ev.extra_type === "PENALTY"
          ? 0
          : ev.extra_type === "NO_BALL"
          ? (ev.commentary === "ZERO_RUN" ? 0 : 1) + ev.runs_off_bat + (ev.overthrow_runs || 0)
          : disp.runs;
      bw.runs += bowlRuns;
      bw.ovRuns += bowlRuns;
      if (disp.isLegal) {
        bw.legal += 1;
        bw.ovLegal += 1;
      }
      if (
        ev.is_wicket &&
        ev.dismissal_type &&
        ["BOWLED", "CAUGHT", "LBW", "STUMPED", "HIT_WICKET"].includes(ev.dismissal_type)
      ) {
        bw.wkts += 1;
      }
      if (disp.isLegal && bw.ovLegal === ballsPerOver) {
        if (bw.ovRuns === 0) bw.maidens += 1;
        bw.ovRuns = 0;
        bw.ovLegal = 0;
      }
      t.bowlStats.set(ev.bowler_id, bw);

      t.runs += disp.runs;
      t.current.runs_in_over += disp.runs;
      if (disp.kind === "wicket") {
        t.wkts += 1;
        t.current.wickets_in_over += 1;
      }
      if (disp.isLegal) t.legal += 1;

      const overRem = t.legal % ballsPerOver;
      const fullOvers = Math.floor(t.legal / ballsPerOver);
      t.current.overs_label = overRem === 0 ? String(fullOvers) : `${fullOvers}.${overRem}`;
      t.current.score_after = `${t.runs}/${t.wkts}`;
      t.current.bowler_figures = `${Math.floor(bw.legal / ballsPerOver)}.${bw.legal % ballsPerOver} - ${bw.maidens} - ${bw.runs} - ${bw.wkts}`;

      const ns = t.batStats.get(ev.non_striker_id) || { runs: 0, balls: 0 };
      t.current.batters_line = [
        { name: ev.striker_id, score: `${bs.runs}(${bs.balls})` },
        { name: ev.non_striker_id, score: `${ns.runs}(${ns.balls})` },
      ];
      t.current.balls.push({ id: ev.id, label: disp.label, kind: disp.kind });
      tracker.set(ev.innings_number, t);
    }

    return { oversByInnings: map, bowlerExtrasByInnings: bxMap };
  }, [events, snapshot]);

  return (
    <section>
      <div className="card row-between" style={{ padding: 14 }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <button type="button" className="tab-btn" onClick={() => navigate("/matches")}>
            ← Back to Matches
          </button>
          <button
            type="button"
            className={`tab-btn ${tab === "summary" ? "active" : ""}`}
            onClick={() => setTab("summary")}
          >
            Summary
          </button>
          <button
            type="button"
            className={`tab-btn ${tab === "scorecard" ? "active" : ""}`}
            onClick={() => setTab("scorecard")}
          >
            Scorecard
          </button>
          <button
            type="button"
            className={`tab-btn ${tab === "overs" ? "active" : ""}`}
            onClick={() => setTab("overs")}
          >
            Overs
          </button>
          <button
            type="button"
            className={`tab-btn ${tab === "ballbyball" ? "active" : ""}`}
            onClick={() => setTab("ballbyball")}
          >
            Ball-by-Ball ({events.length})
          </button>
        </div>
        {id && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {snapshot && (
              <button
                type="button"
                className="pad-btn"
                onClick={() => {
                  const ok = exportMatchReportPdf({
                    snapshot,
                    getTeamName: getTeamNameForInnings,
                    oversByInnings,
                    bowlerExtrasByInnings,
                    mvpName: mvp ? mvp.name : null,
                  });
                  if (!ok) {
                    setErr("Please allow pop-ups in your browser to export the PDF match report.");
                  }
                }}
              >
                Export PDF
              </button>
            )}
            <button
              type="button"
              className="pad-btn primary"
              onClick={() => navigate(`/live?match=${id}`)}
            >
              {snapshot?.status === "COMPLETED" ? "Open Match" : "Live Scorer"}
            </button>
          </div>
        )}
      </div>

      {err && <div className="alert error">{err}</div>}
      {loading && <div className="card">Loading match details…</div>}

      {!loading && snapshot && (
        <>
          {/* Match Center Hero Header */}
          <div className="stumps-hero">
            <div className="stumps-hero-top">
              <span className="live-pill">
                {snapshot.status} • {snapshot.rules.match_format} • {snapshot.rules.overs_per_innings} ov
              </span>
              <span className="stumps-matchup">{snapshot.venue_name || "Home Ground"}</span>
            </div>
            <h2 style={{ margin: "10px 0 4px" }}>
              {snapshot.team_a_name} vs {snapshot.team_b_name}
            </h2>
            {snapshot.toss_winner_name && (
              <div className="stumps-toss-line">
                Toss: {snapshot.toss_winner_name} elected to {snapshot.toss_decision}
              </div>
            )}
            {snapshot.result_text && (
              <div className="alert success" style={{ marginTop: 10, marginBottom: 0 }}>
                <strong>Result:</strong> {snapshot.result_text}
              </div>
            )}
            <div className="stumps-rate-pills" style={{ marginTop: 14 }}>
              {snapshot.innings.map((inn) => (
                <div key={inn.innings_number} className="stumps-stat-box accent">
                  <span className="stumps-stat-lbl">
                    {getTeamNameForInnings(inn.innings_number).toUpperCase()} (INN {inn.innings_number})
                  </span>
                  <strong>
                    {inn.runs}/{inn.wickets} ({inn.overs_display})
                  </strong>
                </div>
              ))}
            </div>
          </div>

          {/* TAB 1: STUMPS MATCH SUMMARY */}
          {tab === "summary" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <StumpsSummaryCard
                snapshot={snapshot}
                getTeamName={getTeamNameForInnings}
              />
              {mvp && (
                <div className="alert success row-between" style={{ width: "100%", margin: 0 }}>
                  <span>
                    🏆 <strong>Player of the Match (MVP):</strong> {mvp.name}
                  </span>
                  <span className="role-pill">
                    {mvp.detail.join(" • ")} ({mvp.pts} pts)
                  </span>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: FULL SCORECARD (ALL INNINGS) */}
          {tab === "scorecard" &&
            snapshot.innings.map((inn) => {
              const dnb = getDidNotBat(inn);
              return (
                <div key={inn.innings_number} className="card table-wrap">
                  <div className="row-between" style={{ marginBottom: 10 }}>
                    <h3 style={{ margin: 0 }}>
                      {getTeamNameForInnings(inn.innings_number)} — Innings {inn.innings_number} (
                      {inn.runs}/{inn.wickets} in {inn.overs_display}/{inn.overs_limit} ov)
                    </h3>
                    <span className="role-pill">
                      CRR {inn.crr.toFixed(2)}
                      {inn.target !== null ? ` • Target ${inn.target}` : ""}
                      {inn.rrr !== null ? ` • RRR ${inn.rrr.toFixed(2)}` : ""}
                    </span>
                  </div>

                  <h4>Batting</h4>
                  <table>
                    <thead>
                      <tr>
                        <th>Batter</th>
                        <th>Dismissal</th>
                        <th>R</th>
                        <th>B</th>
                        <th>4s</th>
                        <th>6s</th>
                        <th>SR</th>
                      </tr>
                    </thead>
                    <tbody>
                      {inn.batters.length === 0 ? (
                        <tr>
                          <td colSpan={7} style={{ color: "var(--muted)" }}>
                            No batting records yet.
                          </td>
                        </tr>
                      ) : (
                        inn.batters.map((b) => (
                          <tr key={b.player_id}>
                            <td>
                              {!b.is_out ? <strong>{b.player_id}</strong> : b.player_id}
                              {!b.is_out && b.is_on_strike && (
                                <span className="badge-striker">*</span>
                              )}
                            </td>
                            <td style={{ color: "var(--muted)" }}>{b.dismissal_text}</td>
                            <td>
                              <strong>{b.runs}</strong>
                            </td>
                            <td>{b.balls}</td>
                            <td>{b.fours}</td>
                            <td>{b.sixes}</td>
                            <td>{b.strike_rate.toFixed(1)}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>

                  <div style={{ fontSize: "0.86rem", marginTop: 10, color: "var(--muted)" }}>
                    <strong>Extras:</strong> {inn.extras.total} (wd {inn.extras.wides}, nb{" "}
                    {inn.extras.no_balls}, b {inn.extras.byes}, lb {inn.extras.leg_byes}, p{" "}
                    {inn.extras.penalties}) &nbsp;•&nbsp; <strong>Total:</strong> {inn.runs}/
                    {inn.wickets} ({inn.overs_display} ov)
                  </div>

                  {dnb.length > 0 && (
                    <div style={{ fontSize: "0.84rem", marginTop: 8, color: "var(--muted)" }}>
                      <strong>Did Not Bat:</strong> {dnb.map((p) => p.full_name).join(", ")}
                    </div>
                  )}

                  {inn.fall_of_wickets.length > 0 && (
                    <div style={{ fontSize: "0.84rem", marginTop: 8, color: "var(--muted)" }}>
                      <strong>Fall of Wickets:</strong> {inn.fall_of_wickets.join(" • ")}
                    </div>
                  )}

                  <h4 style={{ marginTop: 18 }}>Bowling</h4>
                  <table>
                    <thead>
                      <tr>
                        <th>Bowler</th>
                        <th>O</th>
                        <th>M</th>
                        <th>R</th>
                        <th>W</th>
                        <th>Wd</th>
                        <th>Nb</th>
                        <th>ECO</th>
                      </tr>
                    </thead>
                    <tbody>
                      {inn.bowlers.length === 0 ? (
                        <tr>
                          <td colSpan={8} style={{ color: "var(--muted)" }}>
                            No bowling records yet.
                          </td>
                        </tr>
                      ) : (
                        inn.bowlers.map((bw) => (
                          <tr key={bw.player_id}>
                            <td>{bw.player_id}</td>
                            <td>{bw.overs_display}</td>
                            <td>{bw.maidens}</td>
                            <td>{bw.runs}</td>
                            <td>
                              <strong>{bw.wickets}</strong>
                            </td>
                            <td>{bw.wides}</td>
                            <td>{bw.no_balls}</td>
                            <td>{bw.economy.toFixed(2)}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              );
            })}

          {/* TAB 3: OVER-BY-OVER BREAKDOWN */}
          {tab === "overs" && (
            <div>
              {snapshot.innings.map((inn) => {
                const overs = oversByInnings.get(inn.innings_number) || [];
                return (
                  <div key={inn.innings_number} className="card">
                    <h3 style={{ marginTop: 0 }}>
                      {getTeamNameForInnings(inn.innings_number)} — Innings {inn.innings_number}{" "}
                      Overs
                    </h3>
                    {overs.length === 0 ? (
                      <p style={{ color: "var(--muted)", margin: 0 }}>No overs bowled yet.</p>
                    ) : (
                      <div className="form-grid">
                        {overs.map((ov) => (
                          <div key={`${ov.innings_number}-${ov.over_number}`} className="kpi">
                            <div className="row-between" style={{ marginBottom: 8 }}>
                              <span>
                                <strong>Over {ov.over_number}</strong> • {ov.bowler_id}
                              </span>
                              <span className="role-pill">
                                {ov.runs_in_over} runs
                                {ov.wickets_in_over > 0 ? `, ${ov.wickets_in_over} wkt` : ""} •{" "}
                                {ov.score_after}
                              </span>
                            </div>
                            <div className="over-strip" style={{ marginTop: 0 }}>
                              {ov.balls.map((b, i) => (
                                <span key={`${b.id}-${i}`} className={`ball-badge ${b.kind}`}>
                                  {b.label}
                                </span>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* TAB 4: BALL-BY-BALL LOG */}
          {tab === "ballbyball" && (
            <div className="card table-wrap">
              <h3>Complete Ball-by-Ball Log ({events.length})</h3>
              {events.length === 0 ? (
                <p style={{ color: "var(--muted)", margin: 0 }}>No deliveries recorded yet.</p>
              ) : (
                <table>
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Inn</th>
                      <th>Event</th>
                      <th>Striker vs Bowler</th>
                      <th>Bat</th>
                      <th>Extra</th>
                      <th>Wicket</th>
                    </tr>
                  </thead>
                  <tbody>
                    {events.map((ev) => (
                      <tr key={ev.id} style={{ opacity: ev.is_voided ? 0.45 : 1 }}>
                        <td>{ev.sequence_no}</td>
                        <td>{ev.innings_number}</td>
                        <td>
                          {ev.event_type}
                          {ev.is_voided ? " (VOIDED)" : ""}
                        </td>
                        <td>
                          {ev.striker_id} vs {ev.bowler_id}
                        </td>
                        <td>{ev.runs_off_bat}</td>
                        <td>
                          {ev.extra_type !== "NONE" ? `${ev.extra_type} +${ev.extra_runs}` : "—"}
                        </td>
                        <td>
                          {ev.is_wicket
                            ? `${ev.dismissal_type || "OUT"}${ev.fielder_id ? ` (${ev.fielder_id})` : ""}`
                            : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}

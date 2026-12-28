import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  apiRequest,
  DEFAULT_TENANT_SLUG,
  subscribeMatchStream,
  type AuthSession,
} from "../lib/api";
import { ballEventSchema, createMatchSchema, parseOrThrow } from "../lib/schemas";

interface MatchSummary {
  id: string;
  team_a_name: string;
  team_b_name: string;
  venue_name?: string | null;
  status: string;
  match_format: string;
  overs_per_innings: number;
  balls_per_over: number;
  players_per_side: number;
  round_label: string;
  result_text?: string | null;
}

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

interface OverBallBadge {
  event_id: string;
  client_event_id: string;
  label: string;
  kind: "dot" | "run" | "four" | "six" | "wicket" | "extra";
  is_legal: boolean;
  runs_total: number;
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
  required_runs: number | null;
  balls_remaining: number | null;
  is_free_hit: boolean;
  is_complete: boolean;
  extras: {
    total: number;
    wides: number;
    no_balls: number;
    byes: number;
    leg_byes: number;
    penalties: number;
  };
  striker_id: string | null;
  non_striker_id: string | null;
  current_bowler_id: string | null;
  last_over_bowler_id: string | null;
  needs_next_bowler: boolean;
  needs_next_batter: boolean;
  partnership: { runs: number; balls: number };
  current_over_balls: OverBallBadge[];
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
    allow_consecutive_overs: boolean;
    free_hit_on_no_ball: boolean;
  };
  innings: InningsSnapshot[];
  event_count: number;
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
  is_voided: boolean;
  commentary: string | null;
}

const DISMISSAL_OPTIONS = [
  { key: "BOWLED", label: "Bowled" },
  { key: "CAUGHT", label: "Caught" },
  { key: "LBW", label: "LBW" },
  { key: "RUN_OUT", label: "Run Out" },
  { key: "STUMPED", label: "Stumped" },
  { key: "HIT_WICKET", label: "Hit Wicket" },
  { key: "RETIRED_HURT", label: "Retired Hurt" },
  { key: "RETIRED_OUT", label: "Retired Out" },
  { key: "OBSTRUCTING_FIELD", label: "Obstructing Field" },
];

const FORMAT_PRESETS: Record<string, { overs: number; balls: number; players: number }> = {
  T20: { overs: 20, balls: 6, players: 11 },
  ODI: { overs: 50, balls: 6, players: 11 },
  BOX_6: { overs: 6, balls: 6, players: 6 },
  BOX_8: { overs: 8, balls: 6, players: 8 },
  BOX_10: { overs: 10, balls: 6, players: 10 },
  TEST: { overs: 90, balls: 6, players: 11 },
  CUSTOM: { overs: 12, balls: 6, players: 11 },
};

function uid(prefix = "web"): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
}

interface Props {
  session: AuthSession | null;
  onRequireAuth: () => void;
}

export function LiveScorecardPage({ session, onRequireAuth }: Props) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const tenantSlug = session?.tenant_slug || DEFAULT_TENANT_SLUG;
  const canScore = Boolean(
    session && ["platform_admin", "tenant_owner", "tenant_admin", "scorer", "umpire"].includes(session.role)
  );

  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [selectedMatchId, setSelectedMatchId] = useState<string>(
    () => searchParams.get("match") || ""
  );
  const [snapshot, setSnapshot] = useState<MatchSnapshot | null>(null);
  const [eventLog, setEventLog] = useState<BallEventRecord[]>([]);
  const [subTab, setSubTab] = useState<"live" | "scorecard" | "log">("live");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Active crease inputs (editable anytime like Stumps)
  const [striker, setStriker] = useState("R. Sharma");
  const [nonStriker, setNonStriker] = useState("V. Iyer");
  const [bowler, setBowler] = useState("M. Siraj");
  const [roster, setRoster] = useState<{ id: string; full_name: string; role: string }[]>([]);
  const [matchTeams, setMatchTeams] = useState<{
    team_a_id: string;
    team_a_name: string;
    team_b_id: string;
    team_b_name: string;
    batting_first_team_id: string;
    team_a_players: { id: string; full_name: string; nickname?: string | null; role: string }[];
    team_b_players: { id: string; full_name: string; nickname?: string | null; role: string }[];
    all_players: { id: string; full_name: string; nickname?: string | null; role: string }[];
  } | null>(null);
  const [inningsNum, setInningsNum] = useState(1);
  const [allowOverride, setAllowOverride] = useState(false);

  // Modals
  const [newMatchOpen, setNewMatchOpen] = useState(false);
  const [extraModal, setExtraModal] = useState<null | "WIDE" | "NO_BALL" | "BYE" | "LEG_BYE">(null);
  const [extraRunsInput, setExtraRunsInput] = useState(0);
  const [extraBatRuns, setExtraBatRuns] = useState(0);
  const [overthrowInput, setOverthrowInput] = useState(0);
  const [wicketModalOpen, setWicketModalOpen] = useState(false);
  const [dismissalType, setDismissalType] = useState("CAUGHT");
  const [dismissedEnd, setDismissedEnd] = useState<"striker" | "non_striker">("striker");
  const [wicketRuns, setWicketRuns] = useState(0);
  const [fielderName, setFielderName] = useState("");
  const [nextBatterName, setNextBatterName] = useState("");
  const [moreModalOpen, setMoreModalOpen] = useState(false);
  const [nextBatterModalOpen, setNextBatterModalOpen] = useState(false);
  const [nextBowlerModalOpen, setNextBowlerModalOpen] = useState(false);
  const [customNextBatter, setCustomNextBatter] = useState("");
  const [customNextBowler, setCustomNextBowler] = useState("");
  const [dlsTarget, setDlsTarget] = useState("");
  const [dlsOvers, setDlsOvers] = useState("");
  const [editingBall, setEditingBall] = useState<BallEventRecord | null>(null);
  const [editRuns, setEditRuns] = useState(0);
  const [editExtra, setEditExtra] = useState("NONE");
  const [editExtraRuns, setEditExtraRuns] = useState(0);

  // New match form state
  const [nmTeamA, setNmTeamA] = useState("Royal Strikers");
  const [nmTeamB, setNmTeamB] = useState("Thunder XI");
  const [nmVenue, setNmVenue] = useState("DPS Turf Arena A");
  const [nmFormat, setNmFormat] = useState("T20");
  const [nmOvers, setNmOvers] = useState(20);
  const [nmBallsPerOver, setNmBallsPerOver] = useState(6);
  const [nmPlayers, setNmPlayers] = useState(11);
  const [nmConsecutive, setNmConsecutive] = useState(false);
  const [nmFreeHit, setNmFreeHit] = useState(true);
  const [nmTossWinner, setNmTossWinner] = useState<"team_a" | "team_b">("team_a");
  const [nmTossDecision, setNmTossDecision] = useState<"bat" | "bowl">("bat");

  const syncCreaseFromSnapshot = useCallback((snap: MatchSnapshot) => {
    const activeInn =
      snap.innings.find((i) => i.innings_number === snap.current_innings) || snap.innings[0];
    if (!activeInn) return;
    setInningsNum(snap.current_innings);
    if (activeInn.striker_id) setStriker(activeInn.striker_id);
    if (activeInn.non_striker_id) setNonStriker(activeInn.non_striker_id);
    if (activeInn.current_bowler_id && !activeInn.needs_next_bowler) {
      setBowler(activeInn.current_bowler_id);
    }
  }, []);

  const loadMatches = useCallback(async () => {
    try {
      const list = await apiRequest<MatchSummary[]>(`/scoring/public/${tenantSlug}/matches`);
      setMatches(list);
      if (list.length > 0 && !selectedMatchId) {
        setSelectedMatchId(list[0].id);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not load matches");
    }
  }, [tenantSlug, selectedMatchId]);

  const loadMatchDetail = useCallback(
    async (matchId: string) => {
      if (!matchId) return;
      try {
        const [snap, events] = await Promise.all([
          apiRequest<MatchSnapshot>(`/scoring/public/${tenantSlug}/matches/${matchId}/snapshot`),
          apiRequest<BallEventRecord[]>(`/scoring/public/${tenantSlug}/matches/${matchId}/events`),
        ]);
        setSnapshot(snap);
        setEventLog(events);
        syncCreaseFromSnapshot(snap);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Could not load match snapshot");
      }
    },
    [tenantSlug, syncCreaseFromSnapshot]
  );

  useEffect(() => {
    void loadMatches();
  }, [loadMatches]);

  useEffect(() => {
    if (!selectedMatchId) return;
    apiRequest<{
      team_a_id: string;
      team_a_name: string;
      team_b_id: string;
      team_b_name: string;
      batting_first_team_id: string;
      team_a_players: { id: string; full_name: string; nickname?: string | null; role: string }[];
      team_b_players: { id: string; full_name: string; nickname?: string | null; role: string }[];
      all_players: { id: string; full_name: string; nickname?: string | null; role: string }[];
    }>(`/scoring/public/${tenantSlug}/matches/${selectedMatchId}/players`)
      .then((data) => {
        setMatchTeams(data);
        setRoster(data.all_players);
      })
      .catch(() => {});
  }, [selectedMatchId, tenantSlug]);

  useEffect(() => {
    if (!session) return;
    apiRequest<{ id: string; full_name: string; role: string }[]>("/players", {}, session.access_token)
      .then((list) => setRoster(list))
      .catch(() => {
        // non-fatal: scorer can still type guest names
      });
  }, [session]);

  useEffect(() => {
    if (!selectedMatchId) return;
    void loadMatchDetail(selectedMatchId);
    const unsub = subscribeMatchStream(selectedMatchId, (incoming) => {
      const snap = incoming as MatchSnapshot;
      setSnapshot(snap);
      syncCreaseFromSnapshot(snap);
    });
    return unsub;
  }, [selectedMatchId, loadMatchDetail, syncCreaseFromSnapshot]);

  const sendEvent = async (payload: Record<string, unknown>, successText?: string) => {
    if (!canScore || !session) {
      onRequireAuth();
      return;
    }
    if (!selectedMatchId) return;
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const validated = parseOrThrow(ballEventSchema, {
        client_event_id: uid(),
        innings_number: inningsNum,
        striker_id: striker.trim() || "Batter 1",
        non_striker_id: nonStriker.trim() || "Batter 2",
        bowler_id: bowler.trim() || "Bowler 1",
        allow_consecutive_override: allowOverride,
        ...payload,
      });
      const res = await apiRequest<{ snapshot: MatchSnapshot }>(
        `/scoring/matches/${selectedMatchId}/events`,
        {
          method: "POST",
          body: JSON.stringify(validated),
        },
        session.access_token
      );
      setSnapshot(res.snapshot);
      syncCreaseFromSnapshot(res.snapshot);
      setAllowOverride(false);
      // Stumps-style upfront prompts: new batter after wicket, next bowler after over
      const updatedInn =
        res.snapshot.innings.find((i) => i.innings_number === res.snapshot.current_innings) ||
        res.snapshot.innings[0];
      if (updatedInn && !updatedInn.is_complete) {
        if (updatedInn.needs_next_batter) {
          setCustomNextBatter("");
          setNextBatterModalOpen(true);
        } else if (updatedInn.needs_next_bowler) {
          setCustomNextBowler("");
          setNextBowlerModalOpen(true);
        }
      }
      const events = await apiRequest<BallEventRecord[]>(
        `/scoring/public/${tenantSlug}/matches/${selectedMatchId}/events`
      );
      setEventLog(events);
      if (successText) setStatusMsg(successText);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Scoring event failed");
    }
  };

  const handleUndo = async () => {
    if (!canScore || !session) {
      onRequireAuth();
      return;
    }
    if (!selectedMatchId) return;
    setErrorMsg(null);
    try {
      const res = await apiRequest<{ snapshot: MatchSnapshot }>(
        `/scoring/matches/${selectedMatchId}/undo`,
        { method: "POST" },
        session.access_token
      );
      setSnapshot(res.snapshot);
      syncCreaseFromSnapshot(res.snapshot);
      const events = await apiRequest<BallEventRecord[]>(
        `/scoring/public/${tenantSlug}/matches/${selectedMatchId}/events`
      );
      setEventLog(events);
      setStatusMsg("Undid last delivery & recomputed match snapshot.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Undo failed");
    }
  };

  const handleCreateMatch = async (e: FormEvent) => {
    e.preventDefault();
    if (!session) {
      onRequireAuth();
      return;
    }
    setErrorMsg(null);
    try {
      const validated = parseOrThrow(createMatchSchema, {
        team_a_name: nmTeamA,
        team_b_name: nmTeamB,
        venue_name: nmVenue,
        match_format: nmFormat,
        overs_per_innings: nmOvers,
        balls_per_over: nmBallsPerOver,
        players_per_side: nmPlayers,
        allow_consecutive_overs: nmConsecutive,
        free_hit_on_no_ball: nmFreeHit,
        toss_winner: nmTossWinner,
        toss_decision: nmTossDecision,
      });
      const res = await apiRequest<{ id: string; snapshot: MatchSnapshot }>(
        "/scoring/matches",
        {
          method: "POST",
          body: JSON.stringify(validated),
        },
        session.access_token
      );
      setNewMatchOpen(false);
      await loadMatches();
      setSelectedMatchId(res.id);
      setSnapshot(res.snapshot);
      setEventLog([]);
      setInningsNum(1);
      setStatusMsg(`Created ${nmFormat} match: ${nmTeamA} vs ${nmTeamB}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not create match");
    }
  };

  const currentInn =
    snapshot?.innings.find((i) => i.innings_number === snapshot.current_innings) ||
    snapshot?.innings[0] ||
    null;

  // Determine active batting & bowling team squads for the current innings
  const isOddInnings = inningsNum % 2 === 1;
  const teamABatsFirst = matchTeams
    ? matchTeams.batting_first_team_id === matchTeams.team_a_id
    : true;
  const teamAIsBatting = isOddInnings ? teamABatsFirst : !teamABatsFirst;
  const battingTeamPlayers = matchTeams
    ? teamAIsBatting
      ? matchTeams.team_a_players
      : matchTeams.team_b_players
    : [];
  const bowlingTeamPlayers = matchTeams
    ? teamAIsBatting
      ? matchTeams.team_b_players
      : matchTeams.team_a_players
    : [];
  const bowlingTeamName = matchTeams
    ? teamAIsBatting
      ? matchTeams.team_b_name
      : matchTeams.team_a_name
    : "Bowling Team";
  const battingTeamName = matchTeams
    ? teamAIsBatting
      ? matchTeams.team_a_name
      : matchTeams.team_b_name
    : "Batting Team";

  // Keyboard shortcuts for rapid pavilion scoring (disabled while typing or in modals)
  useEffect(() => {
    if (!canScore || subTab !== "live" || !selectedMatchId) return;
    if (
      extraModal ||
      wicketModalOpen ||
      moreModalOpen ||
      editingBall ||
      newMatchOpen ||
      nextBatterModalOpen ||
      nextBowlerModalOpen
    )
      return;

    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const key = e.key.toLowerCase();
      if (["0", "1", "2", "3", "4", "6"].includes(key)) {
        e.preventDefault();
        void sendEvent({ event_type: "DELIVERY", runs_off_bat: Number(key) });
      } else if (key === "w") {
        e.preventDefault();
        setDismissedEnd("striker");
        setWicketRuns(0);
        setFielderName("");
        setNextBatterName("");
        setWicketModalOpen(true);
      } else if (key === "u" || key === "z") {
        e.preventDefault();
        void handleUndo();
      } else if (key === "s") {
        e.preventDefault();
        void sendEvent({ event_type: "SWAP_STRIKE" }, "Strike swapped.");
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  return (
    <section>
      {/* Match Selector Bar */}
      <div className="card row-between" style={{ padding: 14 }}>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <span className="kpi-label">Match</span>
          <select
            value={selectedMatchId}
            onChange={(e) => setSelectedMatchId(e.target.value)}
            style={{ minWidth: 260 }}
          >
            {matches.length === 0 && <option value="">No matches yet</option>}
            {matches.map((m) => (
              <option key={m.id} value={m.id}>
                {m.team_a_name} vs {m.team_b_name} • {m.match_format} ({m.status})
              </option>
            ))}
          </select>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            className={`tab-btn ${subTab === "live" ? "active" : ""}`}
            onClick={() => setSubTab("live")}
          >
            Scorer & Live
          </button>
          <button
            type="button"
            className={`tab-btn ${subTab === "scorecard" ? "active" : ""}`}
            onClick={() => setSubTab("scorecard")}
          >
            Full Scorecard
          </button>
          <button
            type="button"
            className={`tab-btn ${subTab === "log" ? "active" : ""}`}
            onClick={() => setSubTab("log")}
          >
            Ball-by-Ball ({eventLog.length})
          </button>
          <button
            type="button"
            className="tab-btn"
            onClick={() => navigate("/matches")}
          >
            All Matches
          </button>
          <button
            type="button"
            className="pad-btn primary"
            onClick={() => (session ? navigate("/matches/new") : onRequireAuth())}
          >
            + New Match
          </button>
        </div>
      </div>

      {errorMsg && <div className="alert error">{errorMsg}</div>}
      {statusMsg && <div className="alert success">{statusMsg}</div>}

      {/* Top Live Hero Banner */}
      {snapshot && currentInn && (
        <div className="card score-hero">
          <div>
            <span className="live-pill">
              ● {snapshot.status} • {snapshot.rules.match_format} • INNINGS {currentInn.innings_number}
              {currentInn.is_free_hit ? " • FREE HIT" : ""}
            </span>
            <div className="score-main">
              {currentInn.runs}/{currentInn.wickets}
            </div>
            <div className="score-meta">
              <span>
                Overs: <strong>{currentInn.overs_display}/{currentInn.overs_limit}</strong>
              </span>
              <span>
                CRR: <strong>{currentInn.crr.toFixed(2)}</strong>
              </span>
              {currentInn.target !== null && (
                <>
                  <span>
                    Target: <strong>{currentInn.target}</strong>
                  </span>
                  <span>
                    RRR: <strong>{currentInn.rrr?.toFixed(2) ?? "—"}</strong>
                  </span>
                  <span>
                    Need <strong>{currentInn.required_runs}</strong> off{" "}
                    <strong>{currentInn.balls_remaining}</strong>
                  </span>
                </>
              )}
              <span>
                Extras: <strong>{currentInn.extras.total}</strong>
              </span>
            </div>
            {snapshot.result_text && (
              <div className="alert success" style={{ marginTop: 10, marginBottom: 0 }}>
                <strong>Result:</strong> {snapshot.result_text}
              </div>
            )}
          </div>
          <div>
            <div className="kpi-label">
              {snapshot.team_a_name} vs {snapshot.team_b_name}
            </div>
            {snapshot.toss_winner_name && (
              <div style={{ color: "var(--muted)", fontSize: "0.82rem", marginTop: 4 }}>
                Toss: {snapshot.toss_winner_name} elected to {snapshot.toss_decision}
              </div>
            )}
            <div style={{ marginTop: 6, color: "var(--muted)", fontSize: "0.9rem" }}>
              Partnership:{" "}
              <strong>
                {currentInn.partnership.runs} ({currentInn.partnership.balls})
              </strong>
            </div>
            <div className="over-strip">
              {currentInn.current_over_balls.length === 0 ? (
                <span style={{ color: "var(--muted)", fontSize: "0.85rem" }}>
                  No balls in current over yet
                </span>
              ) : (
                currentInn.current_over_balls.map((b, i) => (
                  <span key={`${b.event_id}-${i}`} className={`ball-badge ${b.kind}`}>
                    {b.label}
                  </span>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 1: SCORER & LIVE */}
      {subTab === "live" && snapshot && currentInn && (
        <>
          {currentInn.needs_next_bowler && (
            <div className="alert warn row-between">
              <span>
                <strong>Over complete!</strong> Select a new bowler (previous:{" "}
                <code>{currentInn.last_over_bowler_id}</code>).
              </span>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={allowOverride}
                  onChange={(e) => setAllowOverride(e.target.checked)}
                />
                Allow consecutive over override
              </label>
            </div>
          )}

          {/* Crease Card */}
          <div className="card">
            <div className="row-between" style={{ marginBottom: 10 }}>
              <span className="kpi-label">Active Crease & Bowler</span>
              <span style={{ fontSize: "0.8rem", color: "var(--muted)" }}>
                {canScore ? "Scorer mode enabled (DB + SSE)" : "Sign in as Scorer/Admin to score"}
              </span>
            </div>
            <div className="grid-4">
              <datalist id="players-roster">
                {matchTeams?.team_a_players.map((p) => (
                  <option key={p.id} value={p.full_name} />
                ))}
                {matchTeams?.team_b_players.map((p) => (
                  <option key={p.id} value={p.full_name} />
                ))}
                {roster.map((p) => (
                  <option key={`all-${p.id}`} value={p.full_name} />
                ))}
              </datalist>
              <label className="field">
                <span>Striker (*)</span>
                {matchTeams && (matchTeams.team_a_players.length > 0 || matchTeams.team_b_players.length > 0) ? (
                  <select value={striker} onChange={(e) => setStriker(e.target.value)}>
                    <option value="">Select Striker</option>
                    {matchTeams.team_a_players.length > 0 && (
                      <optgroup label={matchTeams.team_a_name}>
                        {matchTeams.team_a_players.map((p) => (
                          <option key={p.id} value={p.full_name}>
                            {p.full_name}{p.nickname ? ` (${p.nickname})` : ""}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {matchTeams.team_b_players.length > 0 && (
                      <optgroup label={matchTeams.team_b_name}>
                        {matchTeams.team_b_players.map((p) => (
                          <option key={p.id} value={p.full_name}>
                            {p.full_name}{p.nickname ? ` (${p.nickname})` : ""}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                ) : (
                  <input
                    list="players-roster"
                    value={striker}
                    onChange={(e) => setStriker(e.target.value)}
                  />
                )}
              </label>
              <label className="field">
                <span>Non-Striker</span>
                {matchTeams && (matchTeams.team_a_players.length > 0 || matchTeams.team_b_players.length > 0) ? (
                  <select value={nonStriker} onChange={(e) => setNonStriker(e.target.value)}>
                    <option value="">Select Non-Striker</option>
                    {matchTeams.team_a_players.length > 0 && (
                      <optgroup label={matchTeams.team_a_name}>
                        {matchTeams.team_a_players.map((p) => (
                          <option key={p.id} value={p.full_name}>
                            {p.full_name}{p.nickname ? ` (${p.nickname})` : ""}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {matchTeams.team_b_players.length > 0 && (
                      <optgroup label={matchTeams.team_b_name}>
                        {matchTeams.team_b_players.map((p) => (
                          <option key={p.id} value={p.full_name}>
                            {p.full_name}{p.nickname ? ` (${p.nickname})` : ""}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                ) : (
                  <input
                    list="players-roster"
                    value={nonStriker}
                    onChange={(e) => setNonStriker(e.target.value)}
                  />
                )}
              </label>
              <label className="field">
                <span>Active Bowler</span>
                {matchTeams && (matchTeams.team_a_players.length > 0 || matchTeams.team_b_players.length > 0) ? (
                  <select value={bowler} onChange={(e) => setBowler(e.target.value)}>
                    <option value="">Select Bowler</option>
                    {matchTeams.team_b_players.length > 0 && (
                      <optgroup label={matchTeams.team_b_name}>
                        {matchTeams.team_b_players.map((p) => (
                          <option key={p.id} value={p.full_name}>
                            {p.full_name}{p.nickname ? ` (${p.nickname})` : ""}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {matchTeams.team_a_players.length > 0 && (
                      <optgroup label={matchTeams.team_a_name}>
                        {matchTeams.team_a_players.map((p) => (
                          <option key={p.id} value={p.full_name}>
                            {p.full_name}{p.nickname ? ` (${p.nickname})` : ""}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                ) : (
                  <input
                    list="players-roster"
                    value={bowler}
                    onChange={(e) => setBowler(e.target.value)}
                  />
                )}
              </label>
              <label className="field">
                <span>Innings</span>
                <select value={inningsNum} onChange={(e) => setInningsNum(Number(e.target.value))}>
                  <option value={1}>1st Innings</option>
                  <option value={2}>2nd Innings (Chase)</option>
                  <option value={3}>Super Over 1</option>
                  <option value={4}>Super Over 2</option>
                </select>
              </label>
            </div>
          </div>

          {/* Stumps One-Tap Scorer Pad — Organized 3-Row Tactile Keypad */}
          <div className="card scorer-pad-card">
            <div className="row-between" style={{ marginBottom: 12 }}>
              <div className="crease-summary">
                <div className="crease-chip striker">
                  <span className="crease-role">STRIKER *</span>
                  <strong>{striker || "Select"}</strong>
                  <span className="crease-stat">
                    {(() => {
                      const b = currentInn.batters.find((x) => x.player_id === striker);
                      return b ? `${b.runs} (${b.balls})` : "0 (0)";
                    })()}
                  </span>
                </div>
                <button
                  type="button"
                  className="swap-chip-btn"
                  title="Swap Strike (S)"
                  onClick={() => void sendEvent({ event_type: "SWAP_STRIKE" }, "Strike swapped.")}
                >
                  ⇄
                </button>
                <div className="crease-chip">
                  <span className="crease-role">NON-STRIKER</span>
                  <strong>{nonStriker || "Select"}</strong>
                  <span className="crease-stat">
                    {(() => {
                      const b = currentInn.batters.find((x) => x.player_id === nonStriker);
                      return b ? `${b.runs} (${b.balls})` : "0 (0)";
                    })()}
                  </span>
                </div>
                <div className="crease-chip bowler">
                  <span className="crease-role">BOWLER</span>
                  <strong>{bowler || "Select"}</strong>
                  <span className="crease-stat">
                    {(() => {
                      const bw = currentInn.bowlers.find((x) => x.player_id === bowler);
                      return bw ? `${bw.wickets}-${bw.runs} (${bw.overs_display})` : "0-0 (0.0)";
                    })()}
                  </span>
                </div>
              </div>
              <span className="shortcut-hint">
                {canScore ? "⌨ 0-4, 6 • W Wicket • U Undo • S Swap" : "Sign in to score"}
              </span>
            </div>

            {currentInn.is_free_hit && (
              <div className="alert warn" style={{ marginBottom: 12 }}>
                <strong>🔥 FREE HIT</strong> — Next delivery cannot be out Bowled, Caught, LBW, or Stumped.
              </div>
            )}

            {/* Row 1: Runs */}
            <div className="keypad-runs">
              {[0, 1, 2, 3].map((r) => (
                <button
                  key={r}
                  type="button"
                  className="key-btn run"
                  onClick={() => void sendEvent({ event_type: "DELIVERY", runs_off_bat: r })}
                >
                  {r}
                </button>
              ))}
              <button
                type="button"
                className="key-btn four"
                onClick={() => void sendEvent({ event_type: "DELIVERY", runs_off_bat: 4 })}
              >
                4
              </button>
              <button
                type="button"
                className="key-btn six"
                onClick={() => void sendEvent({ event_type: "DELIVERY", runs_off_bat: 6 })}
              >
                6
              </button>
            </div>

            {/* Row 2: Extras */}
            <div className="keypad-extras">
              <button
                type="button"
                className="key-btn extra"
                onClick={() => {
                  setExtraModal("WIDE");
                  setExtraRunsInput(0);
                  setExtraBatRuns(0);
                  setOverthrowInput(0);
                }}
              >
                WD
              </button>
              <button
                type="button"
                className="key-btn extra"
                onClick={() => {
                  setExtraModal("NO_BALL");
                  setExtraRunsInput(0);
                  setExtraBatRuns(0);
                  setOverthrowInput(0);
                }}
              >
                NB
              </button>
              <button
                type="button"
                className="key-btn extra"
                onClick={() => {
                  setExtraModal("BYE");
                  setExtraRunsInput(1);
                  setExtraBatRuns(0);
                  setOverthrowInput(0);
                }}
              >
                BYE
              </button>
              <button
                type="button"
                className="key-btn extra"
                onClick={() => {
                  setExtraModal("LEG_BYE");
                  setExtraRunsInput(1);
                  setExtraBatRuns(0);
                  setOverthrowInput(0);
                }}
              >
                LB
              </button>
            </div>

            {/* Row 3: Actions */}
            <div className="keypad-actions">
              <button
                type="button"
                className="key-btn wicket"
                onClick={() => {
                  if (!canScore) return onRequireAuth();
                  setDismissedEnd("striker");
                  setWicketRuns(0);
                  setFielderName("");
                  setNextBatterName("");
                  setWicketModalOpen(true);
                }}
              >
                WICKET
              </button>
              <button type="button" className="key-btn action" onClick={() => void handleUndo()}>
                ↩ UNDO
              </button>
              <button
                type="button"
                className="key-btn action"
                onClick={() => void sendEvent({ event_type: "SWAP_STRIKE" }, "Strike swapped.")}
              >
                ⇄ SWAP
              </button>
              <button
                type="button"
                className="key-btn action"
                onClick={() => {
                  if (!canScore) return onRequireAuth();
                  setMoreModalOpen(true);
                }}
              >
                ⋯ MORE
              </button>
            </div>
          </div>

          {/* Live Batting & Bowling Mini Cards */}
          <div className="grid-2">
            <div className="card table-wrap">
              <h3>Batters</h3>
              <table>
                <thead>
                  <tr>
                    <th>Batter</th>
                    <th>R</th>
                    <th>B</th>
                    <th>4s</th>
                    <th>6s</th>
                    <th>SR</th>
                  </tr>
                </thead>
                <tbody>
                  {currentInn.batters.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ color: "var(--muted)" }}>
                        Tap any run button to start scoring.
                      </td>
                    </tr>
                  ) : (
                    currentInn.batters.map((b) => {
                      const isAtCrease =
                        !b.is_out && (b.player_id === striker || b.player_id === nonStriker);
                      return (
                        <tr key={b.player_id}>
                          <td>
                            {isAtCrease ? (
                              <strong>{b.player_id}</strong>
                            ) : (
                              <span>{b.player_id}</span>
                            )}
                            {b.is_on_strike && !b.is_out && (
                              <span className="badge-striker">*</span>
                            )}
                            <div style={{ fontSize: "0.75rem", color: "var(--muted)" }}>
                              {b.dismissal_text}
                            </div>
                          </td>
                          <td><strong>{b.runs}</strong></td>
                          <td>{b.balls}</td>
                          <td>{b.fours}</td>
                          <td>{b.sixes}</td>
                          <td>{b.strike_rate.toFixed(1)}</td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <div className="card table-wrap">
              <h3>Bowlers</h3>
              <table>
                <thead>
                  <tr>
                    <th>Bowler</th>
                    <th>O</th>
                    <th>M</th>
                    <th>R</th>
                    <th>W</th>
                    <th>ECO</th>
                  </tr>
                </thead>
                <tbody>
                  {currentInn.bowlers.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ color: "var(--muted)" }}>
                        No bowling figures yet.
                      </td>
                    </tr>
                  ) : (
                    currentInn.bowlers.map((bw) => (
                      <tr key={bw.player_id}>
                        <td>{bw.player_id}</td>
                        <td>{bw.overs_display}</td>
                        <td>{bw.maidens}</td>
                        <td>{bw.runs}</td>
                        <td><strong>{bw.wickets}</strong></td>
                        <td>{bw.economy.toFixed(2)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* SUBTAB 2: FULL SCORECARD */}
      {subTab === "scorecard" && snapshot && (
        <div>
          {snapshot.innings.map((inn) => (
            <div key={inn.innings_number} className="card table-wrap">
              <div className="row-between">
                <h3>
                  Innings {inn.innings_number} — {inn.runs}/{inn.wickets} ({inn.overs_display}/
                  {inn.overs_limit})
                </h3>
                <span className="role-pill">
                  Extras {inn.extras.total} (wd {inn.extras.wides}, nb {inn.extras.no_balls}, b{" "}
                  {inn.extras.byes}, lb {inn.extras.leg_byes}, p {inn.extras.penalties})
                </span>
              </div>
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
                  {inn.batters.map((b) => (
                    <tr key={b.player_id}>
                      <td>
                        {!b.is_out ? <strong>{b.player_id}</strong> : b.player_id}
                        {b.is_on_strike && !b.is_out && (
                          <span className="badge-striker">*</span>
                        )}
                      </td>
                      <td style={{ color: "var(--muted)" }}>{b.dismissal_text}</td>
                      <td><strong>{b.runs}</strong></td>
                      <td>{b.balls}</td>
                      <td>{b.fours}</td>
                      <td>{b.sixes}</td>
                      <td>{b.strike_rate.toFixed(1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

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
                  {inn.bowlers.map((bw) => (
                    <tr key={bw.player_id}>
                      <td>{bw.player_id}</td>
                      <td>{bw.overs_display}</td>
                      <td>{bw.maidens}</td>
                      <td>{bw.runs}</td>
                      <td><strong>{bw.wickets}</strong></td>
                      <td>{bw.wides}</td>
                      <td>{bw.no_balls}</td>
                      <td>{bw.economy.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {inn.fall_of_wickets.length > 0 && (
                <div style={{ marginTop: 12, color: "var(--muted)", fontSize: "0.86rem" }}>
                  <strong>Fall of Wickets:</strong> {inn.fall_of_wickets.join(" • ")}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* SUBTAB 3: BALL-BY-BALL LOG WITH EDIT */}
      {subTab === "log" && (
        <div className="card table-wrap">
          <h3>Ball-by-Ball Event Log (Immutable + Superseding Edit)</h3>
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Inn</th>
                <th>Type</th>
                <th>Striker / Bowler</th>
                <th>Bat</th>
                <th>Extra</th>
                <th>Wkt</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {eventLog.map((ev) => (
                <tr key={ev.id} style={{ opacity: ev.is_voided ? 0.45 : 1 }}>
                  <td>{ev.sequence_no}</td>
                  <td>{ev.innings_number}</td>
                  <td>
                    {ev.event_type}
                    {ev.is_voided && " (VOIDED)"}
                  </td>
                  <td>
                    {ev.striker_id} vs {ev.bowler_id}
                  </td>
                  <td>{ev.runs_off_bat}</td>
                  <td>
                    {ev.extra_type !== "NONE" ? `${ev.extra_type} +${ev.extra_runs}` : "—"}
                  </td>
                  <td>{ev.is_wicket ? ev.dismissal_type : "—"}</td>
                  <td>
                    {!ev.is_voided && ev.event_type === "DELIVERY" && canScore && (
                      <button
                        type="button"
                        className="ball-edit-btn"
                        onClick={() => {
                          setEditingBall(ev);
                          setEditRuns(ev.runs_off_bat);
                          setEditExtra(ev.extra_type);
                          setEditExtraRuns(ev.extra_runs);
                        }}
                      >
                        Edit
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* EXTRA MODAL */}
      {extraModal && (
        <div className="modal-backdrop" onClick={() => setExtraModal(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3>Record {extraModal.replace("_", " ")}</h3>
            <div className="form-grid">
              {extraModal === "NO_BALL" && (
                <label className="field">
                  <span>Runs off Bat</span>
                  <input
                    type="number"
                    min={0}
                    max={6}
                    value={extraBatRuns}
                    onChange={(e) => setExtraBatRuns(Number(e.target.value))}
                  />
                </label>
              )}
              <label className="field">
                <span>
                  {extraModal === "WIDE"
                    ? "Additional Wide Runs (on top of +1)"
                    : extraModal === "NO_BALL"
                    ? "Bye / Leg-Bye Runs on No Ball"
                    : "Runs Completed"}
                </span>
                <input
                  type="number"
                  min={0}
                  max={7}
                  value={extraRunsInput}
                  onChange={(e) => setExtraRunsInput(Number(e.target.value))}
                />
              </label>
              <label className="field">
                <span>Overthrow Runs</span>
                <input
                  type="number"
                  min={0}
                  max={7}
                  value={overthrowInput}
                  onChange={(e) => setOverthrowInput(Number(e.target.value))}
                />
              </label>
              <div className="row-between">
                <button type="button" className="pad-btn" onClick={() => setExtraModal(null)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="pad-btn primary"
                  onClick={() => {
                    void sendEvent(
                      {
                        event_type: "DELIVERY",
                        extra_type: extraModal,
                        runs_off_bat: extraModal === "NO_BALL" ? extraBatRuns : 0,
                        extra_runs: extraRunsInput,
                        overthrow_runs: overthrowInput,
                      },
                      `${extraModal} recorded.`
                    );
                    setExtraModal(null);
                  }}
                >
                  Save {extraModal}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* WICKET MODAL */}
      {wicketModalOpen && (
        <div className="modal-backdrop" onClick={() => setWicketModalOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3>Record Wicket / Dismissal</h3>
            <div className="form-grid">
              <label className="field">
                <span>Dismissal Type</span>
                <select value={dismissalType} onChange={(e) => setDismissalType(e.target.value)}>
                  {DISMISSAL_OPTIONS.map((d) => (
                    <option key={d.key} value={d.key}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Which Batter is Out?</span>
                <select
                  value={dismissedEnd}
                  onChange={(e) => setDismissedEnd(e.target.value as "striker" | "non_striker")}
                >
                  <option value="striker">Striker ({striker})</option>
                  <option value="non_striker">Non-Striker ({nonStriker})</option>
                </select>
              </label>
              {dismissalType === "RUN_OUT" && (
                <label className="field">
                  <span>Completed Runs before Run Out</span>
                  <input
                    type="number"
                    min={0}
                    max={4}
                    value={wicketRuns}
                    onChange={(e) => setWicketRuns(Number(e.target.value))}
                  />
                </label>
              )}
              <label className="field">
                <span>Fielder / Wicketkeeper ({bowlingTeamName})</span>
                {bowlingTeamPlayers.length > 0 ? (
                  <select value={fielderName} onChange={(e) => setFielderName(e.target.value)}>
                    <option value="">Select Fielder / Wicketkeeper</option>
                    {bowlingTeamPlayers.map((p) => (
                      <option key={p.id} value={p.full_name}>
                        {p.full_name}
                        {p.nickname ? ` (${p.nickname})` : ""}
                        {p.role === "wicket_keeper" ? " • WK" : ""}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    list="players-roster"
                    value={fielderName}
                    onChange={(e) => setFielderName(e.target.value)}
                    placeholder="e.g. J. Buttler"
                  />
                )}
              </label>
              <label className="field">
                <span>Next Batter ({battingTeamName})</span>
                {battingTeamPlayers.length > 0 ? (
                  <select value={nextBatterName} onChange={(e) => setNextBatterName(e.target.value)}>
                    <option value="">Select Next Batter</option>
                    {battingTeamPlayers.map((p) => (
                      <option key={p.id} value={p.full_name}>
                        {p.full_name}
                        {p.nickname ? ` (${p.nickname})` : ""}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    list="players-roster"
                    value={nextBatterName}
                    onChange={(e) => setNextBatterName(e.target.value)}
                    placeholder="e.g. H. Pandya"
                  />
                )}
              </label>
              <div className="row-between">
                <button type="button" className="pad-btn" onClick={() => setWicketModalOpen(false)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="pad-btn danger"
                  onClick={() => {
                    void sendEvent(
                      {
                        event_type: dismissalType === "RETIRED_HURT" ? "RETIRE_HURT" : "DELIVERY",
                        runs_off_bat: dismissalType === "RUN_OUT" ? wicketRuns : 0,
                        is_wicket: dismissalType !== "RETIRED_HURT",
                        dismissal_type: dismissalType,
                        dismissed_batter_id: dismissedEnd === "striker" ? striker : nonStriker,
                        fielder_id: fielderName || null,
                        next_batter_id: nextBatterName || null,
                      },
                      `Recorded ${dismissalType}.`
                    );
                    setWicketModalOpen(false);
                  }}
                >
                  Confirm Wicket
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MORE ACTIONS MODAL */}
      {moreModalOpen && (
        <div className="modal-backdrop" onClick={() => setMoreModalOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3>More Match Actions</h3>
            <div className="form-grid">
              <button
                type="button"
                className="pad-btn"
                onClick={() => {
                  void sendEvent({ event_type: "SWAP_STRIKE" }, "Strike swapped.");
                  setMoreModalOpen(false);
                }}
              >
                ⇄ Swap Strike
              </button>
              <button
                type="button"
                className="pad-btn extra"
                onClick={() => {
                  void sendEvent(
                    { event_type: "DELIVERY", extra_type: "PENALTY", extra_runs: 5 },
                    "Added +5 Penalty Runs."
                  );
                  setMoreModalOpen(false);
                }}
              >
                +5 Penalty Runs
              </button>
              <button
                type="button"
                className="pad-btn"
                onClick={() => {
                  void sendEvent({ event_type: "END_INNINGS" }, "Innings declared / ended.");
                  setInningsNum((n) => (n === 1 ? 2 : n));
                  setMoreModalOpen(false);
                }}
              >
                End / Declare Innings
              </button>
              <button
                type="button"
                className="pad-btn six"
                onClick={() => {
                  void sendEvent({ event_type: "START_SUPER_OVER" }, "Super Over started!");
                  setInningsNum(3);
                  setMoreModalOpen(false);
                }}
              >
                Start Super Over
              </button>
              <div style={{ borderTop: "1px solid var(--border)", paddingTop: 12 }}>
                <div className="kpi-label" style={{ marginBottom: 8 }}>
                  DLS / Custom Revised Target
                </div>
                <div className="grid-2">
                  <input
                    placeholder="Revised target (e.g. 142)"
                    type="number"
                    value={dlsTarget}
                    onChange={(e) => setDlsTarget(e.target.value)}
                  />
                  <input
                    placeholder="Revised overs (e.g. 16)"
                    type="number"
                    step="0.1"
                    value={dlsOvers}
                    onChange={(e) => setDlsOvers(e.target.value)}
                  />
                </div>
                <button
                  type="button"
                  className="pad-btn primary"
                  style={{ marginTop: 8, width: "100%" }}
                  onClick={() => {
                    void sendEvent(
                      {
                        event_type: "REVISE_TARGET",
                        revised_target: dlsTarget ? Number(dlsTarget) : null,
                        revised_overs: dlsOvers ? Number(dlsOvers) : null,
                      },
                      "Applied DLS / revised target."
                    );
                    setMoreModalOpen(false);
                  }}
                >
                  Apply Revised Target
                </button>
              </div>
              <button type="button" className="pad-btn" onClick={() => setMoreModalOpen(false)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* EDIT PREVIOUS BALL MODAL */}
      {editingBall && (
        <div className="modal-backdrop" onClick={() => setEditingBall(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3>Edit Ball #{editingBall.sequence_no} (Superseding Event)</h3>
            <div className="form-grid">
              <label className="field">
                <span>Runs off Bat</span>
                <input
                  type="number"
                  min={0}
                  max={7}
                  value={editRuns}
                  onChange={(e) => setEditRuns(Number(e.target.value))}
                />
              </label>
              <label className="field">
                <span>Extra Type</span>
                <select value={editExtra} onChange={(e) => setEditExtra(e.target.value)}>
                  {["NONE", "WIDE", "NO_BALL", "BYE", "LEG_BYE", "PENALTY"].map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Extra Runs</span>
                <input
                  type="number"
                  min={0}
                  max={10}
                  value={editExtraRuns}
                  onChange={(e) => setEditExtraRuns(Number(e.target.value))}
                />
              </label>
              <div className="row-between">
                <button type="button" className="pad-btn" onClick={() => setEditingBall(null)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="pad-btn primary"
                  onClick={() => {
                    void sendEvent(
                      {
                        event_type: "EDIT",
                        replaces_event_id: editingBall.id,
                        innings_number: editingBall.innings_number,
                        striker_id: editingBall.striker_id,
                        non_striker_id: editingBall.non_striker_id,
                        bowler_id: editingBall.bowler_id,
                        runs_off_bat: editRuns,
                        extra_type: editExtra,
                        extra_runs: editExtraRuns,
                      },
                      `Ball #${editingBall.sequence_no} updated cleanly via event sourcing.`
                    );
                    setEditingBall(null);
                  }}
                >
                  Save Edit
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* NEW MATCH MODAL */}
      {newMatchOpen && (
        <div className="modal-backdrop" onClick={() => setNewMatchOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3>Create New Match</h3>
            <form noValidate onSubmit={handleCreateMatch} className="form-grid">
              <div className="grid-2">
                <label className="field">
                  <span>Team A</span>
                  <input value={nmTeamA} onChange={(e) => setNmTeamA(e.target.value)} />
                </label>
                <label className="field">
                  <span>Team B</span>
                  <input value={nmTeamB} onChange={(e) => setNmTeamB(e.target.value)} />
                </label>
              </div>
              <label className="field">
                <span>Venue</span>
                <input value={nmVenue} onChange={(e) => setNmVenue(e.target.value)} />
              </label>
              <div className="grid-2">
                <label className="field">
                  <span>Format Preset</span>
                  <select
                    value={nmFormat}
                    onChange={(e) => {
                      const f = e.target.value;
                      setNmFormat(f);
                      const p = FORMAT_PRESETS[f];
                      if (p) {
                        setNmOvers(p.overs);
                        setNmBallsPerOver(p.balls);
                        setNmPlayers(p.players);
                      }
                    }}
                  >
                    {Object.keys(FORMAT_PRESETS).map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>Overs / Innings</span>
                  <input
                    type="number"
                    min={1}
                    max={90}
                    value={nmOvers}
                    onChange={(e) => setNmOvers(Number(e.target.value))}
                  />
                </label>
              </div>
              <div className="grid-2">
                <label className="field">
                  <span>Balls / Over</span>
                  <input
                    type="number"
                    min={4}
                    max={8}
                    value={nmBallsPerOver}
                    onChange={(e) => setNmBallsPerOver(Number(e.target.value))}
                  />
                </label>
                <label className="field">
                  <span>Players / Side</span>
                  <input
                    type="number"
                    min={2}
                    max={15}
                    value={nmPlayers}
                    onChange={(e) => setNmPlayers(Number(e.target.value))}
                  />
                </label>
              </div>
              <div className="grid-2">
                <label className="field">
                  <span>Toss Winner</span>
                  <select
                    value={nmTossWinner}
                    onChange={(e) => setNmTossWinner(e.target.value as "team_a" | "team_b")}
                  >
                    <option value="team_a">{nmTeamA}</option>
                    <option value="team_b">{nmTeamB}</option>
                  </select>
                </label>
                <label className="field">
                  <span>Toss Decision</span>
                  <select
                    value={nmTossDecision}
                    onChange={(e) => setNmTossDecision(e.target.value as "bat" | "bowl")}
                  >
                    <option value="bat">Bat</option>
                    <option value="bowl">Bowl</option>
                  </select>
                </label>
              </div>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={nmFreeHit}
                  onChange={(e) => setNmFreeHit(e.target.checked)}
                />
                Free Hit after No Ball
              </label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={nmConsecutive}
                  onChange={(e) => setNmConsecutive(e.target.checked)}
                />
                Allow consecutive overs by same bowler
              </label>
              <div className="row-between">
                <button type="button" className="pad-btn" onClick={() => setNewMatchOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="pad-btn primary">
                  Start Match
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* STUMPS UPFRONT PROMPT: SELECT NEW BATTER */}
      {nextBatterModalOpen && currentInn && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="row-between" style={{ marginBottom: 8 }}>
              <h3 style={{ margin: 0 }}>🏏 Wicket! Select New Batter</h3>
              <button
                type="button"
                className="tab-btn"
                onClick={() => setNextBatterModalOpen(false)}
              >
                Later
              </button>
            </div>
            <p style={{ color: "var(--muted)", fontSize: "0.86rem", marginTop: 0 }}>
              Tap the incoming batter from <strong>{battingTeamName}</strong> to continue scoring.
            </p>

            {(() => {
              const outOrActive = new Set<string>(
                currentInn.batters.filter((b) => b.is_out).map((b) => b.player_id)
              );
              if (currentInn.striker_id) outOrActive.add(currentInn.striker_id);
              if (currentInn.non_striker_id) outOrActive.add(currentInn.non_striker_id);
              const available = battingTeamPlayers.filter((p) => !outOrActive.has(p.full_name));

              const pickBatter = (name: string) => {
                if (!name.trim()) return;
                if (!currentInn.striker_id) setStriker(name.trim());
                else setNonStriker(name.trim());
                setNextBatterModalOpen(false);
                setStatusMsg(`${name.trim()} is now at the crease.`);
              };

              return (
                <div className="form-grid">
                  {available.length > 0 && (
                    <div className="player-pick-grid">
                      {available.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          className="player-pick-btn"
                          onClick={() => pickBatter(p.full_name)}
                        >
                          <strong>{p.full_name}</strong>
                          <span className="player-pick-meta">
                            {p.nickname ? `"${p.nickname}" • ` : ""}
                            {p.role.replace("_", " ").toUpperCase()}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                  <div style={{ display: "flex", gap: 8 }}>
                    <input
                      list="players-roster"
                      placeholder="Or type batter name..."
                      value={customNextBatter}
                      onChange={(e) => setCustomNextBatter(e.target.value)}
                      style={{ flex: 1 }}
                    />
                    <button
                      type="button"
                      className="pad-btn primary"
                      disabled={!customNextBatter.trim()}
                      onClick={() => pickBatter(customNextBatter)}
                    >
                      Select
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* STUMPS UPFRONT PROMPT: OVER COMPLETE -> SELECT NEXT BOWLER */}
      {nextBowlerModalOpen && currentInn && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="row-between" style={{ marginBottom: 8 }}>
              <h3 style={{ margin: 0 }}>🎯 Over Complete! Select Next Bowler</h3>
              <button
                type="button"
                className="tab-btn"
                onClick={() => setNextBowlerModalOpen(false)}
              >
                Later
              </button>
            </div>
            <p style={{ color: "var(--muted)", fontSize: "0.86rem", marginTop: 0 }}>
              Choose the next bowler from <strong>{bowlingTeamName}</strong> (previous over:{" "}
              <strong>{currentInn.last_over_bowler_id || "—"}</strong>).
            </p>

            <label className="checkbox-row" style={{ marginBottom: 12 }}>
              <input
                type="checkbox"
                checked={allowOverride}
                onChange={(e) => setAllowOverride(e.target.checked)}
              />
              Allow consecutive over override
            </label>

            {(() => {
              const pickBowler = (name: string) => {
                if (!name.trim()) return;
                setBowler(name.trim());
                setNextBowlerModalOpen(false);
                void sendEvent(
                  {
                    event_type: "CHANGE_BOWLER",
                    bowler_id: name.trim(),
                    allow_consecutive_override: allowOverride,
                  },
                  `${name.trim()} is bowling the next over.`
                );
              };

              return (
                <div className="form-grid">
                  {bowlingTeamPlayers.length > 0 && (
                    <div className="player-pick-grid">
                      {bowlingTeamPlayers.map((p) => {
                        const isLast = p.full_name === currentInn.last_over_bowler_id;
                        const fig = currentInn.bowlers.find((bw) => bw.player_id === p.full_name);
                        const disabled = isLast && !allowOverride;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            disabled={disabled}
                            className={`player-pick-btn ${isLast ? "last-over" : ""}`}
                            onClick={() => pickBowler(p.full_name)}
                          >
                            <strong>
                              {p.full_name}
                              {isLast ? " (Last Over)" : ""}
                            </strong>
                            <span className="player-pick-meta">
                              {fig ? `${fig.wickets}-${fig.runs} (${fig.overs_display})` : "0-0 (0.0)"}
                              {p.nickname ? ` • "${p.nickname}"` : ""}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <div style={{ display: "flex", gap: 8 }}>
                    <input
                      list="players-roster"
                      placeholder="Or type bowler name..."
                      value={customNextBowler}
                      onChange={(e) => setCustomNextBowler(e.target.value)}
                      style={{ flex: 1 }}
                    />
                    <button
                      type="button"
                      className="pad-btn primary"
                      disabled={!customNextBowler.trim()}
                      onClick={() => pickBowler(customNextBowler)}
                    >
                      Select
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}
    </section>
  );
}

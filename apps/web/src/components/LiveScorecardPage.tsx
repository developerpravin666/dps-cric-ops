import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  apiRequest,
  DEFAULT_TENANT_SLUG,
  subscribeMatchStream,
  type AuthSession,
} from "../lib/api";
import { ballEventSchema, createMatchSchema, parseOrThrow } from "../lib/schemas";
import { exportMatchReportPdf } from "../lib/exportMatchPdf";
import { ConfirmDialog } from "./ConfirmDialog";
import { SearchableSelect } from "./SearchableSelect";
import { StumpsSummaryCard } from "./StumpsSummaryCard";
import { WagonWheelModal, type ShotZone } from "./WagonWheelModal";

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
  const [subTab, setSubTab] = useState<"live" | "scorecard" | "summary" | "log">("live");
  const [showCreaseEditor, setShowCreaseEditor] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Active crease inputs (editable anytime like Stumps)
  const [striker, setStriker] = useState("");
  const [nonStriker, setNonStriker] = useState("");
  const [bowler, setBowler] = useState("");
  const [roster, setRoster] = useState<{ id: string; full_name: string; role: string }[]>([]);
  const [matchTeams, setMatchTeams] = useState<{
    team_a_id: string;
    team_a_name: string;
    team_b_id: string;
    team_b_name: string;
    batting_first_team_id: string;
    team_a_players: { id: string; full_name: string; nickname?: string | null; role: string; team_id?: string | null }[];
    team_b_players: { id: string; full_name: string; nickname?: string | null; role: string; team_id?: string | null }[];
    all_players: { id: string; full_name: string; nickname?: string | null; role: string; team_id?: string | null }[];
  } | null>(null);
  const [playerPoolFilter, setPlayerPoolFilter] = useState<"team" | "unassigned" | "all">("team");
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
  const [fielderError, setFielderError] = useState<string | null>(null);
  const [nextBatterName, setNextBatterName] = useState("");
  const [moreModalOpen, setMoreModalOpen] = useState(false);
  const [nextBatterModalOpen, setNextBatterModalOpen] = useState(false);
  const [batterTargetSlot, setBatterTargetSlot] = useState<"auto" | "striker" | "non_striker">("auto");
  const [nextBowlerModalOpen, setNextBowlerModalOpen] = useState(false);
  const [inningsBreakModalOpen, setInningsBreakModalOpen] = useState(false);
  const [inn2Striker, setInn2Striker] = useState("");
  const [inn2NonStriker, setInn2NonStriker] = useState("");
  const [inn2Bowler, setInn2Bowler] = useState("");
  const [customNextBatter, setCustomNextBatter] = useState("");
  const [customNextBowler, setCustomNextBowler] = useState("");
  const [nextBatterSearch, setNextBatterSearch] = useState("");
  const [nextBowlerSearch, setNextBowlerSearch] = useState("");
  const [dlsTarget, setDlsTarget] = useState("");
  const [dlsOvers, setDlsOvers] = useState("");
  const [editingBall, setEditingBall] = useState<BallEventRecord | null>(null);
  const [endInningsConfirmOpen, setEndInningsConfirmOpen] = useState(false);
  const [matchCompleteModalOpen, setMatchCompleteModalOpen] = useState(false);
  const [wagonRuns, setWagonRuns] = useState<number | null>(null);
  const [shotMapEnabled, setShotMapEnabled] = useState<boolean>(() => {
    const saved = localStorage.getItem("cricops_shot_map");
    return saved !== "false";
  });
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
        if (snap.event_count === 0 && canScore && snap.status !== "COMPLETED") {
          setStriker("");
          setNonStriker("");
          setBowler("");
          setInn2Striker("");
          setInn2NonStriker("");
          setInn2Bowler("");
          setInningsBreakModalOpen(true);
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Could not load match snapshot");
      }
    },
    [tenantSlug, syncCreaseFromSnapshot, canScore]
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
      team_a_players: { id: string; full_name: string; nickname?: string | null; role: string; team_id?: string | null }[];
      team_b_players: { id: string; full_name: string; nickname?: string | null; role: string; team_id?: string | null }[];
      all_players: { id: string; full_name: string; nickname?: string | null; role: string; team_id?: string | null }[];
    }>(`/scoring/public/${tenantSlug}/matches/${selectedMatchId}/players`)
      .then((data) => {
        setMatchTeams(data);
        setRoster(data.all_players);
        if (data.team_a_players.length === 0 && data.team_b_players.length === 0) {
          const hasUnassigned = data.all_players.some((p) => !p.team_id);
          setPlayerPoolFilter(hasUnassigned ? "unassigned" : "all");
        } else {
          setPlayerPoolFilter("team");
        }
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
    const evType = String(payload.event_type || "DELIVERY");
    if (evType === "DELIVERY") {
      const s = striker.trim();
      const ns = nonStriker.trim();
      const bw = bowler.trim();
      if (!s || !ns || !bw) {
        setShowCreaseEditor(true);
        setErrorMsg("Select Striker, Non-Striker, and Active Bowler before scoring.");
        return;
      }
      if (s === ns) {
        setShowCreaseEditor(true);
        setErrorMsg("Striker and Non-Striker cannot be the same player.");
        return;
      }
    }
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
      // Stumps-style upfront prompts: match completed, innings break -> start 2nd innings, new batter after wicket, next bowler after over
      const updatedInn =
        res.snapshot.innings.find((i) => i.innings_number === res.snapshot.current_innings) ||
        res.snapshot.innings[0];
      if (res.snapshot.status === "COMPLETED") {
        setNextBatterModalOpen(false);
        setNextBowlerModalOpen(false);
        setInningsBreakModalOpen(false);
        setMatchCompleteModalOpen(true);
      } else if (
        res.snapshot.status === "INNINGS_BREAK" &&
        updatedInn &&
        updatedInn.legal_balls === 0
      ) {
        setInn2Striker("");
        setInn2NonStriker("");
        setInn2Bowler("");
        setInningsBreakModalOpen(true);
      } else if (updatedInn && !updatedInn.is_complete) {
        if (updatedInn.needs_next_batter) {
          setBatterTargetSlot("auto");
          setCustomNextBatter("");
          setNextBatterSearch("");
          setNextBatterModalOpen(true);
        } else if (updatedInn.needs_next_bowler) {
          setCustomNextBowler("");
          setNextBowlerSearch("");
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

  const isScoringLocked = Boolean(
    snapshot && (snapshot.status === "COMPLETED" || currentInn?.is_complete)
  );

  // Determine active batting & bowling team squads for the current innings
  const isOddInnings = inningsNum % 2 === 1;
  const teamABatsFirst = matchTeams
    ? matchTeams.batting_first_team_id === matchTeams.team_a_id
    : true;
  const teamAIsBatting = isOddInnings ? teamABatsFirst : !teamABatsFirst;
  const rawBattingTeamPlayers = matchTeams
    ? teamAIsBatting
      ? matchTeams.team_a_players
      : matchTeams.team_b_players
    : [];
  const rawBowlingTeamPlayers = matchTeams
    ? teamAIsBatting
      ? matchTeams.team_b_players
      : matchTeams.team_a_players
    : [];
  const allClubPlayers = matchTeams?.all_players || [];
  const unassignedPlayers = allClubPlayers.filter((p) => !p.team_id);

  // Floating player support: filter between Team squad, Unassigned, or All Players
  const battingTeamPlayers =
    playerPoolFilter === "unassigned"
      ? unassignedPlayers
      : playerPoolFilter === "all"
      ? allClubPlayers
      : rawBattingTeamPlayers;
  const bowlingTeamPlayers =
    playerPoolFilter === "unassigned"
      ? unassignedPlayers
      : playerPoolFilter === "all"
      ? allClubPlayers
      : rawBowlingTeamPlayers;

  const renderPoolFilter = () => (
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
      {(
        [
          { key: "team", label: "Team Only" },
          { key: "unassigned", label: `Unassigned (${unassignedPlayers.length})` },
          { key: "all", label: `All Players (${allClubPlayers.length})` },
        ] as const
      ).map((opt) => (
        <button
          key={opt.key}
          type="button"
          className={`tab-btn ${playerPoolFilter === opt.key ? "active" : ""}`}
          style={{ padding: "4px 10px", fontSize: "0.75rem" }}
          onClick={() => setPlayerPoolFilter(opt.key)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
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

  // Keyboard shortcuts for rapid pavilion scoring (disabled while typing, locked, or in modals)
  useEffect(() => {
    if (!canScore || isScoringLocked || subTab !== "live" || !selectedMatchId) return;
    if (
      extraModal ||
      wicketModalOpen ||
      moreModalOpen ||
      editingBall ||
      newMatchOpen ||
      nextBatterModalOpen ||
      nextBowlerModalOpen ||
      inningsBreakModalOpen ||
      wagonRuns !== null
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
        setFielderError(null);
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
          <SearchableSelect
            value={selectedMatchId}
            onChange={setSelectedMatchId}
            placeholder="No matches yet"
            searchPlaceholder="Search matches..."
            minWidth={260}
            options={matches.map((m) => ({
              value: m.id,
              label: `${m.team_a_name} vs ${m.team_b_name}`,
              sublabel: `${m.match_format} • ${m.status}`,
            }))}
          />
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
            Scorecard
          </button>
          <button
            type="button"
            className={`tab-btn ${subTab === "summary" ? "active" : ""}`}
            onClick={() => setSubTab("summary")}
          >
            Summary
          </button>
          <button
            type="button"
            className={`tab-btn ${subTab === "log" ? "active" : ""}`}
            onClick={() => setSubTab("log")}
          >
            Overs ({eventLog.length})
          </button>
          <button
            type="button"
            className="tab-btn"
            onClick={() => navigate("/matches")}
          >
            All Matches
          </button>
          {selectedMatchId && canScore && snapshot?.status === "INNINGS_BREAK" && currentInn && (
            <button
              type="button"
              className="pad-btn primary"
              style={{ height: 36, fontSize: "0.82rem" }}
              onClick={() => {
                setInn2Striker("");
                setInn2NonStriker("");
                setInn2Bowler("");
                setInningsBreakModalOpen(true);
              }}
            >
              Start Innings {currentInn.innings_number} →
            </button>
          )}
          {selectedMatchId && canScore && (
            <button
              type="button"
              className="pad-btn danger"
              style={{ height: 36, fontSize: "0.82rem" }}
              onClick={() => {
                if (isScoringLocked) {
                  navigate("/matches");
                } else {
                  setEndInningsConfirmOpen(true);
                }
              }}
            >
              {snapshot?.status === "COMPLETED" ? "Finish Match" : "End Innings"}
            </button>
          )}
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

      {/* Classic Stumps Broadcast Score Header */}
      {snapshot && currentInn && (
        <div className="stumps-hero">
          <div className="stumps-hero-top">
            <span className="live-pill">
              ● {snapshot.status} • {snapshot.rules.match_format} • INN {currentInn.innings_number}
              {currentInn.is_free_hit ? " • FREE HIT" : ""}
            </span>
            <span className="stumps-matchup">
              {snapshot.team_a_name} vs {snapshot.team_b_name}
            </span>
          </div>

          <div className="stumps-score-row">
            <div className="stumps-score-left">
              <div className="stumps-score-big">
                {currentInn.runs}
                <span className="stumps-slash">/</span>
                {currentInn.wickets}
              </div>
              <div className="stumps-overs">
                ({currentInn.overs_display} / {currentInn.overs_limit})
              </div>
            </div>
            <div className="stumps-rate-pills">
              <div className="stumps-stat-box">
                <span className="stumps-stat-lbl">CRR</span>
                <strong>{currentInn.crr.toFixed(2)}</strong>
              </div>
              {currentInn.target !== null && (
                <>
                  <div className="stumps-stat-box">
                    <span className="stumps-stat-lbl">RRR</span>
                    <strong>{currentInn.rrr?.toFixed(2) ?? "—"}</strong>
                  </div>
                  <div className="stumps-stat-box accent">
                    <span className="stumps-stat-lbl">TARGET</span>
                    <strong>{currentInn.target}</strong>
                  </div>
                </>
              )}
              <div className="stumps-stat-box">
                <span className="stumps-stat-lbl">P&apos;SHIP</span>
                <strong>
                  {currentInn.partnership.runs}({currentInn.partnership.balls})
                </strong>
              </div>
              <div className="stumps-stat-box">
                <span className="stumps-stat-lbl">EXT</span>
                <strong>{currentInn.extras.total}</strong>
              </div>
            </div>
          </div>

          {currentInn.target !== null && !snapshot.result_text && (
            <div className="stumps-chase-bar">
              Need <strong>{currentInn.required_runs}</strong> runs from{" "}
              <strong>{currentInn.balls_remaining}</strong> balls
            </div>
          )}

          {snapshot.toss_winner_name && !currentInn.target && (
            <div className="stumps-toss-line">
              Toss: {snapshot.toss_winner_name} elected to {snapshot.toss_decision}
            </div>
          )}

          {snapshot.result_text && (
            <div className="alert success" style={{ marginTop: 10, marginBottom: 0 }}>
              <strong>Result:</strong> {snapshot.result_text}
            </div>
          )}

          {/* Classic Stumps "This Over" Bar */}
          <div className="stumps-this-over">
            <span className="stumps-over-lbl">THIS OVER</span>
            <div className="over-strip" style={{ marginTop: 0, flex: 1 }}>
              {currentInn.current_over_balls.length === 0 ? (
                <span style={{ color: "var(--muted)", fontSize: "0.82rem" }}>
                  Waiting for first ball…
                </span>
              ) : (
                currentInn.current_over_balls.map((b, i) => (
                  <span key={`${b.event_id}-${i}`} className={`ball-badge ${b.kind}`}>
                    {b.label}
                  </span>
                ))
              )}
            </div>
            <span className="stumps-over-total">
              ={" "}
              {currentInn.current_over_balls.reduce((sum, b) => sum + b.runs_total, 0)} runs
            </span>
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

          {/* Collapsible Active Crease & Bowler Selector (keeps keypad above the fold like Stumps) */}
          {showCreaseEditor && (
          <div className="card">
            <div className="row-between" style={{ marginBottom: 10 }}>
              <span className="kpi-label">Active Crease & Bowler</span>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                {renderPoolFilter()}
                <button
                  type="button"
                  className="ball-edit-btn"
                  onClick={() => setShowCreaseEditor(false)}
                >
                  Done
                </button>
              </div>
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
              <div className="field">
                <span>Striker (*) — {battingTeamName}</span>
                {battingTeamPlayers.length > 0 ? (
                  <SearchableSelect
                    value={striker}
                    onChange={setStriker}
                    placeholder="Select Striker"
                    searchPlaceholder="Search batters..."
                    options={battingTeamPlayers
                      .filter((p) => p.full_name !== nonStriker)
                      .map((p) => ({
                        value: p.full_name,
                        label: p.full_name,
                        sublabel: p.nickname ? `"${p.nickname}"` : undefined,
                      }))}
                  />
                ) : (
                  <input
                    list="players-roster"
                    value={striker}
                    onChange={(e) => setStriker(e.target.value)}
                  />
                )}
              </div>
              <div className="field">
                <span>Non-Striker — {battingTeamName}</span>
                {battingTeamPlayers.length > 0 ? (
                  <SearchableSelect
                    value={nonStriker}
                    onChange={setNonStriker}
                    placeholder="Select Non-Striker"
                    searchPlaceholder="Search batters..."
                    options={battingTeamPlayers
                      .filter((p) => p.full_name !== striker)
                      .map((p) => ({
                        value: p.full_name,
                        label: p.full_name,
                        sublabel: p.nickname ? `"${p.nickname}"` : undefined,
                      }))}
                  />
                ) : (
                  <input
                    list="players-roster"
                    value={nonStriker}
                    onChange={(e) => setNonStriker(e.target.value)}
                  />
                )}
              </div>
              <div className="field">
                <span>Active Bowler — {bowlingTeamName}</span>
                {bowlingTeamPlayers.length > 0 ? (
                  <SearchableSelect
                    value={bowler}
                    placeholder="Select Bowler"
                    searchPlaceholder="Search bowlers..."
                    options={bowlingTeamPlayers.map((p) => ({
                      value: p.full_name,
                      label: p.full_name,
                      sublabel: p.nickname ? `"${p.nickname}"` : undefined,
                    }))}
                    onChange={(nextBowler) => {
                      setBowler(nextBowler);
                      if (nextBowler && currentInn?.needs_next_bowler && canScore) {
                        void sendEvent(
                          {
                            event_type: "CHANGE_BOWLER",
                            striker_id: currentInn.striker_id || striker || "Batter 1",
                            non_striker_id: currentInn.non_striker_id || nonStriker || "Batter 2",
                            bowler_id: nextBowler,
                            allow_consecutive_override: allowOverride,
                          },
                          `${nextBowler} is bowling the next over.`
                        );
                      }
                    }}
                  />
                ) : (
                  <input
                    list="players-roster"
                    value={bowler}
                    onChange={(e) => setBowler(e.target.value)}
                  />
                )}
              </div>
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
          )}

          {/* Stumps One-Tap Scorer Pad — Organized 3-Row Tactile Keypad */}
          <div className="card scorer-pad-card">
            <div className="row-between" style={{ marginBottom: 12 }}>
              <div className="crease-summary">
                <button
                  type="button"
                  className="crease-chip striker clickable"
                  disabled={!canScore || snapshot.status === "COMPLETED"}
                  title="Click to select/change Striker"
                  onClick={() => {
                    setBatterTargetSlot("striker");
                    setCustomNextBatter("");
                    setNextBatterSearch("");
                    setNextBatterModalOpen(true);
                  }}
                >
                  <span className="crease-role">STRIKER *</span>
                  <strong>{striker || "Select"}</strong>
                  <span className="crease-stat">
                    {(() => {
                      const b = currentInn.batters.find((x) => x.player_id === striker);
                      return b ? `${b.runs} (${b.balls})` : "0 (0)";
                    })()}
                  </span>
                </button>
                <button
                  type="button"
                  className="swap-chip-btn"
                  title="Swap Strike (S)"
                  disabled={isScoringLocked}
                  onClick={() => void sendEvent({ event_type: "SWAP_STRIKE" }, "Strike swapped.")}
                >
                  ⇄
                </button>
                <button
                  type="button"
                  className="crease-chip clickable"
                  disabled={!canScore || snapshot.status === "COMPLETED"}
                  title="Click to select/change Non-Striker"
                  onClick={() => {
                    setBatterTargetSlot("non_striker");
                    setCustomNextBatter("");
                    setNextBatterSearch("");
                    setNextBatterModalOpen(true);
                  }}
                >
                  <span className="crease-role">NON-STRIKER</span>
                  <strong>{nonStriker || "Select"}</strong>
                  <span className="crease-stat">
                    {(() => {
                      const b = currentInn.batters.find((x) => x.player_id === nonStriker);
                      return b ? `${b.runs} (${b.balls})` : "0 (0)";
                    })()}
                  </span>
                </button>
                <button
                  type="button"
                  className="crease-chip bowler clickable"
                  disabled={!canScore || snapshot.status === "COMPLETED"}
                  title="Click to select/change Bowler"
                  onClick={() => {
                    setCustomNextBowler("");
                    setNextBowlerSearch("");
                    setNextBowlerModalOpen(true);
                  }}
                >
                  <span className="crease-role">BOWLER</span>
                  <strong>{bowler || "Select"}</strong>
                  <span className="crease-stat">
                    {(() => {
                      const bw = currentInn.bowlers.find((x) => x.player_id === bowler);
                      return bw ? `${bw.wickets}-${bw.runs} (${bw.overs_display})` : "0-0 (0.0)";
                    })()}
                  </span>
                </button>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="ball-edit-btn"
                  title="Toggle Shot Direction Wagon Wheel for 1, 2, 3, 4, 6"
                  onClick={() =>
                    setShotMapEnabled((prev) => {
                      const next = !prev;
                      localStorage.setItem("cricops_shot_map", String(next));
                      return next;
                    })
                  }
                >
                  {shotMapEnabled ? "🎯 Shot Map: ON" : "🎯 Shot Map: OFF"}
                </button>
                {snapshot.status !== "COMPLETED" && (
                <button
                  type="button"
                  className="ball-edit-btn"
                  onClick={() => setShowCreaseEditor((v) => !v)}
                >
                  {showCreaseEditor ? "Hide Players" : "⚙ Change Players"}
                </button>
                )}
                <span className="shortcut-hint">
                  {canScore ? "⌨ 0-4, 6 • W Wicket • U Undo • S Swap" : "Sign in to score"}
                </span>
              </div>
            </div>

            {snapshot.status === "INNINGS_BREAK" && !isScoringLocked && canScore && (
              <div className="alert warn row-between" style={{ marginBottom: 12 }}>
                <span>
                  <strong>🏏 Innings {currentInn.innings_number - 1} Complete!</strong> — Target{" "}
                  <strong>{currentInn.target ?? "—"}</strong> runs in{" "}
                  <strong>{currentInn.overs_limit}</strong> overs.
                </span>
                <button
                  type="button"
                  className="pad-btn primary"
                  style={{ height: 34, fontSize: "0.82rem" }}
                  onClick={() => {
                    setInn2Striker("");
                    setInn2NonStriker("");
                    setInn2Bowler("");
                    setInningsBreakModalOpen(true);
                  }}
                >
                  Start Innings {currentInn.innings_number} →
                </button>
              </div>
            )}

            {isScoringLocked && (
              <div className="alert success row-between" style={{ marginBottom: 12 }}>
                <span>
                  <strong>
                    {snapshot.status === "COMPLETED"
                      ? `🏁 Match Completed${snapshot.result_text ? ` — ${snapshot.result_text}` : ""}`
                      : `✅ Innings ${currentInn.innings_number} Complete`}
                  </strong>{" "}
                  {snapshot.status === "COMPLETED"
                    ? "— This match is locked and can no longer be edited."
                    : "— Scoring is locked. Use UNDO only if you need to revert the last ball."}
                </span>
                <button
                  type="button"
                  className="pad-btn primary"
                  style={{ height: 34, fontSize: "0.8rem" }}
                  onClick={() => {
                    if (snapshot.status === "COMPLETED") {
                      navigate("/matches");
                    } else {
                      setInn2Striker("");
                      setInn2NonStriker("");
                      setInn2Bowler("");
                      setInningsBreakModalOpen(true);
                    }
                  }}
                >
                  {snapshot.status === "COMPLETED" ? "End Match →" : "Start Innings 2 →"}
                </button>
              </div>
            )}

            {currentInn.is_free_hit && !isScoringLocked && (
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
                  disabled={isScoringLocked}
                  onClick={() => {
                    if (r > 0 && shotMapEnabled && canScore) {
                      setWagonRuns(r);
                    } else {
                      void sendEvent({ event_type: "DELIVERY", runs_off_bat: r });
                    }
                  }}
                >
                  {r}
                </button>
              ))}
              <button
                type="button"
                className="key-btn four"
                disabled={isScoringLocked}
                onClick={() => {
                  if (shotMapEnabled && canScore) {
                    setWagonRuns(4);
                  } else {
                    void sendEvent({ event_type: "DELIVERY", runs_off_bat: 4 });
                  }
                }}
              >
                4
              </button>
              <button
                type="button"
                className="key-btn six"
                disabled={isScoringLocked}
                onClick={() => {
                  if (shotMapEnabled && canScore) {
                    setWagonRuns(6);
                  } else {
                    void sendEvent({ event_type: "DELIVERY", runs_off_bat: 6 });
                  }
                }}
              >
                6
              </button>
            </div>

            {/* Row 2: Extras */}
            <div className="keypad-extras">
              <button
                type="button"
                className="key-btn extra"
                disabled={isScoringLocked}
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
                disabled={isScoringLocked}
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
                disabled={isScoringLocked}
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
                disabled={isScoringLocked}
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
                disabled={isScoringLocked}
                onClick={() => {
                  if (!canScore) return onRequireAuth();
                  setDismissedEnd("striker");
                  setDismissalType(currentInn.is_free_hit ? "RUN_OUT" : "CAUGHT");
                  setWicketRuns(0);
                  setFielderName("");
                  setFielderError(null);
                  setNextBatterName("");
                  setWicketModalOpen(true);
                }}
              >
                WICKET
              </button>
              <button
                type="button"
                className="key-btn action"
                disabled={snapshot.status === "COMPLETED"}
                onClick={() => void handleUndo()}
              >
                ↩ UNDO
              </button>
              <button
                type="button"
                className="key-btn action"
                disabled={isScoringLocked}
                onClick={() => void sendEvent({ event_type: "SWAP_STRIKE" }, "Strike swapped.")}
              >
                ⇄ SWAP
              </button>
              <button
                type="button"
                className="key-btn action"
                disabled={snapshot.status === "COMPLETED"}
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

      {/* SUBTAB 2B: STUMPS BROADCAST MATCH SUMMARY */}
      {subTab === "summary" && snapshot && (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ display: "flex", justifyContent: "flex-end", width: "100%" }}>
            <button
              type="button"
              className="pad-btn"
              onClick={() => {
                const ok = exportMatchReportPdf({
                  snapshot,
                  getTeamName: (innNum) => {
                    const odd = innNum % 2 === 1;
                    if (matchTeams) {
                      const aFirst = matchTeams.batting_first_team_id === matchTeams.team_a_id;
                      return (odd ? aFirst : !aFirst) ? matchTeams.team_a_name : matchTeams.team_b_name;
                    }
                    return odd ? snapshot.team_a_name || "Team A" : snapshot.team_b_name || "Team B";
                  },
                });
                if (!ok) setErrorMsg("Please allow pop-ups in your browser to export the PDF match report.");
              }}
            >
              Export PDF
            </button>
          </div>
          <StumpsSummaryCard
            snapshot={snapshot}
            getTeamName={(innNum) => {
              const odd = innNum % 2 === 1;
              if (matchTeams) {
                const aFirst = matchTeams.batting_first_team_id === matchTeams.team_a_id;
                return (odd ? aFirst : !aFirst) ? matchTeams.team_a_name : matchTeams.team_b_name;
              }
              return odd ? snapshot.team_a_name || "Team A" : snapshot.team_b_name || "Team B";
            }}
          />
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
                    {!ev.is_voided &&
                      ev.event_type === "DELIVERY" &&
                      canScore &&
                      snapshot?.status !== "COMPLETED" && (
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

      {/* EXTRA MODAL — One-Tap Tiles for WD, NB, BYE, LB (includes 0-run WD & NB options) */}
      {extraModal && (
        <div className="modal-backdrop" onClick={() => setExtraModal(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3>Record {extraModal.replace("_", " ")}</h3>
            <div className="form-grid">
              <p style={{ color: "var(--muted)", fontSize: "0.86rem", margin: 0 }}>
                {extraModal === "WIDE" && "Tap a tile to record Wide runs immediately:"}
                {extraModal === "NO_BALL" &&
                  "Tap a tile to record No Ball runs immediately (triggers Free Hit):"}
                {extraModal === "BYE" && "Tap a tile to record Bye runs immediately:"}
                {extraModal === "LEG_BYE" && "Tap a tile to record Leg Bye runs immediately:"}
              </p>

              {extraModal === "WIDE" && (
                <div className="extra-tiles-grid">
                  <button
                    type="button"
                    className="extra-tile-btn"
                    onClick={() => {
                      void sendEvent(
                        {
                          event_type: "DELIVERY",
                          extra_type: "WIDE",
                          runs_off_bat: 0,
                          extra_runs: 0,
                          overthrow_runs: 0,
                          commentary: "ZERO_RUN",
                        },
                        "Wide (0 runs) recorded."
                      );
                      setExtraModal(null);
                    }}
                  >
                    <span className="extra-tile-title">WD (0)</span>
                    <span className="extra-tile-sub">0 runs</span>
                  </button>
                  {[0, 1, 2, 3, 4, 5].map((extra) => (
                    <button
                      key={extra}
                      type="button"
                      className="extra-tile-btn"
                      onClick={() => {
                        void sendEvent(
                          {
                            event_type: "DELIVERY",
                            extra_type: "WIDE",
                            runs_off_bat: 0,
                            extra_runs: extra,
                            overthrow_runs: 0,
                          },
                          extra === 0
                            ? "Wide (1 run) recorded."
                            : `Wide + ${extra} (${1 + extra} runs) recorded.`
                        );
                        setExtraModal(null);
                      }}
                    >
                      <span className="extra-tile-title">
                        {extra === 0 ? "WD (1)" : `WD + ${extra}`}
                      </span>
                      <span className="extra-tile-sub">
                        {1 + extra} {1 + extra === 1 ? "run" : "runs"}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {extraModal === "NO_BALL" && (
                <div className="extra-tiles-grid">
                  <button
                    type="button"
                    className="extra-tile-btn"
                    onClick={() => {
                      void sendEvent(
                        {
                          event_type: "DELIVERY",
                          extra_type: "NO_BALL",
                          runs_off_bat: 0,
                          extra_runs: 0,
                          overthrow_runs: 0,
                          commentary: "ZERO_RUN",
                        },
                        "No Ball (0 runs) recorded."
                      );
                      setExtraModal(null);
                    }}
                  >
                    <span className="extra-tile-title">NB (0)</span>
                    <span className="extra-tile-sub">0 runs</span>
                  </button>
                  {[0, 1, 2, 3, 4, 6].map((bat) => (
                    <button
                      key={bat}
                      type="button"
                      className="extra-tile-btn"
                      onClick={() => {
                        void sendEvent(
                          {
                            event_type: "DELIVERY",
                            extra_type: "NO_BALL",
                            runs_off_bat: bat,
                            extra_runs: 0,
                            overthrow_runs: 0,
                          },
                          bat === 0
                            ? "No Ball (1 run) recorded."
                            : `No Ball + ${bat} (${1 + bat} runs) recorded.`
                        );
                        setExtraModal(null);
                      }}
                    >
                      <span className="extra-tile-title">
                        {bat === 0 ? "NB (1)" : `NB + ${bat}`}
                      </span>
                      <span className="extra-tile-sub">
                        {1 + bat} {1 + bat === 1 ? "run" : "runs"}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {(extraModal === "BYE" || extraModal === "LEG_BYE") && (
                <div className="extra-tiles-grid">
                  {[1, 2, 3, 4, 5, 6].map((runs) => {
                    const short = extraModal === "BYE" ? "B" : "LB";
                    const label = extraModal === "BYE" ? "Bye" : "Leg Bye";
                    return (
                      <button
                        key={runs}
                        type="button"
                        className="extra-tile-btn"
                        onClick={() => {
                          void sendEvent(
                            {
                              event_type: "DELIVERY",
                              extra_type: extraModal,
                              runs_off_bat: 0,
                              extra_runs: runs,
                              overthrow_runs: 0,
                            },
                            `${runs} ${label}${runs === 1 ? "" : "s"} recorded.`
                          );
                          setExtraModal(null);
                        }}
                      >
                        <span className="extra-tile-title">
                          {runs} {short}
                        </span>
                        <span className="extra-tile-sub">
                          {runs} {runs === 1 ? "run" : "runs"}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="row-between">
                <button type="button" className="pad-btn" onClick={() => setExtraModal(null)}>
                  Cancel
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* WICKET MODAL — Step 1: Minimal dismissal details (Step 2 opens automatically to pick New Batter) */}
      {wicketModalOpen && (() => {
        const needsBatterChoice = [
          "RUN_OUT",
          "RETIRED_HURT",
          "RETIRED_OUT",
          "OBSTRUCTING_FIELD",
        ].includes(dismissalType);
        const needsFielder = ["CAUGHT", "STUMPED", "RUN_OUT"].includes(dismissalType);
        const fielderLabel =
          dismissalType === "CAUGHT"
            ? "Caught by (Fielder)"
            : dismissalType === "STUMPED"
            ? "Stumped by (Wicketkeeper)"
            : "Run Out by (Fielder)";
        const effectiveDismissedEnd = needsBatterChoice ? dismissedEnd : "striker";

        return (
        <div className="modal-backdrop" onClick={() => setWicketModalOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="row-between" style={{ marginBottom: 8 }}>
              <h3 style={{ margin: 0 }}>Record Wicket</h3>
              <span className="role-pill">Step 1 of 2</span>
            </div>
            <div className="form-grid">
              {currentInn?.is_free_hit && (
                <div className="alert warn" style={{ margin: 0 }}>
                  <strong>🔥 Free Hit:</strong> Only <strong>Run Out</strong>,{" "}
                  <strong>Obstructing Field</strong>, or <strong>Retired</strong> are allowed.
                </div>
              )}
              <div className="field">
                <span>Dismissal Type</span>
                <div className="wicket-keypad-grid">
                  {DISMISSAL_OPTIONS.map((d) => {
                    const blockedByFreeHit =
                      Boolean(currentInn?.is_free_hit) &&
                      ["BOWLED", "CAUGHT", "LBW", "STUMPED", "HIT_WICKET"].includes(d.key);
                    return (
                    <button
                      key={d.key}
                      type="button"
                      disabled={blockedByFreeHit}
                      className={`wicket-tile ${dismissalType === d.key ? "active" : ""}`}
                      style={blockedByFreeHit ? { opacity: 0.35, cursor: "not-allowed" } : undefined}
                      onClick={() => {
                        setDismissalType(d.key);
                        setFielderError(null);
                        if (!["CAUGHT", "STUMPED", "RUN_OUT"].includes(d.key)) {
                          setFielderName("");
                        }
                        if (
                          !["RUN_OUT", "RETIRED_HURT", "RETIRED_OUT", "OBSTRUCTING_FIELD"].includes(
                            d.key
                          )
                        ) {
                          setDismissedEnd("striker");
                        }
                      }}
                    >
                      {d.label}
                    </button>
                    );
                  })}
                </div>
              </div>

              {needsBatterChoice && (
              <div className="field">
                <span>Which Batter is Out?</span>
                <div className="batter-out-grid">
                  <button
                    type="button"
                    className={`batter-out-tile ${dismissedEnd === "striker" ? "active" : ""}`}
                    onClick={() => setDismissedEnd("striker")}
                  >
                    <span className="batter-out-role">STRIKER *</span>
                    <strong className="batter-out-name">{striker || "Striker"}</strong>
                  </button>
                  <button
                    type="button"
                    className={`batter-out-tile ${dismissedEnd === "non_striker" ? "active" : ""}`}
                    onClick={() => setDismissedEnd("non_striker")}
                  >
                    <span className="batter-out-role">NON-STRIKER</span>
                    <strong className="batter-out-name">{nonStriker || "Non-Striker"}</strong>
                  </button>
                </div>
              </div>
              )}

              {dismissalType === "RUN_OUT" && (
                <div className="field">
                  <span>Completed Runs before Run Out</span>
                  <div className="run-out-pills">
                    {[0, 1, 2, 3, 4].map((r) => (
                      <button
                        key={r}
                        type="button"
                        className={`wicket-tile ${wicketRuns === r ? "active" : ""}`}
                        onClick={() => setWicketRuns(r)}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {needsFielder && (
              <div className="field">
                <span>
                  {fielderLabel} ({bowlingTeamName}) <span style={{ color: "var(--danger)" }}>*</span>
                </span>
                {bowlingTeamPlayers.length > 0 ? (
                  <SearchableSelect
                    className={fielderError ? "input-error" : ""}
                    value={fielderName}
                    placeholder={`Select ${dismissalType === "STUMPED" ? "Wicketkeeper" : "Fielder"}`}
                    searchPlaceholder="Search players..."
                    options={bowlingTeamPlayers.map((p) => ({
                      value: p.full_name,
                      label: p.full_name,
                      sublabel: [
                        p.nickname ? `"${p.nickname}"` : "",
                        p.role === "wicket_keeper" ? "WK" : "",
                      ]
                        .filter(Boolean)
                        .join(" • ") || undefined,
                    }))}
                    onChange={(val) => {
                      setFielderName(val);
                      if (val.trim()) setFielderError(null);
                    }}
                  />
                ) : (
                  <input
                    list="players-roster"
                    className={fielderError ? "input-error" : undefined}
                    value={fielderName}
                    onChange={(e) => {
                      setFielderName(e.target.value);
                      if (e.target.value.trim()) setFielderError(null);
                    }}
                    placeholder="e.g. J. Buttler"
                  />
                )}
                {fielderError && <span className="field-error">{fielderError}</span>}
              </div>
              )}

              <div className="row-between">
                <button type="button" className="pad-btn" onClick={() => setWicketModalOpen(false)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="pad-btn danger"
                  onClick={() => {
                    if (needsFielder && !fielderName.trim()) {
                      setFielderError(
                        `Please select a ${dismissalType === "STUMPED" ? "wicketkeeper" : "fielder"} for ${dismissalType.replace("_", " ").toLowerCase()}.`
                      );
                      return;
                    }
                    setFielderError(null);
                    void sendEvent(
                      {
                        event_type: dismissalType === "RETIRED_HURT" ? "RETIRE_HURT" : "DELIVERY",
                        runs_off_bat: dismissalType === "RUN_OUT" ? wicketRuns : 0,
                        is_wicket: dismissalType !== "RETIRED_HURT",
                        dismissal_type: dismissalType,
                        dismissed_batter_id:
                          effectiveDismissedEnd === "striker" ? striker : nonStriker,
                        fielder_id: needsFielder && fielderName.trim() ? fielderName.trim() : null,
                        next_batter_id: null,
                      },
                      `Recorded ${dismissalType}.`
                    );
                    setWicketModalOpen(false);
                  }}
                >
                  Confirm Wicket →
                </button>
              </div>
            </div>
          </div>
        </div>
        );
      })()}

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
      {/* STUMPS UPFRONT PROMPT: MATCH START (INN 1) OR INNINGS COMPLETE -> START 2ND INNINGS */}
      {inningsBreakModalOpen && snapshot && currentInn && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="row-between" style={{ marginBottom: 8 }}>
              <h3 style={{ margin: 0 }}>
                {currentInn.innings_number === 1
                  ? "🏏 Start Match — Select Openers"
                  : `🏏 Innings ${currentInn.innings_number - 1} Complete!`}
              </h3>
              <button
                type="button"
                className="tab-btn"
                onClick={() => setInningsBreakModalOpen(false)}
              >
                Later
              </button>
            </div>
            <p style={{ color: "var(--muted)", fontSize: "0.88rem", marginTop: 0 }}>
              {currentInn.innings_number === 1 ? (
                <>
                  Select opening batters for <strong>{battingTeamName}</strong> and opening bowler
                  for <strong>{bowlingTeamName}</strong> to start scoring.
                </>
              ) : (
                <>
                  Target set: <strong>{currentInn.target ?? "—"}</strong> runs in{" "}
                  <strong>{currentInn.overs_limit}</strong> overs. Select opening batters for{" "}
                  <strong>{battingTeamName}</strong> and opening bowler for{" "}
                  <strong>{bowlingTeamName}</strong> to start Innings {currentInn.innings_number}.
                </>
              )}
            </p>
            <div className="form-grid">
              {renderPoolFilter()}
              <div className="field">
                <span>Opening Striker ({battingTeamName})</span>
                {battingTeamPlayers.length > 0 ? (
                  <SearchableSelect
                    value={inn2Striker}
                    onChange={setInn2Striker}
                    placeholder="Select Striker"
                    searchPlaceholder="Search batters..."
                    options={battingTeamPlayers
                      .filter((p) => p.full_name !== inn2NonStriker)
                      .map((p) => ({
                        value: p.full_name,
                        label: p.full_name,
                        sublabel: p.nickname ? `"${p.nickname}"` : undefined,
                      }))}
                  />
                ) : (
                  <input
                    list="players-roster"
                    placeholder="Opening striker name"
                    value={inn2Striker}
                    onChange={(e) => setInn2Striker(e.target.value)}
                  />
                )}
              </div>
              <div className="field">
                <span>Opening Non-Striker ({battingTeamName})</span>
                {battingTeamPlayers.length > 0 ? (
                  <SearchableSelect
                    value={inn2NonStriker}
                    onChange={setInn2NonStriker}
                    placeholder="Select Non-Striker"
                    searchPlaceholder="Search batters..."
                    options={battingTeamPlayers
                      .filter((p) => p.full_name !== inn2Striker)
                      .map((p) => ({
                        value: p.full_name,
                        label: p.full_name,
                        sublabel: p.nickname ? `"${p.nickname}"` : undefined,
                      }))}
                  />
                ) : (
                  <input
                    list="players-roster"
                    placeholder="Opening non-striker name"
                    value={inn2NonStriker}
                    onChange={(e) => setInn2NonStriker(e.target.value)}
                  />
                )}
              </div>
              <div className="field">
                <span>Opening Bowler ({bowlingTeamName})</span>
                {bowlingTeamPlayers.length > 0 ? (
                  <SearchableSelect
                    value={inn2Bowler}
                    onChange={setInn2Bowler}
                    placeholder="Select Bowler"
                    searchPlaceholder="Search bowlers..."
                    options={bowlingTeamPlayers.map((p) => ({
                      value: p.full_name,
                      label: p.full_name,
                      sublabel: p.nickname ? `"${p.nickname}"` : undefined,
                    }))}
                  />
                ) : (
                  <input
                    list="players-roster"
                    placeholder="Opening bowler name"
                    value={inn2Bowler}
                    onChange={(e) => setInn2Bowler(e.target.value)}
                  />
                )}
              </div>
              <div className="row-between">
                <button
                  type="button"
                  className="pad-btn"
                  onClick={() => setInningsBreakModalOpen(false)}
                >
                  Close
                </button>
                <button
                  type="button"
                  className="pad-btn primary"
                  disabled={!inn2Striker.trim() || !inn2NonStriker.trim() || !inn2Bowler.trim()}
                  onClick={() => {
                    setStriker(inn2Striker.trim());
                    setNonStriker(inn2NonStriker.trim());
                    setBowler(inn2Bowler.trim());
                    setInningsNum(currentInn.innings_number);
                    setInningsBreakModalOpen(false);
                    setStatusMsg(
                      currentInn.innings_number === 1
                        ? `Match ready! ${inn2Striker.trim()} & ${inn2NonStriker.trim()} to open vs ${inn2Bowler.trim()}.`
                        : `Innings ${currentInn.innings_number} ready! Target: ${currentInn.target ?? "—"}.`
                    );
                  }}
                >
                  {currentInn.innings_number === 1
                    ? "Start Scoring →"
                    : `Start Innings ${currentInn.innings_number}`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* STUMPS UPFRONT PROMPT: SELECT NEW BATTER */}
      {nextBatterModalOpen && currentInn && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="row-between" style={{ marginBottom: 8 }}>
              <h3 style={{ margin: 0 }}>🏏 Wicket! Select New Batter</h3>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span className="role-pill">Step 2 of 2</span>
                <button
                  type="button"
                  className="tab-btn"
                  onClick={() => setNextBatterModalOpen(false)}
                >
                  Later
                </button>
              </div>
            </div>
            <p style={{ color: "var(--muted)", fontSize: "0.86rem", marginTop: 0 }}>
              Tap the incoming batter from <strong>{battingTeamName}</strong> to continue scoring.
            </p>
            <div style={{ marginBottom: 10 }}>{renderPoolFilter()}</div>
            <input
              type="text"
              placeholder="Search batter name, nickname, or role..."
              value={nextBatterSearch}
              onChange={(e) => setNextBatterSearch(e.target.value)}
              style={{ width: "100%", marginBottom: 10 }}
            />

            {(() => {
              const activeOther = new Set<string>();
              if (batterTargetSlot === "striker") {
                if (nonStriker) activeOther.add(nonStriker);
              } else if (batterTargetSlot === "non_striker") {
                if (striker) activeOther.add(striker);
              } else {
                if (currentInn.striker_id) activeOther.add(currentInn.striker_id);
                if (currentInn.non_striker_id) activeOther.add(currentInn.non_striker_id);
              }

              const batterByName = new Map(currentInn.batters.map((b) => [b.player_id, b]));
              const q = nextBatterSearch.trim().toLowerCase();

              // Sort: Did not bat (0) -> Retired Hurt RH (1) -> Out OUT (2) at very bottom
              const categorized = battingTeamPlayers
                .filter((p) => !activeOther.has(p.full_name))
                .filter(
                  (p) =>
                    !q ||
                    p.full_name.toLowerCase().includes(q) ||
                    (p.nickname && p.nickname.toLowerCase().includes(q)) ||
                    p.role.toLowerCase().includes(q)
                )
                .map((p) => {
                  const line = batterByName.get(p.full_name);
                  const isOut = Boolean(line?.is_out);
                  const isRetiredHurt = Boolean(
                    line && !line.is_out && line.dismissal_text.toLowerCase().includes("retired hurt")
                  );
                  const group = isOut ? 2 : isRetiredHurt ? 1 : 0;
                  return { player: p, line, isOut, isRetiredHurt, group };
                })
                .sort((a, b) => a.group - b.group || a.player.full_name.localeCompare(b.player.full_name));

              const pickBatter = (name: string) => {
                const chosen = name.trim();
                if (!chosen) return;
                if (batterTargetSlot === "striker") {
                  setStriker(chosen);
                } else if (batterTargetSlot === "non_striker") {
                  setNonStriker(chosen);
                } else if (!currentInn.striker_id) {
                  setStriker(chosen);
                } else {
                  setNonStriker(chosen);
                }
                setBatterTargetSlot("auto");
                setNextBatterModalOpen(false);
                if (currentInn.needs_next_bowler && !currentInn.is_complete) {
                  setCustomNextBowler("");
                  setNextBowlerSearch("");
                  setNextBowlerModalOpen(true);
                } else {
                  setStatusMsg(`${chosen} is now at the crease.`);
                }
              };

              return (
                <div className="form-grid">
                  {categorized.length > 0 && (
                    <div className="player-pick-grid">
                      {categorized.map(({ player: p, line, isOut, isRetiredHurt }) => (
                        <button
                          key={p.id}
                          type="button"
                          disabled={isOut}
                          className={`player-pick-btn ${isRetiredHurt ? "last-over" : ""}`}
                          onClick={() => pickBatter(p.full_name)}
                        >
                          <div className="row-between" style={{ gap: 6, width: "100%" }}>
                            <strong>{p.full_name}</strong>
                            {isOut && (
                              <span
                                className="slot-badge booked"
                                style={{ fontSize: "0.62rem", padding: "1px 6px" }}
                              >
                                OUT
                              </span>
                            )}
                            {isRetiredHurt && (
                              <span
                                className="slot-badge held"
                                style={{ fontSize: "0.62rem", padding: "1px 6px" }}
                              >
                                RH
                              </span>
                            )}
                          </div>
                          <span className="player-pick-meta">
                            {isOut || isRetiredHurt
                              ? `${line?.runs ?? 0}(${line?.balls ?? 0}) • ${line?.dismissal_text}`
                              : `${p.nickname ? `"${p.nickname}" • ` : ""}${p.role.replace("_", " ").toUpperCase()}`}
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

            <label className="checkbox-row" style={{ marginBottom: 10 }}>
              <input
                type="checkbox"
                checked={allowOverride}
                onChange={(e) => setAllowOverride(e.target.checked)}
              />
              Allow consecutive over override
            </label>
            <div style={{ marginBottom: 10 }}>{renderPoolFilter()}</div>
            <input
              type="text"
              placeholder="Search bowler name, nickname, or role..."
              value={nextBowlerSearch}
              onChange={(e) => setNextBowlerSearch(e.target.value)}
              style={{ width: "100%", marginBottom: 10 }}
            />

            {(() => {
              const q = nextBowlerSearch.trim().toLowerCase();
              const filteredBowlers = bowlingTeamPlayers.filter(
                (p) =>
                  !q ||
                  p.full_name.toLowerCase().includes(q) ||
                  (p.nickname && p.nickname.toLowerCase().includes(q)) ||
                  p.role.toLowerCase().includes(q)
              );

              const pickBowler = (name: string) => {
                const chosen = name.trim();
                if (!chosen) return;
                setBowler(chosen);
                setNextBowlerModalOpen(false);
                void sendEvent(
                  {
                    event_type: "CHANGE_BOWLER",
                    striker_id: currentInn.striker_id || striker || "Batter 1",
                    non_striker_id: currentInn.non_striker_id || nonStriker || "Batter 2",
                    bowler_id: chosen,
                    allow_consecutive_override: allowOverride,
                  },
                  `${chosen} is bowling the next over.`
                );
              };

              return (
                <div className="form-grid">
                  {filteredBowlers.length > 0 && (
                    <div className="player-pick-grid">
                      {filteredBowlers.map((p) => {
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
      <ConfirmDialog
        open={endInningsConfirmOpen}
        title={
          currentInn?.innings_number === 1
            ? "End Innings 1 & Start Innings 2?"
            : "End Innings & Finish Match?"
        }
        message={
          currentInn?.innings_number === 1
            ? "This will end Innings 1 and open the popup to select the 2nd innings batters and bowler."
            : "This will end the current innings and take you back to the Matches screen where you can view all match details."
        }
        confirmLabel={currentInn?.innings_number === 1 ? "End Innings 1" : "End Innings"}
        onConfirm={() => {
          const isFirst = currentInn?.innings_number === 1;
          setEndInningsConfirmOpen(false);
          void (async () => {
            await sendEvent({ event_type: "END_INNINGS" }, "Innings ended.");
            if (!isFirst) {
              navigate("/matches");
            }
          })();
        }}
        onCancel={() => setEndInningsConfirmOpen(false)}
      />

      {/* STUMPS-STYLE WAGON WHEEL SHOT DIRECTION MODAL */}
      {wagonRuns !== null && (
        <WagonWheelModal
          runs={wagonRuns}
          striker={striker}
          onSelectZone={(zone: ShotZone) => {
            const runs = wagonRuns;
            setWagonRuns(null);
            void sendEvent(
              {
                event_type: "DELIVERY",
                runs_off_bat: runs,
                commentary: JSON.stringify({
                  shot_zone: zone.key,
                  shot_label: zone.label,
                  angle: zone.angle,
                }),
              },
              `${runs} run${runs === 1 ? "" : "s"} to ${zone.label}.`
            );
          }}
          onSkip={() => {
            const runs = wagonRuns;
            setWagonRuns(null);
            void sendEvent({ event_type: "DELIVERY", runs_off_bat: runs });
          }}
          onCancel={() => setWagonRuns(null)}
        />
      )}

      {/* MATCH COMPLETED CELEBRATION DIALOG */}
      {matchCompleteModalOpen && snapshot && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ textAlign: "center" }}>
            <div style={{ fontSize: "2.4rem", lineHeight: 1 }}>🏆</div>
            <h3 style={{ margin: "10px 0 6px" }}>Match Completed!</h3>
            <div className="alert success" style={{ fontSize: "1rem", fontWeight: 800, marginBottom: 14 }}>
              {snapshot.result_text || "Match finished."}
            </div>
            <div className="stumps-rate-pills" style={{ justifyContent: "center", marginBottom: 18 }}>
              {snapshot.innings.map((inn) => (
                <div key={inn.innings_number} className="stumps-stat-box accent">
                  <span className="stumps-stat-lbl">INNINGS {inn.innings_number}</span>
                  <strong>
                    {inn.runs}/{inn.wickets} ({inn.overs_display})
                  </strong>
                </div>
              ))}
            </div>
            <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
              <button
                type="button"
                className="pad-btn"
                onClick={() => {
                  setMatchCompleteModalOpen(false);
                  navigate(`/matches/${selectedMatchId}/details`);
                }}
              >
                View Details
              </button>
              <button
                type="button"
                className="pad-btn primary"
                onClick={() => {
                  setMatchCompleteModalOpen(false);
                  navigate("/matches");
                }}
              >
                End Match →
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

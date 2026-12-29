import { useEffect, useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { apiRequest, DEFAULT_TENANT_SLUG, type AuthSession } from "../lib/api";
import { createMatchSchema, validateForm } from "../lib/schemas";
import { SearchableSelect } from "./SearchableSelect";

const FORMAT_PRESETS: Record<string, { overs: number; balls: number; players: number }> = {
  T20: { overs: 20, balls: 6, players: 11 },
  ODI: { overs: 50, balls: 6, players: 11 },
  BOX_6: { overs: 6, balls: 6, players: 6 },
  BOX_8: { overs: 8, balls: 6, players: 8 },
  BOX_10: { overs: 10, balls: 6, players: 10 },
  TEST: { overs: 90, balls: 6, players: 11 },
  CUSTOM: { overs: 12, balls: 6, players: 11 },
};

interface MatchDetail {
  id: string;
  team_a_name: string;
  team_b_name: string;
  venue_name?: string | null;
  match_format: string;
  overs_per_innings: number;
  balls_per_over: number;
  players_per_side: number;
  allow_consecutive_overs: boolean;
  free_hit_on_no_ball: boolean;
  toss_winner: "team_a" | "team_b";
  toss_decision: "bat" | "bowl";
}

interface TeamOption {
  id: string;
  name: string;
  short_code: string;
  player_count?: number;
}

const CREATE_NEW_VALUE = "__CREATE_NEW__";

interface Props {
  session: AuthSession | null;
  onRequireAuth: () => void;
}

export function MatchFormPage({ session, onRequireAuth }: Props) {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const isEdit = Boolean(id);
  const tenantSlug = session?.tenant_slug || DEFAULT_TENANT_SLUG;

  const [teams, setTeams] = useState<TeamOption[]>([]);
  const [teamAMode, setTeamAMode] = useState<"select" | "new">("select");
  const [teamBMode, setTeamBMode] = useState<"select" | "new">("select");
  const [teamA, setTeamA] = useState("");
  const [teamB, setTeamB] = useState("");
  const [venue, setVenue] = useState("");
  const [format, setFormat] = useState("T20");
  const [overs, setOvers] = useState("20");
  const [ballsPerOver, setBallsPerOver] = useState("6");
  const [players, setPlayers] = useState("11");
  const [allowConsecutive, setAllowConsecutive] = useState(false);
  const [freeHit, setFreeHit] = useState(true);
  const [tossWinner, setTossWinner] = useState<"team_a" | "team_b">("team_a");
  const [tossDecision, setTossDecision] = useState<"bat" | "bowl">("bat");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!session) return;
    apiRequest<TeamOption[]>("/teams", {}, session.access_token)
      .then((list) => {
        setTeams(list);
        if (list.length === 0) {
          setTeamAMode("new");
          setTeamBMode("new");
        }
      })
      .catch(() => {
        setTeamAMode("new");
        setTeamBMode("new");
      });
  }, [session]);

  useEffect(() => {
    if (!isEdit || !id) return;
    apiRequest<MatchDetail>(`/scoring/public/${tenantSlug}/matches/${id}`)
      .then((m) => {
        setTeamA(m.team_a_name);
        setTeamB(m.team_b_name);
        setVenue(m.venue_name || "");
        setFormat(m.match_format);
        setOvers(String(m.overs_per_innings));
        setBallsPerOver(String(m.balls_per_over));
        setPlayers(String(m.players_per_side));
        setAllowConsecutive(m.allow_consecutive_overs);
        setFreeHit(m.free_hit_on_no_ball);
        setTossWinner(m.toss_winner);
        setTossDecision(m.toss_decision);
      })
      .catch((e) => setErr(e instanceof Error ? e.message : "Failed to load match"));
  }, [isEdit, id, tenantSlug]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!session) return onRequireAuth();
    setErr(null);
    setFieldErrors({});

    const { data, fieldErrors: nextErrors } = validateForm(createMatchSchema, {
      team_a_name: teamA,
      team_b_name: teamB,
      venue_name: venue,
      match_format: format,
      overs_per_innings: overs,
      balls_per_over: ballsPerOver,
      players_per_side: players,
      allow_consecutive_overs: allowConsecutive,
      free_hit_on_no_ball: freeHit,
      toss_winner: tossWinner,
      toss_decision: tossDecision,
    });
    if (!data) {
      setFieldErrors(nextErrors);
      return;
    }
    if (data.team_a_name.trim().toLowerCase() === data.team_b_name.trim().toLowerCase()) {
      setFieldErrors({ team_b_name: "Team B must be different from Team A" });
      return;
    }

    try {
      if (isEdit && id) {
        await apiRequest(`/scoring/matches/${id}`, { method: "PUT", body: JSON.stringify(data) }, session.access_token);
        navigate("/matches");
      } else {
        const res = await apiRequest<{ id: string }>(
          "/scoring/matches",
          { method: "POST", body: JSON.stringify(data) },
          session.access_token
        );
        navigate(`/live?match=${res.id}`);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to save match");
    }
  };

  if (!session) {
    return (
      <div className="card">
        <h3>{isEdit ? "Edit Match" : "New Match"}</h3>
        <button type="button" className="pad-btn primary" onClick={onRequireAuth}>
          Sign In
        </button>
      </div>
    );
  }

  return (
    <section className="card">
      <div className="row-between" style={{ marginBottom: 14 }}>
        <h3 style={{ margin: 0 }}>{isEdit ? "Edit Match" : "Create New Match"}</h3>
        <button type="button" className="pad-btn" onClick={() => navigate("/matches")}>
          ← Back to Matches
        </button>
      </div>

      {err && <div className="alert error">{err}</div>}

      <form noValidate onSubmit={handleSubmit} className="form-grid">
        <div className="grid-2">
          <div className="field">
            <div className="row-between">
              <span>Team A *</span>
              {teams.length > 0 && teamAMode === "new" && (
                <button
                  type="button"
                  className="ball-edit-btn"
                  style={{ fontSize: "0.72rem", padding: "2px 8px" }}
                  onClick={() => {
                    setTeamAMode("select");
                    setTeamA("");
                  }}
                >
                  Choose existing
                </button>
              )}
            </div>
            {teams.length > 0 && teamAMode === "select" ? (
              <SearchableSelect
                className={fieldErrors.team_a_name ? "input-error" : ""}
                value={teamA}
                placeholder="Select Team A"
                searchPlaceholder="Search teams..."
                options={[
                  ...teams
                    .filter((t) => t.name.toLowerCase() !== teamB.trim().toLowerCase())
                    .map((t) => ({
                      value: t.name,
                      label: t.name,
                      sublabel:
                        typeof t.player_count === "number" ? `${t.player_count} players` : undefined,
                    })),
                  { value: CREATE_NEW_VALUE, label: "+ Create new team…" },
                ]}
                onChange={(val) => {
                  if (val === CREATE_NEW_VALUE) {
                    setTeamAMode("new");
                    setTeamA("");
                  } else {
                    setTeamA(val);
                  }
                }}
              />
            ) : (
              <input
                className={fieldErrors.team_a_name ? "input-error" : ""}
                placeholder="Enter new Team A name"
                value={teamA}
                onChange={(e) => setTeamA(e.target.value)}
              />
            )}
            {fieldErrors.team_a_name && <span className="field-error">{fieldErrors.team_a_name}</span>}
          </div>

          <div className="field">
            <div className="row-between">
              <span>Team B *</span>
              {teams.length > 0 && teamBMode === "new" && (
                <button
                  type="button"
                  className="ball-edit-btn"
                  style={{ fontSize: "0.72rem", padding: "2px 8px" }}
                  onClick={() => {
                    setTeamBMode("select");
                    setTeamB("");
                  }}
                >
                  Choose existing
                </button>
              )}
            </div>
            {teams.length > 0 && teamBMode === "select" ? (
              <SearchableSelect
                className={fieldErrors.team_b_name ? "input-error" : ""}
                value={teamB}
                placeholder="Select Team B"
                searchPlaceholder="Search teams..."
                options={[
                  ...teams
                    .filter((t) => t.name.toLowerCase() !== teamA.trim().toLowerCase())
                    .map((t) => ({
                      value: t.name,
                      label: t.name,
                      sublabel:
                        typeof t.player_count === "number" ? `${t.player_count} players` : undefined,
                    })),
                  { value: CREATE_NEW_VALUE, label: "+ Create new team…" },
                ]}
                onChange={(val) => {
                  if (val === CREATE_NEW_VALUE) {
                    setTeamBMode("new");
                    setTeamB("");
                  } else {
                    setTeamB(val);
                  }
                }}
              />
            ) : (
              <input
                className={fieldErrors.team_b_name ? "input-error" : ""}
                placeholder="Enter new Team B name"
                value={teamB}
                onChange={(e) => setTeamB(e.target.value)}
              />
            )}
            {fieldErrors.team_b_name && <span className="field-error">{fieldErrors.team_b_name}</span>}
          </div>
        </div>

        <div className="grid-2">
          <label className="field">
            <span>Venue (optional)</span>
            <input value={venue} onChange={(e) => setVenue(e.target.value)} placeholder="Ground name" />
          </label>
          <label className="field">
            <span>Format Preset</span>
            <select
              value={format}
              onChange={(e) => {
                const f = e.target.value;
                setFormat(f);
                const p = FORMAT_PRESETS[f];
                if (p) {
                  setOvers(String(p.overs));
                  setBallsPerOver(String(p.balls));
                  setPlayers(String(p.players));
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
        </div>

        <div className="grid-4">
          <label className="field">
            <span>Overs / Innings *</span>
            <input
              type="text"
              inputMode="numeric"
              className={fieldErrors.overs_per_innings ? "input-error" : ""}
              value={overs}
              onChange={(e) => setOvers(e.target.value)}
            />
            {fieldErrors.overs_per_innings && (
              <span className="field-error">{fieldErrors.overs_per_innings}</span>
            )}
          </label>
          <label className="field">
            <span>Balls / Over *</span>
            <input
              type="text"
              inputMode="numeric"
              className={fieldErrors.balls_per_over ? "input-error" : ""}
              value={ballsPerOver}
              onChange={(e) => setBallsPerOver(e.target.value)}
            />
            {fieldErrors.balls_per_over && (
              <span className="field-error">{fieldErrors.balls_per_over}</span>
            )}
          </label>
          <label className="field">
            <span>Players / Side *</span>
            <input
              type="text"
              inputMode="numeric"
              className={fieldErrors.players_per_side ? "input-error" : ""}
              value={players}
              onChange={(e) => setPlayers(e.target.value)}
            />
            {fieldErrors.players_per_side && (
              <span className="field-error">{fieldErrors.players_per_side}</span>
            )}
          </label>
          <label className="field">
            <span>Toss Decision</span>
            <select value={tossDecision} onChange={(e) => setTossDecision(e.target.value as "bat" | "bowl")}>
              <option value="bat">Bat First</option>
              <option value="bowl">Bowl First</option>
            </select>
          </label>
        </div>

        <div className="grid-2">
          <label className="field">
            <span>Toss Winner</span>
            <select value={tossWinner} onChange={(e) => setTossWinner(e.target.value as "team_a" | "team_b")}>
              <option value="team_a">{teamA || "Team A"}</option>
              <option value="team_b">{teamB || "Team B"}</option>
            </select>
          </label>
          <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", gap: 8 }}>
            <label className="checkbox-row">
              <input type="checkbox" checked={freeHit} onChange={(e) => setFreeHit(e.target.checked)} />
              Free Hit after No Ball
            </label>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={allowConsecutive}
                onChange={(e) => setAllowConsecutive(e.target.checked)}
              />
              Allow consecutive overs by same bowler
            </label>
          </div>
        </div>

        <div style={{ display: "flex", gap: 8 }}>
          <button type="submit" className="pad-btn primary">
            {isEdit ? "Save Changes" : "Create & Start Scoring"}
          </button>
          <button type="button" className="pad-btn" onClick={() => navigate("/matches")}>
            Cancel
          </button>
        </div>
      </form>
    </section>
  );
}

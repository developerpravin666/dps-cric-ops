import { useCallback, useEffect, useState, type FormEvent } from "react";
import { apiRequest, DEFAULT_TENANT_SLUG, formatNRR, type AuthSession } from "../lib/api";
import { addTeamSchema, createTournamentSchema, parseOrThrow } from "../lib/schemas";
import { ConfirmDialog } from "./ConfirmDialog";

interface TournamentItem {
  id: string;
  name: string;
  format: string;
  match_format: string;
  overs_per_innings: number;
  balls_per_over: number;
  players_per_side: number;
  status: string;
}

interface TeamItem {
  id: string;
  name: string;
  short_code: string;
}

interface StandingRow {
  team_id: string;
  team_name: string;
  played: number;
  won: number;
  lost: number;
  tied: number;
  no_result: number;
  points: number;
  runs_scored: number;
  runs_conceded: number;
  nrr: number;
}

interface Props {
  session: AuthSession | null;
  onRequireAuth: () => void;
}

export function TournamentHubPage({ session, onRequireAuth }: Props) {
  const tenantSlug = session?.tenant_slug || DEFAULT_TENANT_SLUG;
  const isAdmin = Boolean(session && ["platform_admin", "tenant_owner", "tenant_admin"].includes(session.role));

  const [tournaments, setTournaments] = useState<TournamentItem[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [teams, setTeams] = useState<TeamItem[]>([]);
  const [standings, setStandings] = useState<StandingRow[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const [tName, setTName] = useState("");
  const [tFormat, setTFormat] = useState("round_robin");
  const [tOvers, setTOvers] = useState(20);
  const [newTeamName, setNewTeamName] = useState("");
  const [newTeamCode, setNewTeamCode] = useState("");
  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => void;
  } | null>(null);

  const loadTournaments = useCallback(async () => {
    try {
      const list = await apiRequest<TournamentItem[]>(`/tournaments/public/${tenantSlug}`);
      setTournaments(list);
      if (list.length > 0 && !selectedId) setSelectedId(list[0].id);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to load tournaments");
    }
  }, [tenantSlug, selectedId]);

  const loadTeams = useCallback(async () => {
    if (!selectedId) return;
    try {
      const list = await apiRequest<TeamItem[]>(
        `/tournaments/public/${tenantSlug}/${selectedId}/teams`
      );
      setTeams(list);
    } catch {
      // ignore
    }
  }, [tenantSlug, selectedId]);

  useEffect(() => {
    void loadTournaments();
  }, [loadTournaments]);

  useEffect(() => {
    void loadTeams();
  }, [loadTeams]);

  const handleCreateTournament = async (e: FormEvent) => {
    e.preventDefault();
    if (!session) return onRequireAuth();
    setErr(null);
    try {
      const validated = parseOrThrow(createTournamentSchema, {
        name: tName,
        format: tFormat,
        match_format: tOvers === 6 ? "BOX_6" : "T20",
        overs_per_innings: tOvers,
        balls_per_over: 6,
        players_per_side: 11,
      });
      const res = await apiRequest<{ id: string }>(
        "/tournaments",
        {
          method: "POST",
          body: JSON.stringify(validated),
        },
        session.access_token
      );
      setTName("");
      setMsg("Tournament created!");
      await loadTournaments();
      setSelectedId(res.id);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to create tournament");
    }
  };

  const handleAddTeam = async (e: FormEvent) => {
    e.preventDefault();
    if (!session || !selectedId) return onRequireAuth();
    setErr(null);
    try {
      const validated = parseOrThrow(addTeamSchema, { name: newTeamName, short_code: newTeamCode });
      await apiRequest(
        `/tournaments/${selectedId}/teams`,
        {
          method: "POST",
          body: JSON.stringify(validated),
        },
        session.access_token
      );
      setNewTeamName("");
      setNewTeamCode("");
      setMsg("Team added!");
      await loadTeams();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to add team");
    }
  };

  const handleGenerateFixtures = async () => {
    if (!session || !selectedId) return onRequireAuth();
    setErr(null);
    try {
      const res = await apiRequest<{ created: number }>(
        `/tournaments/${selectedId}/fixtures/generate`,
        { method: "POST" },
        session.access_token
      );
      setMsg(`Generated ${res.created} matches! Open Live Scorecard to start scoring them.`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not generate fixtures");
    }
  };

  const handleCalcSampleNRR = async () => {
    if (teams.length < 2) return;
    try {
      const payload = teams.map((tm, idx) => ({
        team_id: tm.id,
        team_name: tm.name,
        runs_scored: 170 - idx * 18,
        legal_balls_faced: 120,
        all_out: idx >= 2,
        runs_conceded: 130 + idx * 15,
        legal_balls_bowled: 120,
        opponent_all_out: idx === 0,
        outcome: idx % 2 === 0 ? "WIN" : "LOSS",
        wickets_taken: 8 - idx,
      }));
      const rows = await apiRequest<StandingRow[]>(
        "/tournaments/standings/calculate?overs_per_innings=20&balls_per_over=6",
        { method: "POST", body: JSON.stringify(payload) }
      );
      setStandings(rows);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "NRR calculation failed");
    }
  };

  return (
    <section>
      {err && <div className="alert error">{err}</div>}
      {msg && <div className="alert success">{msg}</div>}

      <div className="card table-wrap">
        <div className="row-between">
          <h2>Tournaments & NRR Engine ({tournaments.length})</h2>
          <select value={selectedId} onChange={(e) => setSelectedId(e.target.value)}>
            {tournaments.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.format} • {t.overs_per_innings} ov)
              </option>
            ))}
          </select>
        </div>

        <table style={{ marginTop: 12 }}>
          <thead>
            <tr>
              <th>Name</th>
              <th>Format</th>
              <th>Overs</th>
              <th>Status</th>
              {isAdmin && <th>Actions</th>}
            </tr>
          </thead>
          <tbody>
            {tournaments.map((t) => (
              <tr key={t.id}>
                <td><strong>{t.name}</strong></td>
                <td>{t.format}</td>
                <td>{t.overs_per_innings}</td>
                <td>{t.status}</td>
                {isAdmin && (
                  <td style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="ball-edit-btn"
                      onClick={() => {
                        if (!session) return;
                        const run = async () => {
                          await apiRequest(
                            `/tournaments/${t.id}`,
                            {
                              method: "PUT",
                              body: JSON.stringify({
                                name: t.name,
                                status: t.status === "ACTIVE" ? "INACTIVE" : "ACTIVE",
                              }),
                            },
                            session.access_token
                          );
                          await loadTournaments();
                        };
                        if (t.status === "ACTIVE") {
                          setConfirmState({
                            title: "Deactivate Tournament?",
                            message: `Deactivate tournament "${t.name}"?`,
                            confirmLabel: "Deactivate",
                            onConfirm: () => {
                              setConfirmState(null);
                              void run();
                            },
                          });
                        } else {
                          void run();
                        }
                      }}
                    >
                      {t.status === "ACTIVE" ? "Deactivate" : "Activate"}
                    </button>
                    <button
                      type="button"
                      className="ball-edit-btn"
                      style={{ color: "#fca5a5" }}
                      onClick={() => {
                        if (!session) return;
                        setConfirmState({
                          title: "Delete Tournament?",
                          message: `Permanently delete tournament "${t.name}" and its teams?`,
                          confirmLabel: "Delete",
                          onConfirm: () => {
                            setConfirmState(null);
                            void (async () => {
                              await apiRequest(`/tournaments/${t.id}`, { method: "DELETE" }, session.access_token);
                              if (selectedId === t.id) setSelectedId("");
                              await loadTournaments();
                            })();
                          },
                        });
                      }}
                    >
                      Delete
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>

        <div className="pad-row">
          {teams.map((tm) => (
            <span key={tm.id} className="role-pill" style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
              {tm.name} ({tm.short_code})
              {isAdmin && (
                <button
                  type="button"
                  style={{ background: "none", border: "none", color: "#fca5a5", cursor: "pointer", padding: 0 }}
                  onClick={() => {
                    if (!session || !selectedId) return;
                    setConfirmState({
                      title: "Remove Team?",
                      message: `Remove team "${tm.name}" from this tournament?`,
                      confirmLabel: "Remove",
                      onConfirm: () => {
                        setConfirmState(null);
                        void (async () => {
                          await apiRequest(
                            `/tournaments/${selectedId}/teams/${tm.id}`,
                            { method: "DELETE" },
                            session.access_token
                          );
                          await loadTeams();
                        })();
                      },
                    });
                  }}
                >
                  ✕
                </button>
              )}
            </span>
          ))}
        </div>

        <div className="pad-row">
          {isAdmin && (
            <button type="button" className="pad-btn primary" onClick={() => void handleGenerateFixtures()}>
              Generate Fixtures into Matches
            </button>
          )}
          <button type="button" className="pad-btn" onClick={() => void handleCalcSampleNRR()}>
            Calculate Live ICC NRR Standings
          </button>
        </div>
      </div>

      {standings.length > 0 && (
        <div className="card table-wrap">
          <h3>Standings Table</h3>
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Team</th>
                <th>P</th>
                <th>W</th>
                <th>L</th>
                <th>PTS</th>
                <th>NRR</th>
              </tr>
            </thead>
            <tbody>
              {standings.map((row, idx) => (
                <tr key={row.team_id}>
                  <td>{idx + 1}</td>
                  <td><strong>{row.team_name}</strong></td>
                  <td>{row.played}</td>
                  <td>{row.won}</td>
                  <td>{row.lost}</td>
                  <td><strong>{row.points}</strong></td>
                  <td style={{ color: row.nrr >= 0 ? "var(--accent)" : "var(--danger)" }}>
                    {formatNRR(row.nrr)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {isAdmin && (
        <div className="grid-2">
          <div className="card">
            <h3>Create Tournament</h3>
            <form noValidate onSubmit={handleCreateTournament} className="form-grid">
              <input
                placeholder="Tournament name"
                value={tName}
                onChange={(e) => setTName(e.target.value)}
              />
              <div className="grid-2">
                <select value={tFormat} onChange={(e) => setTFormat(e.target.value)}>
                  <option value="round_robin">Round Robin</option>
                  <option value="knockout">Knockout</option>
                  <option value="hybrid">Hybrid</option>
                </select>
                <input
                  type="text"
                  inputMode="numeric"
                  value={tOvers}
                  onChange={(e) => setTOvers(Number(e.target.value))}
                />
              </div>
              <button type="submit" className="pad-btn primary">
                Create Tournament
              </button>
            </form>
          </div>

          <div className="card">
            <h3>Add Team to Selected Tournament</h3>
            <form noValidate onSubmit={handleAddTeam} className="form-grid">
              <input
                placeholder="Team name"
                value={newTeamName}
                onChange={(e) => setNewTeamName(e.target.value)}
              />
              <input
                placeholder="Short code (e.g. CSK)"
                value={newTeamCode}
                onChange={(e) => setNewTeamCode(e.target.value)}
              />
              <button type="submit" className="pad-btn primary">
                Add Team
              </button>
            </form>
          </div>
        </div>
      )}
      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title || ""}
        message={confirmState?.message || ""}
        confirmLabel={confirmState?.confirmLabel || "Confirm"}
        onConfirm={() => confirmState?.onConfirm()}
        onCancel={() => setConfirmState(null)}
      />
    </section>
  );
}

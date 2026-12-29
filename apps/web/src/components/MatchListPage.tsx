import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { apiRequest, DEFAULT_TENANT_SLUG, type AuthSession } from "../lib/api";
import { ConfirmDialog } from "./ConfirmDialog";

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
  scheduled_at?: string | null;
}

function formatMatchDate(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" });
}

interface Props {
  session: AuthSession | null;
  onRequireAuth: () => void;
}

export function MatchListPage({ session, onRequireAuth }: Props) {
  const navigate = useNavigate();
  const tenantSlug = session?.tenant_slug || DEFAULT_TENANT_SLUG;
  const canScore = Boolean(
    session && ["platform_admin", "tenant_owner", "tenant_admin", "scorer", "umpire"].includes(session.role)
  );
  const isAdmin = Boolean(
    session && ["platform_admin", "tenant_owner", "tenant_admin"].includes(session.role)
  );

  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MatchSummary | null>(null);

  const loadMatches = useCallback(async () => {
    try {
      const list = await apiRequest<MatchSummary[]>(`/scoring/public/${tenantSlug}/matches`);
      setMatches(list);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to load matches");
    }
  }, [tenantSlug]);

  useEffect(() => {
    void loadMatches();
  }, [loadMatches]);

  const confirmDelete = async () => {
    if (!session || !deleteTarget) return;
    setErr(null);
    try {
      await apiRequest(`/scoring/matches/${deleteTarget.id}`, { method: "DELETE" }, session.access_token);
      setMsg(`Deleted match ${deleteTarget.team_a_name} vs ${deleteTarget.team_b_name}.`);
      setDeleteTarget(null);
      await loadMatches();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to delete match");
      setDeleteTarget(null);
    }
  };

  return (
    <section>
      {err && <div className="alert error">{err}</div>}
      {msg && <div className="alert success">{msg}</div>}

      <div className="card table-wrap">
        <div className="row-between" style={{ marginBottom: 14 }}>
          <h3 style={{ margin: 0 }}>Matches ({matches.length})</h3>
          <button
            type="button"
            className="pad-btn primary"
            onClick={() => (canScore ? navigate("/matches/new") : onRequireAuth())}
          >
            + New Match
          </button>
        </div>

        {matches.length === 0 ? (
          <p style={{ color: "var(--muted)", margin: 0 }}>
            No matches created yet. Click <strong>+ New Match</strong> to start one.
          </p>
        ) : (
          <table className="compact-table">
            <thead>
              <tr>
                <th>Match</th>
                <th>Date</th>
                <th>Venue</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {matches.map((m) => (
                <tr key={m.id}>
                  <td>
                    <strong>
                      {m.team_a_name} vs {m.team_b_name}
                    </strong>
                    <div className="cell-sub">
                      {m.match_format} • {m.overs_per_innings} ov
                      {m.result_text ? (
                        <span style={{ color: "var(--accent)", marginLeft: 6 }}>
                          • {m.result_text}
                        </span>
                      ) : null}
                    </div>
                  </td>
                  <td>{formatMatchDate(m.scheduled_at)}</td>
                  <td style={{ color: "var(--muted)" }}>{m.venue_name || "—"}</td>
                  <td>
                    <span className="role-pill">{m.status}</span>
                  </td>
                  <td>
                    <div className="action-icons">
                      <button
                        type="button"
                        className="icon-action-btn"
                        title="View Match Details"
                        aria-label="View Match Details"
                        onClick={() => navigate(`/matches/${m.id}/details`)}
                      >
                        👁
                      </button>
                      <button
                        type="button"
                        className="icon-action-btn live"
                        title="Open Live Scorer"
                        aria-label="Open Live Scorer"
                        onClick={() => navigate(`/live?match=${m.id}`)}
                      >
                        🏏
                      </button>
                      {canScore && m.status !== "COMPLETED" && (
                        <button
                          type="button"
                          className="icon-action-btn"
                          title="Edit Match"
                          aria-label="Edit Match"
                          onClick={() => navigate(`/matches/${m.id}/edit`)}
                        >
                          ✏️
                        </button>
                      )}
                      {isAdmin && (
                        <button
                          type="button"
                          className="icon-action-btn danger"
                          title="Delete Match"
                          aria-label="Delete Match"
                          onClick={() => setDeleteTarget(m)}
                        >
                          🗑️
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Match?"
        message={`Are you sure you want to permanently delete "${deleteTarget?.team_a_name} vs ${deleteTarget?.team_b_name}" and all its ball events?`}
        confirmLabel="Delete Match"
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  );
}

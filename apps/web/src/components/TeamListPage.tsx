import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { apiRequest, DEFAULT_TENANT_SLUG, type AuthSession } from "../lib/api";
import { ConfirmDialog } from "./ConfirmDialog";
import { SearchableSelect } from "./SearchableSelect";

export interface TeamItem {
  id: string;
  tournament_id: string;
  tournament_name?: string | null;
  name: string;
  short_code: string;
  player_count: number;
}

interface TournamentOption {
  id: string;
  name: string;
}

interface Props {
  session: AuthSession | null;
  onRequireAuth: () => void;
}

export function TeamListPage({ session, onRequireAuth }: Props) {
  const navigate = useNavigate();
  const tenantSlug = session?.tenant_slug || DEFAULT_TENANT_SLUG;
  const canEdit = Boolean(
    session && ["platform_admin", "tenant_owner", "tenant_admin", "scorer"].includes(session.role)
  );
  const isAdmin = Boolean(
    session && ["platform_admin", "tenant_owner", "tenant_admin"].includes(session.role)
  );

  const [teams, setTeams] = useState<TeamItem[]>([]);
  const [tournaments, setTournaments] = useState<TournamentOption[]>([]);
  const [tournamentFilter, setTournamentFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TeamItem | null>(null);

  useEffect(() => {
    apiRequest<TournamentOption[]>(`/tournaments/public/${tenantSlug}`)
      .then((list) => setTournaments(list))
      .catch(() => {});
  }, [tenantSlug]);

  const loadTeams = useCallback(async () => {
    if (!session) return;
    try {
      const params = new URLSearchParams();
      if (tournamentFilter !== "all") params.set("tournament_id", tournamentFilter);
      if (search.trim()) params.set("search", search.trim());
      const q = params.toString() ? `?${params.toString()}` : "";
      const list = await apiRequest<TeamItem[]>(`/teams${q}`, {}, session.access_token);
      setTeams(list);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to load teams");
    }
  }, [session, tournamentFilter, search]);

  useEffect(() => {
    void loadTeams();
  }, [loadTeams]);

  const confirmDelete = async () => {
    if (!session || !deleteTarget) return;
    setErr(null);
    try {
      await apiRequest(`/teams/${deleteTarget.id}`, { method: "DELETE" }, session.access_token);
      setMsg(`Deleted team "${deleteTarget.name}".`);
      setDeleteTarget(null);
      await loadTeams();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to delete team");
      setDeleteTarget(null);
    }
  };

  if (!session) {
    return (
      <div className="card">
        <h3>Teams</h3>
        <p style={{ color: "var(--muted)" }}>Sign in to view and manage teams.</p>
        <button type="button" className="pad-btn primary" onClick={onRequireAuth}>
          Sign In
        </button>
      </div>
    );
  }

  return (
    <section>
      {err && <div className="alert error">{err}</div>}
      {msg && <div className="alert success">{msg}</div>}

      <div className="card">
        <div className="row-between" style={{ marginBottom: 14 }}>
          <h3 style={{ margin: 0 }}>Teams ({teams.length})</h3>
          {canEdit && (
            <button
              type="button"
              className="pad-btn primary"
              onClick={() => navigate("/teams/new")}
            >
              + Add Team
            </button>
          )}
        </div>

        <div className="grid-2">
          <label className="field">
            <span>Tournament</span>
            <SearchableSelect
              value={tournamentFilter}
              onChange={setTournamentFilter}
              placeholder="All Tournaments"
              searchPlaceholder="Search tournaments..."
              options={[
                { value: "all", label: "All Tournaments" },
                ...tournaments.map((t) => ({ value: t.id, label: t.name })),
              ]}
            />
          </label>
          <label className="field">
            <span>Search</span>
            <input
              placeholder="Search team name or code..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
        </div>
      </div>

      <div className="card table-wrap">
        {teams.length === 0 ? (
          <p style={{ color: "var(--muted)", margin: 0 }}>
            No teams yet. Click <strong>+ Add Team</strong> to create one.
          </p>
        ) : (
          <table className="compact-table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Team</th>
                <th>Players</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {teams.map((t) => (
                <tr key={t.id}>
                  <td>
                    <span className="role-pill">{t.short_code}</span>
                  </td>
                  <td>
                    <strong>{t.name}</strong>
                    <div className="cell-sub">{t.tournament_name || "General"}</div>
                  </td>
                  <td><strong>{t.player_count}</strong></td>
                  <td>
                    <div className="action-icons">
                      <button
                        type="button"
                        className="icon-action-btn"
                        title="View Players"
                        aria-label="View Players"
                        onClick={() => navigate(`/players`)}
                      >
                        👥
                      </button>
                      {canEdit && (
                        <button
                          type="button"
                          className="icon-action-btn"
                          title="Edit Team"
                          aria-label="Edit Team"
                          onClick={() => navigate(`/teams/${t.id}/edit`)}
                        >
                          ✏️
                        </button>
                      )}
                      {isAdmin && (
                        <button
                          type="button"
                          className="icon-action-btn danger"
                          title="Delete Team"
                          aria-label="Delete Team"
                          onClick={() => setDeleteTarget(t)}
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
        title="Delete Team?"
        message={`Are you sure you want to delete "${deleteTarget?.name}"? Assigned players will be marked Unassigned.`}
        confirmLabel="Delete Team"
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  );
}

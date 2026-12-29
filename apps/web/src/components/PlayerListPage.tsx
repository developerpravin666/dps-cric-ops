import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { apiRequest, type AuthSession } from "../lib/api";
import { ConfirmDialog } from "./ConfirmDialog";
import { SearchableSelect } from "./SearchableSelect";

export type PlayerRole = "batter" | "bowler" | "all_rounder" | "wicket_keeper";

export interface PlayerItem {
  id: string;
  team_id?: string | null;
  team_name?: string | null;
  full_name: string;
  nickname?: string | null;
  jersey_number?: number | null;
  role: PlayerRole;
}

export const ROLE_META: Record<PlayerRole, { short: string; label: string; icon: string }> = {
  batter: { short: "BAT", label: "Batter", icon: "🏏" },
  bowler: { short: "BOWL", label: "Bowler", icon: "🎯" },
  all_rounder: { short: "AR", label: "All-Rounder", icon: "⚡" },
  wicket_keeper: { short: "WK", label: "Wicket Keeper", icon: "🧤" },
};

interface Props {
  session: AuthSession | null;
  onRequireAuth: () => void;
}

export function PlayerListPage({ session, onRequireAuth }: Props) {
  const navigate = useNavigate();
  const canEdit = Boolean(
    session && ["platform_admin", "tenant_owner", "tenant_admin", "scorer", "umpire"].includes(session.role)
  );

  const [players, setPlayers] = useState<PlayerItem[]>([]);
  const [teams, setTeams] = useState<{ id: string; name: string }[]>([]);
  const [teamFilter, setTeamFilter] = useState<string>("all");
  const [roleFilter, setRoleFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PlayerItem | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkTeamId, setBulkTeamId] = useState<string>("");

  useEffect(() => {
    if (!session) return;
    apiRequest<{ id: string; name: string }[]>("/players/teams", {}, session.access_token)
      .then((list) => setTeams(list))
      .catch(() => {});
  }, [session]);

  const loadPlayers = useCallback(async () => {
    if (!session) return;
    try {
      const params = new URLSearchParams();
      if (roleFilter !== "all") params.set("role", roleFilter);
      if (teamFilter !== "all") params.set("team_id", teamFilter);
      if (search.trim()) params.set("search", search.trim());
      const q = params.toString() ? `?${params.toString()}` : "";
      const list = await apiRequest<PlayerItem[]>(`/players${q}`, {}, session.access_token);
      setPlayers(list);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to load players");
    }
  }, [session, roleFilter, teamFilter, search]);

  useEffect(() => {
    void loadPlayers();
  }, [loadPlayers]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === players.length && players.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(players.map((p) => p.id)));
    }
  };

  const handleBulkAssignTeam = async () => {
    if (!session || selectedIds.size === 0) return;
    setErr(null);
    setMsg(null);
    try {
      const res = await apiRequest<{ updated_count: number }>(
        "/players/assign-team",
        {
          method: "POST",
          body: JSON.stringify({
            team_id: bulkTeamId || null,
            player_ids: Array.from(selectedIds),
          }),
        },
        session.access_token
      );
      const targetName = bulkTeamId
        ? teams.find((t) => t.id === bulkTeamId)?.name || "team"
        : "Unassigned";
      setMsg(`Assigned ${res.updated_count} player(s) to ${targetName}.`);
      setSelectedIds(new Set());
      await loadPlayers();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to assign players to team");
    }
  };

  const confirmDelete = async () => {
    if (!session || !deleteTarget) return;
    setErr(null);
    try {
      await apiRequest(`/players/${deleteTarget.id}`, { method: "DELETE" }, session.access_token);
      setMsg(`Deleted player "${deleteTarget.full_name}".`);
      setDeleteTarget(null);
      await loadPlayers();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to delete player");
      setDeleteTarget(null);
    }
  };

  if (!session) {
    return (
      <div className="card">
        <h3>Players Roster</h3>
        <p style={{ color: "var(--muted)" }}>Sign in to manage players, roles, and bulk imports.</p>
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
          <h3 style={{ margin: 0 }}>Players ({players.length})</h3>
          {canEdit && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                className="pad-btn"
                onClick={() => navigate("/players/import")}
              >
                ⬆ Import Players
              </button>
              <button
                type="button"
                className="pad-btn primary"
                onClick={() => navigate("/players/new")}
              >
                + Add Player
              </button>
            </div>
          )}
        </div>

        <div className="row-between">
          <div className="nav-tabs">
            {(["all", "batter", "bowler", "all_rounder", "wicket_keeper"] as const).map((r) => (
              <button
                key={r}
                type="button"
                className={`tab-btn ${roleFilter === r ? "active" : ""}`}
                onClick={() => setRoleFilter(r)}
              >
                {r === "all" ? "ALL" : `${ROLE_META[r].icon} ${ROLE_META[r].short}`}
              </button>
            ))}
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <SearchableSelect
              value={teamFilter}
              onChange={setTeamFilter}
              placeholder="All Teams"
              searchPlaceholder="Search teams..."
              minWidth={170}
              options={[
                { value: "all", label: "All Teams" },
                { value: "unassigned", label: "Unassigned" },
                ...teams.map((t) => ({ value: t.id, label: t.name })),
              ]}
            />
            <input
              placeholder="Search player name..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ minWidth: 200 }}
            />
          </div>
        </div>
      </div>

      {canEdit && selectedIds.size > 0 && (
        <div
          className="card row-between"
          style={{ borderColor: "var(--accent-2)", padding: "12px 16px" }}
        >
          <strong>{selectedIds.size} player(s) selected</strong>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <SearchableSelect
              value={bulkTeamId}
              onChange={setBulkTeamId}
              placeholder="Unassigned"
              searchPlaceholder="Search teams..."
              minWidth={170}
              options={[
                { value: "", label: "Unassigned" },
                ...teams.map((t) => ({ value: t.id, label: t.name })),
              ]}
            />
            <button
              type="button"
              className="pad-btn primary"
              onClick={() => void handleBulkAssignTeam()}
            >
              Assign to Team
            </button>
            <button
              type="button"
              className="pad-btn"
              onClick={() => setSelectedIds(new Set())}
            >
              Clear
            </button>
          </div>
        </div>
      )}

      <div className="card table-wrap">
        {players.length === 0 ? (
          <p style={{ color: "var(--muted)", margin: 0 }}>
            No players yet. Click <strong>+ Add Player</strong> or <strong>⬆ Import Players</strong>.
          </p>
        ) : (
          <table className="compact-table">
            <thead>
              <tr>
                {canEdit && (
                  <th style={{ width: 38 }}>
                    <input
                      type="checkbox"
                      aria-label="Select all players"
                      checked={players.length > 0 && selectedIds.size === players.length}
                      onChange={toggleSelectAll}
                    />
                  </th>
                )}
                <th>#</th>
                <th>Player Name</th>
                <th>Team</th>
                <th>Role</th>
                {canEdit && <th>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {players.map((p) => {
                const meta = ROLE_META[p.role] || ROLE_META.all_rounder;
                return (
                  <tr key={p.id}>
                    {canEdit && (
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Select ${p.full_name}`}
                          checked={selectedIds.has(p.id)}
                          onChange={() => toggleSelect(p.id)}
                        />
                      </td>
                    )}
                    <td>{p.jersey_number ?? "—"}</td>
                    <td>
                      <strong>{p.full_name}</strong>
                      {p.nickname && (
                        <span style={{ color: "var(--muted)", marginLeft: 8, fontSize: "0.84rem" }}>
                          &ldquo;{p.nickname}&rdquo;
                        </span>
                      )}
                    </td>
                    <td>{p.team_name || "Unassigned"}</td>
                    <td>
                      <span className="role-pill" title={meta.label}>
                        {meta.icon} {meta.short}
                      </span>
                    </td>
                    {canEdit && (
                      <td>
                        <div className="action-icons">
                          <button
                            type="button"
                            className="icon-action-btn"
                            title="Edit Player"
                            aria-label="Edit Player"
                            onClick={() => navigate(`/players/${p.id}/edit`)}
                          >
                            ✏️
                          </button>
                          <button
                            type="button"
                            className="icon-action-btn danger"
                            title="Delete Player"
                            aria-label="Delete Player"
                            onClick={() => setDeleteTarget(p)}
                          >
                            🗑️
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Player?"
        message={`Are you sure you want to delete "${deleteTarget?.full_name}" from the roster?`}
        confirmLabel="Delete Player"
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  );
}

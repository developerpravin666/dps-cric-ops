import { useEffect, useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { apiRequest, type AuthSession } from "../lib/api";
import { createPlayerSchema, validateForm } from "../lib/schemas";
import { ROLE_META, type PlayerItem, type PlayerRole } from "./PlayerListPage";
import { SearchableSelect } from "./SearchableSelect";

const ROLES: PlayerRole[] = ["batter", "bowler", "all_rounder", "wicket_keeper"];

interface Props {
  session: AuthSession | null;
  onRequireAuth: () => void;
}

export function PlayerFormPage({ session, onRequireAuth }: Props) {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const isEdit = Boolean(id);

  const [fullName, setFullName] = useState("");
  const [nickname, setNickname] = useState("");
  const [teamId, setTeamId] = useState("");
  const [teams, setTeams] = useState<{ id: string; name: string; short_code: string }[]>([]);
  const [jerseyNumber, setJerseyNumber] = useState("");
  const [role, setRole] = useState<PlayerRole>("all_rounder");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!session) return;
    apiRequest<{ id: string; name: string; short_code: string }[]>("/players/teams", {}, session.access_token)
      .then((list) => setTeams(list))
      .catch(() => { });
  }, [session]);

  useEffect(() => {
    if (!isEdit || !id || !session) return;
    apiRequest<PlayerItem>(`/players/${id}`, {}, session.access_token)
      .then((p) => {
        setFullName(p.full_name);
        setNickname(p.nickname || "");
        setTeamId(p.team_id || "");
        setJerseyNumber(p.jersey_number !== null && p.jersey_number !== undefined ? String(p.jersey_number) : "");
        setRole(p.role);
      })
      .catch((e) => setErr(e instanceof Error ? e.message : "Failed to load player"));
  }, [isEdit, id, session]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!session) return onRequireAuth();
    setErr(null);
    setFieldErrors({});

    const { data, fieldErrors: nextErrors } = validateForm(createPlayerSchema, {
      full_name: fullName,
      nickname: nickname || null,
      team_id: teamId || null,
      jersey_number: jerseyNumber,
      role,
    });
    if (!data) {
      setFieldErrors(nextErrors);
      return;
    }

    try {
      if (isEdit && id) {
        await apiRequest(`/players/${id}`, { method: "PUT", body: JSON.stringify(data) }, session.access_token);
      } else {
        await apiRequest("/players", { method: "POST", body: JSON.stringify(data) }, session.access_token);
      }
      navigate("/players");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to save player");
    }
  };

  if (!session) {
    return (
      <div className="card">
        <h3>{isEdit ? "Edit Player" : "Add Player"}</h3>
        <button type="button" className="pad-btn primary" onClick={onRequireAuth}>
          Sign In
        </button>
      </div>
    );
  }

  return (
    <section className="card" style={{ maxWidth: 620 }}>
      <div className="row-between" style={{ marginBottom: 14 }}>
        <h3 style={{ margin: 0 }}>{isEdit ? "Edit Player" : "Add Player"}</h3>
        <button type="button" className="pad-btn" onClick={() => navigate("/players")}>
          ← Back to Players
        </button>
      </div>

      {err && <div className="alert error">{err}</div>}

      <form noValidate onSubmit={handleSubmit} className="form-grid">
        <div className="grid-2">
          <label className="field">
            <span>Player Name *</span>
            <input
              className={fieldErrors.full_name ? "input-error" : ""}
              placeholder="e.g. Rohit Sharma"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
            />
            {fieldErrors.full_name && <span className="field-error">{fieldErrors.full_name}</span>}
          </label>
          <label className="field">
            <span>Cricket Nickname (optional)</span>
            <input
              className={fieldErrors.nickname ? "input-error" : ""}
              placeholder="e.g. Hitman"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
            />
            {fieldErrors.nickname && <span className="field-error">{fieldErrors.nickname}</span>}
          </label>
        </div>
        <div className="grid-2">
          <div className="field">
            <span>Team (optional)</span>
            <SearchableSelect
              value={teamId}
              onChange={setTeamId}
              placeholder="Unassigned"
              searchPlaceholder="Search teams..."
              options={[
                { value: "", label: "Unassigned" },
                ...teams.map((t) => ({
                  value: t.id,
                  label: t.name,
                  sublabel: t.short_code,
                })),
              ]}
            />
          </div>
          <label className="field">
            <span>Jersey Number (optional)</span>
            <input
              type="text"
              inputMode="numeric"
              className={fieldErrors.jersey_number ? "input-error" : ""}
              placeholder="e.g. 45"
              value={jerseyNumber}
              onChange={(e) => setJerseyNumber(e.target.value)}
            />
            {fieldErrors.jersey_number && (
              <span className="field-error">{fieldErrors.jersey_number}</span>
            )}
          </label>
        </div>

        <div className="field">
          <span>Player Role *</span>
          <div className="grid-4" style={{ marginTop: 4 }}>
            {ROLES.map((r) => {
              const meta = ROLE_META[r];
              const active = role === r;
              return (
                <button
                  key={r}
                  type="button"
                  className={`role-select-tile ${active ? "active" : ""}`}
                  onClick={() => setRole(r)}
                >
                  <span style={{ fontSize: "1.2rem" }}>{meta.icon}</span>
                  <strong>{meta.short}</strong>
                  <span style={{ fontSize: "0.72rem", color: "var(--muted)" }}>{meta.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
          <button type="submit" className="pad-btn primary">
            {isEdit ? "Update Player" : "Save Player"}
          </button>
          <button type="button" className="pad-btn" onClick={() => navigate("/players")}>
            Cancel
          </button>
        </div>
      </form>
    </section>
  );
}

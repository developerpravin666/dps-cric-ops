import { useEffect, useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { apiRequest, DEFAULT_TENANT_SLUG, type AuthSession } from "../lib/api";
import { addTeamSchema, validateForm } from "../lib/schemas";
import type { TeamItem } from "./TeamListPage";

interface TournamentOption {
  id: string;
  name: string;
}

interface Props {
  session: AuthSession | null;
  onRequireAuth: () => void;
}

export function TeamFormPage({ session, onRequireAuth }: Props) {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const isEdit = Boolean(id);
  const tenantSlug = session?.tenant_slug || DEFAULT_TENANT_SLUG;

  const [name, setName] = useState("");
  const [shortCode, setShortCode] = useState("");
  const [tournamentId, setTournamentId] = useState("");
  const [tournaments, setTournaments] = useState<TournamentOption[]>([]);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<TournamentOption[]>(`/tournaments/public/${tenantSlug}`)
      .then((list) => setTournaments(list))
      .catch(() => {});
  }, [tenantSlug]);

  useEffect(() => {
    if (!isEdit || !id || !session) return;
    apiRequest<TeamItem>(`/teams/${id}`, {}, session.access_token)
      .then((t) => {
        setName(t.name);
        setShortCode(t.short_code);
        setTournamentId(t.tournament_id);
      })
      .catch((e) => setErr(e instanceof Error ? e.message : "Failed to load team"));
  }, [isEdit, id, session]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!session) return onRequireAuth();
    setErr(null);
    setFieldErrors({});

    const { data, fieldErrors: nextErrors } = validateForm(addTeamSchema, {
      name,
      short_code: shortCode,
      tournament_id: tournamentId || null,
    });
    if (!data) {
      setFieldErrors(nextErrors);
      return;
    }

    try {
      if (isEdit && id) {
        await apiRequest(`/teams/${id}`, { method: "PUT", body: JSON.stringify(data) }, session.access_token);
      } else {
        await apiRequest("/teams", { method: "POST", body: JSON.stringify(data) }, session.access_token);
      }
      navigate("/teams");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to save team");
    }
  };

  if (!session) {
    return (
      <div className="card">
        <h3>{isEdit ? "Edit Team" : "Add Team"}</h3>
        <button type="button" className="pad-btn primary" onClick={onRequireAuth}>
          Sign In
        </button>
      </div>
    );
  }

  return (
    <section className="card" style={{ maxWidth: 560 }}>
      <div className="row-between" style={{ marginBottom: 14 }}>
        <h3 style={{ margin: 0 }}>{isEdit ? "Edit Team" : "Add Team"}</h3>
        <button type="button" className="pad-btn" onClick={() => navigate("/teams")}>
          ← Back to Teams
        </button>
      </div>

      {err && <div className="alert error">{err}</div>}

      <form noValidate onSubmit={handleSubmit} className="form-grid">
        <label className="field">
          <span>Team Name *</span>
          <input
            className={fieldErrors.name ? "input-error" : ""}
            placeholder="e.g. Royal Strikers"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          {fieldErrors.name && <span className="field-error">{fieldErrors.name}</span>}
        </label>

        <label className="field">
          <span>Short Code *</span>
          <input
            className={fieldErrors.short_code ? "input-error" : ""}
            placeholder="e.g. RST"
            value={shortCode}
            onChange={(e) => setShortCode(e.target.value.toUpperCase())}
          />
          {fieldErrors.short_code && <span className="field-error">{fieldErrors.short_code}</span>}
        </label>

        <label className="field">
          <span>Tournament (optional)</span>
          <select value={tournamentId} onChange={(e) => setTournamentId(e.target.value)}>
            <option value="">Default Tournament</option>
            {tournaments.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>

        <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
          <button type="submit" className="pad-btn primary">
            {isEdit ? "Update Team" : "Save Team"}
          </button>
          <button type="button" className="pad-btn" onClick={() => navigate("/teams")}>
            Cancel
          </button>
        </div>
      </form>
    </section>
  );
}

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { apiRequest, type AuthSession } from "../lib/api";
import {
  createGroundSchema,
  createSurfaceSchema,
  createTenantSchema,
  generateSlotsSchema,
  validateForm,
} from "../lib/schemas";
import { ConfirmDialog } from "./ConfirmDialog";

interface Overview {
  grounds_count: number;
  slots_count: number;
  confirmed_bookings: number;
  held_bookings: number;
  revenue_confirmed: number;
  tournaments_count: number;
  live_matches: number;
  cache_mode: string;
}

interface NotificationItem {
  id: string;
  channel: string;
  template_name?: string | null;
  recipient_masked: string;
  status: string;
  payload_summary?: string | null;
  created_at: string;
}

interface GroundItem {
  id: string;
  name: string;
  location: string;
  surface: string;
  hourly_rate: number;
  currency: string;
  has_floodlights: boolean;
  is_published: boolean;
}

interface SurfaceItem {
  id: string;
  code: string;
  label: string;
  is_active: boolean;
}

interface TenantItem {
  id: string;
  slug: string;
  schema_name: string;
  name: string;
  timezone: string;
  is_active: boolean;
}

export type AdminSection = "overview" | "grounds" | "surfaces" | "slots" | "tenants";

interface Props {
  session: AuthSession | null;
  onRequireAuth: () => void;
  section?: AdminSection;
  mode?: "list" | "form";
}

export function AdminDashboardPage({
  session,
  onRequireAuth,
  section = "overview",
  mode = "list",
}: Props) {
  const navigate = useNavigate();
  const isSuperadmin = Boolean(session && session.role === "platform_admin");
  const isAdmin = Boolean(session && ["platform_admin", "tenant_owner", "tenant_admin"].includes(session.role));

  const [overview, setOverview] = useState<Overview | null>(null);
  const [logs, setLogs] = useState<NotificationItem[]>([]);
  const [grounds, setGrounds] = useState<GroundItem[]>([]);
  const [surfaces, setSurfaces] = useState<SurfaceItem[]>([]);
  const [tenants, setTenants] = useState<TenantItem[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // Per-form Zod error maps
  const [tenantErrors, setTenantErrors] = useState<Record<string, string>>({});
  const [groundErrors, setGroundErrors] = useState<Record<string, string>>({});
  const [slotErrors, setSlotErrors] = useState<Record<string, string>>({});
  const [surfaceErrors, setSurfaceErrors] = useState<Record<string, string>>({});

  // Tenant provisioning form (Superadmin)
  const [tSlug, setTSlug] = useState("");
  const [tName, setTName] = useState("");
  const [tOwnerName, setTOwnerName] = useState("");
  const [tOwnerEmail, setTOwnerEmail] = useState("");
  const [tOwnerPassword, setTOwnerPassword] = useState("");

  // Ground form (Add / Edit)
  const [editingGroundId, setEditingGroundId] = useState<string | null>(null);
  const [gName, setGName] = useState("");
  const [gLoc, setGLoc] = useState("");
  const [gRate, setGRate] = useState("1800");
  const [gSurface, setGSurface] = useState("ground");
  const [gFloodlights, setGFloodlights] = useState(true);
  const [gActive, setGActive] = useState(true);

  // Slot generation form
  const [slotGroundId, setSlotGroundId] = useState("");
  const [slotDate, setSlotDate] = useState(new Date().toISOString().slice(0, 10));
  const [slotDurationMins, setSlotDurationMins] = useState(60);
  const [slotStartHour, setSlotStartHour] = useState(6);
  const [slotEndHour, setSlotEndHour] = useState(22);
  const [slotGraceMins, setSlotGraceMins] = useState<number>(() => {
    const saved = Number(localStorage.getItem("cricops_slot_grace_minutes"));
    return Number.isFinite(saved) && saved >= 0 ? saved : 30;
  });

  // Surface form (Add / Edit)
  const [sCode, setSCode] = useState("");
  const [sLabel, setSLabel] = useState("");
  const [editingSurfaceId, setEditingSurfaceId] = useState<string | null>(null);

  // Generic confirmation dialog for destructive/negative actions
  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => void;
  } | null>(null);

  const loadData = useCallback(async () => {
    if (!session || !isAdmin) return;
    try {
      if (isSuperadmin) {
        const tenantList = await apiRequest<TenantItem[]>("/tenants", {}, session.access_token);
        setTenants(tenantList);
      }
      if (session.tenant_slug && session.tenant_slug !== "platform") {
        const [ov, nl, gs, sf] = await Promise.all([
          apiRequest<Overview>("/admin/overview", {}, session.access_token),
          apiRequest<NotificationItem[]>("/admin/notifications", {}, session.access_token),
          apiRequest<GroundItem[]>("/bookings/grounds", {}, session.access_token),
          apiRequest<SurfaceItem[]>("/bookings/surfaces", {}, session.access_token),
        ]);
        setOverview(ov);
        setLogs(nl);
        setGrounds(gs);
        setSurfaces(sf);
        if (gs.length > 0 && !slotGroundId) setSlotGroundId(gs[0].id);
        const activeSurfaces = sf.filter((item) => item.is_active);
        if (activeSurfaces.length > 0 && !activeSurfaces.some((item) => item.code === gSurface)) {
          setGSurface(activeSurfaces[0].code);
        }
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to load admin data");
    }
  }, [session, isAdmin, isSuperadmin, slotGroundId, gSurface]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreateTenant = async (e: FormEvent) => {
    e.preventDefault();
    if (!session) return onRequireAuth();
    setErr(null);
    setMsg(null);
    setTenantErrors({});

    const { data, fieldErrors } = validateForm(createTenantSchema, {
      slug: tSlug,
      name: tName,
      owner_full_name: tOwnerName,
      owner_email: tOwnerEmail,
      owner_password: tOwnerPassword,
    });
    if (!data) {
      setTenantErrors(fieldErrors);
      return;
    }

    try {
      const created = await apiRequest<TenantItem>(
        "/tenants",
        { method: "POST", body: JSON.stringify(data) },
        session.access_token
      );
      setTSlug("");
      setTName("");
      setTOwnerName("");
      setTOwnerEmail("");
      setTOwnerPassword("");
      setMsg(`Created tenant "${created.name}" with isolated schema "${created.schema_name}"!`);
      await loadData();
      navigate("/admin/tenants");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to create tenant schema");
    }
  };

  const handleToggleTenant = async (t: TenantItem) => {
    if (!session) return;
    setErr(null);
    try {
      await apiRequest(
        `/tenants/${t.id}`,
        {
          method: "PUT",
          body: JSON.stringify({ name: t.name, timezone: t.timezone, is_active: !t.is_active }),
        },
        session.access_token
      );
      setMsg(`Tenant "${t.name}" is now ${!t.is_active ? "ACTIVE" : "INACTIVE"}.`);
      await loadData();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to update tenant");
    }
  };

  const resetGroundForm = () => {
    setEditingGroundId(null);
    setGName("");
    setGLoc("");
    setGRate("1800");
    setGFloodlights(true);
    setGActive(true);
    setGroundErrors({});
  };

  const handleSaveGround = async (e: FormEvent) => {
    e.preventDefault();
    if (!session) return onRequireAuth();
    setErr(null);
    setMsg(null);
    setGroundErrors({});

    const { data, fieldErrors } = validateForm(createGroundSchema, {
      name: gName,
      location: gLoc,
      surface: gSurface,
      hourly_rate: gRate,
      has_floodlights: gFloodlights,
    });
    if (!data) {
      setGroundErrors(fieldErrors);
      return;
    }

    try {
      if (editingGroundId) {
        await apiRequest(
          `/bookings/grounds/${editingGroundId}`,
          { method: "PUT", body: JSON.stringify({ ...data, is_published: gActive }) },
          session.access_token
        );
        setMsg(`Ground "${data.name}" updated!`);
      } else {
        await apiRequest(
          "/bookings/grounds",
          { method: "POST", body: JSON.stringify(data) },
          session.access_token
        );
        setMsg(`Ground "${data.name}" created!`);
      }
      resetGroundForm();
      await loadData();
      navigate("/admin/grounds");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to save ground");
    }
  };

  const handleToggleGround = async (g: GroundItem) => {
    if (!session) return;
    setErr(null);
    try {
      await apiRequest(
        `/bookings/grounds/${g.id}`,
        {
          method: "PUT",
          body: JSON.stringify({
            name: g.name,
            location: g.location,
            surface: g.surface,
            hourly_rate: g.hourly_rate,
            has_floodlights: g.has_floodlights,
            is_published: !g.is_published,
          }),
        },
        session.access_token
      );
      setMsg(`Ground "${g.name}" is now ${!g.is_published ? "ACTIVE" : "INACTIVE"}.`);
      await loadData();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to update ground status");
    }
  };

  const handleDeleteGround = async (g: GroundItem) => {
    if (!session) return;
    setErr(null);
    try {
      const res = await apiRequest<{ deleted: boolean; deactivated: boolean }>(
        `/bookings/grounds/${g.id}`,
        { method: "DELETE" },
        session.access_token
      );
      setMsg(
        res.deleted
          ? `Ground "${g.name}" deleted.`
          : `Ground "${g.name}" has bookings so it was marked INACTIVE.`
      );
      await loadData();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to delete ground");
    }
  };

  const handleSaveSurface = async (e: FormEvent) => {
    e.preventDefault();
    if (!session) return onRequireAuth();
    setErr(null);
    setMsg(null);
    setSurfaceErrors({});

    if (editingSurfaceId) {
      if (sLabel.trim().length < 2) {
        setSurfaceErrors({ label: "Surface label must be at least 2 characters" });
        return;
      }
      try {
        await apiRequest(
          `/bookings/surfaces/${editingSurfaceId}`,
          { method: "PUT", body: JSON.stringify({ label: sLabel.trim(), is_active: true }) },
          session.access_token
        );
        setEditingSurfaceId(null);
        setSCode("");
        setSLabel("");
        setMsg("Surface updated!");
        await loadData();
        navigate("/admin/surfaces");
      } catch (e) {
        setErr(e instanceof Error ? e.message : "Failed to update surface");
      }
      return;
    }

    const { data, fieldErrors } = validateForm(createSurfaceSchema, {
      code: sCode,
      label: sLabel,
    });
    if (!data) {
      setSurfaceErrors(fieldErrors);
      return;
    }

    try {
      await apiRequest(
        "/bookings/surfaces",
        { method: "POST", body: JSON.stringify(data) },
        session.access_token
      );
      setSCode("");
      setSLabel("");
      setMsg(`Surface "${data.label}" added!`);
      await loadData();
      navigate("/admin/surfaces");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to add surface");
    }
  };

  const handleToggleSurface = async (s: SurfaceItem) => {
    if (!session) return;
    setErr(null);
    try {
      await apiRequest(
        `/bookings/surfaces/${s.id}`,
        { method: "PUT", body: JSON.stringify({ label: s.label, is_active: !s.is_active }) },
        session.access_token
      );
      setMsg(`Surface "${s.label}" is now ${!s.is_active ? "ACTIVE" : "INACTIVE"}.`);
      await loadData();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to update surface");
    }
  };

  const handleDeleteSurface = async (s: SurfaceItem) => {
    if (!session) return;
    setErr(null);
    try {
      await apiRequest(`/bookings/surfaces/${s.id}`, { method: "DELETE" }, session.access_token);
      setMsg(`Surface "${s.label}" deleted.`);
      await loadData();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to delete surface");
    }
  };

  const handleGenerateSlots = async (e: FormEvent) => {
    e.preventDefault();
    if (!session || !slotGroundId) return;
    setErr(null);
    setMsg(null);
    setSlotErrors({});

    const { data, fieldErrors } = validateForm(generateSlotsSchema, {
      date: slotDate,
      start_hour: slotStartHour,
      end_hour: slotEndHour,
      duration_hours: Math.max(1, Math.round(slotDurationMins / 60)),
      duration_minutes: slotDurationMins,
    });
    if (!data) {
      setSlotErrors(fieldErrors);
      return;
    }

    try {
      localStorage.setItem("cricops_slot_grace_minutes", String(slotGraceMins));
      const created = await apiRequest<unknown[]>(
        `/bookings/grounds/${slotGroundId}/slots/generate`,
        { method: "POST", body: JSON.stringify(data) },
        session.access_token
      );
      setMsg(
        created.length > 0
          ? `Generated ${created.length} (${slotDurationMins} min) slots for ${slotDate}. Grace window: ${slotGraceMins} min.`
          : `No new slots added — overlapping slots already exist for ${slotDate}. Try a new date or clear unused slots.`
      );
      await loadData();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to generate slots");
    }
  };

  if (!isAdmin) {
    return (
      <div className="card">
        <h3>Admin & Tenant Provisioning</h3>
        <p style={{ color: "var(--muted)" }}>
          Sign in as <code>platform_admin</code> (Superadmin) to create isolated ground-owner
          tenant schemas, or as <code>tenant_owner</code> to manage grounds and slots.
        </p>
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

      {/* SUPERADMIN: Tenant Schema Provisioning */}
      {isSuperadmin && section === "tenants" && mode === "form" && (
        <div className="card">
          <div className="row-between" style={{ marginBottom: 12 }}>
            <h3 style={{ margin: 0 }}>Add Ground Owner Tenant</h3>
            <button type="button" className="pad-btn" onClick={() => navigate("/admin/tenants")}>
              ← Back to List
            </button>
          </div>
          <form noValidate onSubmit={handleCreateTenant} className="grid-2" style={{ marginTop: 12 }}>
              <label className="field">
                <span>Tenant Slug</span>
                <input
                  className={tenantErrors.slug ? "input-error" : ""}
                  placeholder="e.g. star-turf"
                  value={tSlug}
                  onChange={(e) => setTSlug(e.target.value)}
                />
                {tenantErrors.slug && <span className="field-error">{tenantErrors.slug}</span>}
              </label>
              <label className="field">
                <span>Ground / Club Name</span>
                <input
                  className={tenantErrors.name ? "input-error" : ""}
                  placeholder="e.g. Star Turf Arena"
                  value={tName}
                  onChange={(e) => setTName(e.target.value)}
                />
                {tenantErrors.name && <span className="field-error">{tenantErrors.name}</span>}
              </label>
              <label className="field">
                <span>Owner Full Name</span>
                <input
                  className={tenantErrors.owner_full_name ? "input-error" : ""}
                  placeholder="e.g. Rahul Patel"
                  value={tOwnerName}
                  onChange={(e) => setTOwnerName(e.target.value)}
                />
                {tenantErrors.owner_full_name && (
                  <span className="field-error">{tenantErrors.owner_full_name}</span>
                )}
              </label>
              <label className="field">
                <span>Owner Email</span>
                <input
                  type="text"
                  inputMode="email"
                  className={tenantErrors.owner_email ? "input-error" : ""}
                  placeholder="owner@starturf.local"
                  value={tOwnerEmail}
                  onChange={(e) => setTOwnerEmail(e.target.value)}
                />
                {tenantErrors.owner_email && (
                  <span className="field-error">{tenantErrors.owner_email}</span>
                )}
              </label>
              <label className="field">
                <span>Owner Password</span>
                <input
                  type="password"
                  className={tenantErrors.owner_password ? "input-error" : ""}
                  placeholder="Minimum 8 characters"
                  value={tOwnerPassword}
                  onChange={(e) => setTOwnerPassword(e.target.value)}
                />
                {tenantErrors.owner_password && (
                  <span className="field-error">{tenantErrors.owner_password}</span>
                )}
              </label>
              <div style={{ display: "flex", alignItems: "flex-end" }}>
                <button type="submit" className="pad-btn primary" style={{ width: "100%" }}>
                  Provision Tenant Schema
                </button>
              </div>
            </form>
        </div>
      )}

      {isSuperadmin && section === "tenants" && mode === "list" && (
        <div className="card table-wrap">
          <div className="row-between" style={{ marginBottom: 12 }}>
            <h3 style={{ margin: 0 }}>Ground Owners / Tenant Schemas ({tenants.length})</h3>
            <button
              type="button"
              className="pad-btn primary"
              onClick={() => navigate("/admin/tenants/new")}
            >
              + Add Ground Owner
            </button>
          </div>
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Slug</th>
                  <th>PostgreSQL Schema</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {tenants.map((t) => (
                  <tr key={t.id}>
                    <td><strong>{t.name}</strong></td>
                    <td>{t.slug}</td>
                    <td><code>{t.schema_name}</code></td>
                    <td>{t.is_active ? "ACTIVE" : "INACTIVE"}</td>
                    <td>
                      <button
                        type="button"
                        className="ball-edit-btn"
                        onClick={() =>
                          t.is_active
                            ? setConfirmState({
                                title: "Deactivate Tenant?",
                                message: `Deactivate "${t.name}" (${t.schema_name})? Its users will not be able to log in until reactivated.`,
                                confirmLabel: "Deactivate",
                                onConfirm: () => {
                                  setConfirmState(null);
                                  void handleToggleTenant(t);
                                },
                              })
                            : void handleToggleTenant(t)
                        }
                      >
                        {t.is_active ? "Deactivate" : "Activate"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
      )}

      {/* TENANT OWNER OVERVIEW */}
      {overview && section === "overview" && (
        <div className="grid-4" style={{ marginBottom: 18 }}>
          <div className="kpi">
            <div className="kpi-label">Grounds / Slots</div>
            <div className="kpi-value">
              {overview.grounds_count} / {overview.slots_count}
            </div>
          </div>
          <div className="kpi">
            <div className="kpi-label">Confirmed Bookings</div>
            <div className="kpi-value">{overview.confirmed_bookings}</div>
          </div>
          <div className="kpi">
            <div className="kpi-label">Revenue (Confirmed)</div>
            <div className="kpi-value" style={{ color: "var(--accent)" }}>
              ₹{overview.revenue_confirmed.toLocaleString()}
            </div>
          </div>
          <div className="kpi">
            <div className="kpi-label">Live Matches / Cache</div>
            <div className="kpi-value">
              {overview.live_matches}
              <span style={{ fontSize: "0.75rem", color: "var(--muted)", marginLeft: 8 }}>
                {overview.cache_mode}
              </span>
            </div>
          </div>
        </div>
      )}

      {session?.tenant_slug !== "platform" && section === "grounds" && mode === "form" && (
        <div className="card">
          <div className="row-between" style={{ marginBottom: 12 }}>
            <h3 style={{ margin: 0 }}>{editingGroundId ? "Update Ground" : "Add Ground"}</h3>
            <button
              type="button"
              className="pad-btn"
              onClick={() => {
                resetGroundForm();
                navigate("/admin/grounds");
              }}
            >
              ← Back to List
            </button>
          </div>
          <form noValidate onSubmit={handleSaveGround} className="form-grid">
              <label className="field">
                <span>Ground Name</span>
                <input
                  className={groundErrors.name ? "input-error" : ""}
                  placeholder="Ground name"
                  value={gName}
                  onChange={(e) => setGName(e.target.value)}
                />
                {groundErrors.name && <span className="field-error">{groundErrors.name}</span>}
              </label>
              <label className="field">
                <span>Location</span>
                <input
                  className={groundErrors.location ? "input-error" : ""}
                  placeholder="Location"
                  value={gLoc}
                  onChange={(e) => setGLoc(e.target.value)}
                />
                {groundErrors.location && (
                  <span className="field-error">{groundErrors.location}</span>
                )}
              </label>
              <div className="grid-2">
                <label className="field">
                  <span>Surface</span>
                  <select
                    className={groundErrors.surface ? "input-error" : ""}
                    value={gSurface}
                    onChange={(e) => setGSurface(e.target.value)}
                  >
                    {surfaces
                      .filter((s) => s.is_active)
                      .map((s) => (
                        <option key={s.id} value={s.code}>
                          {s.label}
                        </option>
                      ))}
                  </select>
                  {groundErrors.surface && (
                    <span className="field-error">{groundErrors.surface}</span>
                  )}
                </label>
                <label className="field">
                  <span>Hourly Rate (INR)</span>
                  <input
                    className={groundErrors.hourly_rate ? "input-error" : ""}
                    type="text"
                    inputMode="numeric"
                    value={gRate}
                    onChange={(e) => setGRate(e.target.value)}
                  />
                  {groundErrors.hourly_rate && (
                    <span className="field-error">{groundErrors.hourly_rate}</span>
                  )}
                </label>
              </div>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={gFloodlights}
                  onChange={(e) => setGFloodlights(e.target.checked)}
                />
                Has floodlights
              </label>
                <div style={{ display: "flex", gap: 8 }}>
                  <button type="submit" className="pad-btn primary">
                    {editingGroundId ? "Update Ground" : "Add Ground"}
                  </button>
                  <button
                    type="button"
                    className="pad-btn"
                    onClick={() => {
                      resetGroundForm();
                      navigate("/admin/grounds");
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </form>
        </div>
      )}

      {session?.tenant_slug !== "platform" && section === "grounds" && mode === "list" && (
        <div className="card table-wrap">
          <div className="row-between" style={{ marginBottom: 12 }}>
            <h3 style={{ margin: 0 }}>Grounds ({grounds.length})</h3>
            <button
              type="button"
              className="pad-btn primary"
              onClick={() => {
                resetGroundForm();
                navigate("/admin/grounds/new");
              }}
            >
              + Add Ground
            </button>
          </div>
            {grounds.length === 0 ? (
              <p style={{ color: "var(--muted)" }}>No grounds added yet.</p>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Location</th>
                    <th>Surface</th>
                    <th>Rate/hr</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {grounds.map((g) => (
                    <tr key={g.id}>
                      <td><strong>{g.name}</strong></td>
                      <td>{g.location}</td>
                      <td>{g.surface}</td>
                      <td>₹{g.hourly_rate}</td>
                      <td>{g.is_published ? "ACTIVE" : "INACTIVE"}</td>
                      <td style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        <button
                          type="button"
                          className="ball-edit-btn"
                          onClick={() => {
                            setEditingGroundId(g.id);
                            setGName(g.name);
                            setGLoc(g.location);
                            setGSurface(g.surface);
                            setGRate(String(g.hourly_rate));
                            setGFloodlights(g.has_floodlights);
                            setGActive(g.is_published);
                            setGroundErrors({});
                            navigate("/admin/grounds/new");
                          }}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="ball-edit-btn"
                          onClick={() =>
                            g.is_published
                              ? setConfirmState({
                                  title: "Deactivate Ground?",
                                  message: `Deactivate "${g.name}"? It will be hidden from public booking until reactivated.`,
                                  confirmLabel: "Deactivate",
                                  onConfirm: () => {
                                    setConfirmState(null);
                                    void handleToggleGround(g);
                                  },
                                })
                              : void handleToggleGround(g)
                          }
                        >
                          {g.is_published ? "Deactivate" : "Activate"}
                        </button>
                        <button
                          type="button"
                          className="ball-edit-btn"
                          style={{ color: "#fca5a5" }}
                          onClick={() =>
                            setConfirmState({
                              title: "Delete Ground?",
                              message: `Delete "${g.name}"? If bookings exist, it will be marked INACTIVE instead.`,
                              confirmLabel: "Delete",
                              onConfirm: () => {
                                setConfirmState(null);
                                void handleDeleteGround(g);
                              },
                            })
                          }
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
      )}

      {session?.tenant_slug !== "platform" && section === "slots" && (
        <div className="card">
          <h3>Generate Slots for Date</h3>
          <form noValidate onSubmit={handleGenerateSlots} className="form-grid">
            <label className="field">
              <span>Ground</span>
              <select value={slotGroundId} onChange={(e) => setSlotGroundId(e.target.value)}>
                {grounds.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Date</span>
              <input
                type="date"
                className={slotErrors.date ? "input-error" : ""}
                value={slotDate}
                onChange={(e) => setSlotDate(e.target.value)}
              />
              {slotErrors.date && <span className="field-error">{slotErrors.date}</span>}
            </label>
            <div className="grid-2">
              <label className="field">
                <span>Slot Duration</span>
                <select
                  value={slotDurationMins}
                  onChange={(e) => setSlotDurationMins(Number(e.target.value))}
                >
                  <option value={30}>30 minutes</option>
                  <option value={45}>45 minutes</option>
                  <option value={60}>1 hour</option>
                  <option value={90}>1 hour 30 minutes</option>
                  <option value={120}>2 hours</option>
                  <option value={180}>3 hours</option>
                </select>
              </label>
              <label className="field">
                <span>Allow Booking Grace After Start (minutes)</span>
                <input
                  type="number"
                  min={0}
                  max={180}
                  value={slotGraceMins}
                  onChange={(e) => {
                    const v = Math.max(0, Number(e.target.value) || 0);
                    setSlotGraceMins(v);
                    localStorage.setItem("cricops_slot_grace_minutes", String(v));
                  }}
                />
                <span style={{ fontSize: "0.74rem", color: "var(--muted)" }}>
                  e.g. 30 min allows booking a 3:30 PM slot until 4:00 PM
                </span>
              </label>
            </div>
            <div className="grid-2">
              <label className="field">
                <span>Start Hour (24h)</span>
                <input
                  type="number"
                  min={0}
                  max={22}
                  value={slotStartHour}
                  onChange={(e) => setSlotStartHour(Number(e.target.value))}
                />
              </label>
              <label className="field">
                <span>End Hour (24h)</span>
                <input
                  type="number"
                  min={1}
                  max={24}
                  value={slotEndHour}
                  onChange={(e) => setSlotEndHour(Number(e.target.value))}
                />
              </label>
            </div>
            <button type="submit" className="pad-btn primary">
              Generate {slotDurationMins}-Min Slots ({slotStartHour}:00–{slotEndHour}:00)
            </button>
          </form>
        </div>
      )}

      {session?.tenant_slug !== "platform" && section === "surfaces" && mode === "form" && (
        <div className="card">
          <div className="row-between" style={{ marginBottom: 12 }}>
            <h3 style={{ margin: 0 }}>{editingSurfaceId ? "Update Surface" : "Add Surface"}</h3>
            <button
              type="button"
              className="pad-btn"
              onClick={() => {
                setEditingSurfaceId(null);
                setSCode("");
                setSLabel("");
                setSurfaceErrors({});
                navigate("/admin/surfaces");
              }}
            >
              ← Back to List
            </button>
          </div>
          <form noValidate onSubmit={handleSaveSurface} className="grid-2" style={{ marginBottom: 12 }}>
            <label className="field">
              <span>Surface Code</span>
              <input
                className={surfaceErrors.code ? "input-error" : ""}
                placeholder="e.g. clay_pitch"
                value={sCode}
                disabled={Boolean(editingSurfaceId)}
                onChange={(e) => setSCode(e.target.value)}
              />
              {surfaceErrors.code && <span className="field-error">{surfaceErrors.code}</span>}
            </label>
            <label className="field">
              <span>Surface Label</span>
              <input
                className={surfaceErrors.label ? "input-error" : ""}
                placeholder="e.g. Clay Pitch"
                value={sLabel}
                onChange={(e) => setSLabel(e.target.value)}
              />
              {surfaceErrors.label && <span className="field-error">{surfaceErrors.label}</span>}
            </label>
              <div style={{ display: "flex", gap: 8 }}>
                <button type="submit" className="pad-btn primary">
                  {editingSurfaceId ? "Update Surface" : "Add Surface"}
                </button>
                <button
                  type="button"
                  className="pad-btn"
                  onClick={() => {
                    setEditingSurfaceId(null);
                    setSCode("");
                    setSLabel("");
                    setSurfaceErrors({});
                    navigate("/admin/surfaces");
                  }}
                >
                  Cancel
                </button>
              </div>
            </form>
        </div>
      )}

      {session?.tenant_slug !== "platform" && section === "surfaces" && mode === "list" && (
        <div className="card table-wrap">
          <div className="row-between" style={{ marginBottom: 12 }}>
            <h3 style={{ margin: 0 }}>Surface Options ({surfaces.length})</h3>
            <button
              type="button"
              className="pad-btn primary"
              onClick={() => {
                setEditingSurfaceId(null);
                setSCode("");
                setSLabel("");
                setSurfaceErrors({});
                navigate("/admin/surfaces/new");
              }}
            >
              + Add Surface
            </button>
          </div>
          <table>
            <thead>
              <tr>
                <th>Code</th>
                <th>Label</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {surfaces.map((s) => (
                <tr key={s.id}>
                  <td><code>{s.code}</code></td>
                  <td><strong>{s.label}</strong></td>
                  <td>{s.is_active ? "ACTIVE" : "INACTIVE"}</td>
                  <td style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="ball-edit-btn"
                      onClick={() => {
                        setEditingSurfaceId(s.id);
                        setSCode(s.code);
                        setSLabel(s.label);
                        setSurfaceErrors({});
                        navigate("/admin/surfaces/new");
                      }}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="ball-edit-btn"
                      onClick={() =>
                        s.is_active
                          ? setConfirmState({
                              title: "Deactivate Surface?",
                              message: `Deactivate surface "${s.label}" (${s.code})?`,
                              confirmLabel: "Deactivate",
                              onConfirm: () => {
                                setConfirmState(null);
                                void handleToggleSurface(s);
                              },
                            })
                          : void handleToggleSurface(s)
                      }
                    >
                      {s.is_active ? "Deactivate" : "Activate"}
                    </button>
                    <button
                      type="button"
                      className="ball-edit-btn"
                      style={{ color: "#fca5a5" }}
                      onClick={() =>
                        setConfirmState({
                          title: "Delete Surface?",
                          message: `Permanently delete surface "${s.label}" (${s.code})?`,
                          confirmLabel: "Delete",
                          onConfirm: () => {
                            setConfirmState(null);
                            void handleDeleteSurface(s);
                          },
                        })
                      }
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {session?.tenant_slug !== "platform" && section === "overview" && (
        <div className="card table-wrap">
          <h3>Notification Audit Logs (WhatsApp & FCM)</h3>
          {logs.length === 0 ? (
            <p style={{ color: "var(--muted)" }}>
              Confirm a booking to see dry-run WhatsApp & FCM logs appear here automatically.
            </p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Channel</th>
                  <th>Template</th>
                  <th>Recipient</th>
                  <th>Status</th>
                  <th>Summary</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((n) => (
                  <tr key={n.id}>
                    <td>{n.channel.toUpperCase()}</td>
                    <td>{n.template_name || "—"}</td>
                    <td>{n.recipient_masked}</td>
                    <td>{n.status}</td>
                    <td style={{ color: "var(--muted)" }}>{n.payload_summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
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

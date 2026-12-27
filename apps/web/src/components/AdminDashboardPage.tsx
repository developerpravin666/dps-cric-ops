export function AdminDashboardPage() {
  return (
    <section>
      <div className="grid-4" style={{ marginBottom: 18 }}>
        <div className="kpi">
          <div className="kpi-label">Active Grounds</div>
          <div className="kpi-value">4</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Confirmed Bookings</div>
          <div className="kpi-value">38</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Live Matches</div>
          <div className="kpi-value" style={{ color: "var(--accent)" }}>
            2
          </div>
        </div>
        <div className="kpi">
          <div className="kpi-label">WhatsApp Reminders</div>
          <div className="kpi-value">99.2%</div>
        </div>
      </div>

      <div className="card">
        <h3>Tenant Isolation & Free-Tier Health</h3>
        <p style={{ color: "var(--muted)", lineHeight: 1.6 }}>
          All tenant-owned queries execute under PostgreSQL Row-Level Security (
          <code>app.tenant_id</code>) with GiST overlap protection on ground slots. Redis is
          optional-safe and currently configured for graceful in-memory fallback when{" "}
          <code>REDIS_URL</code> is unset.
        </p>
      </div>
    </section>
  );
}

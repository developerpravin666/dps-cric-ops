import { Link, NavLink } from "react-router-dom";
import type { AuthSession } from "../lib/api";

interface SidebarProps {
  session: AuthSession | null;
  onLogout: () => void;
}

interface MenuItem {
  to: string;
  label: string;
  end?: boolean;
}

export function Sidebar({ session, onLogout }: SidebarProps) {
  const isSuperadmin = Boolean(session && session.role === "platform_admin");
  const isAdmin = Boolean(
    session && ["platform_admin", "tenant_owner", "tenant_admin"].includes(session.role)
  );
  const hasTenant = Boolean(session && session.tenant_slug !== "platform");

  const groups: { title: string; items: MenuItem[] }[] = [
    {
      title: "Scoring",
      items: [{ to: "/live", label: "Live Scorecard" }],
    },
    {
      title: "Bookings",
      items: [
        { to: "/booking", label: "Book a Ground" },
        ...(isAdmin && hasTenant
          ? [
              { to: "/admin/grounds", label: "Grounds" },
              { to: "/admin/surfaces", label: "Surfaces" },
              { to: "/admin/slots", label: "Slot Generator" },
            ]
          : []),
      ],
    },
    {
      title: "Tournaments",
      items: [{ to: "/tournaments", label: "Tournaments & NRR" }],
    },
    ...(isAdmin
      ? [
          {
            title: "Administration",
            items: [
              { to: "/admin", label: "Overview & Logs", end: true },
              ...(isSuperadmin
                ? [{ to: "/admin/tenants", label: "Ground Owners (Tenants)" }]
                : []),
            ],
          },
        ]
      : []),
  ];

  return (
    <aside className="sidebar" aria-label="Sidebar navigation">
      <div className="sidebar-brand">
        <Link to="/live" className="brand" style={{ textDecoration: "none", color: "inherit" }}>
          <span className="brand-dot" />
          <span>DPS CricOps</span>
        </Link>
        <div className="role-pill" style={{ marginTop: 8, display: "inline-block" }}>
          {session?.tenant_slug || "demo-club"}
        </div>
      </div>

      <nav className="sidebar-nav">
        {groups.map((group) => (
          <div key={group.title} className="sidebar-group">
            <div className="sidebar-group-title">{group.title}</div>
            {group.items.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) => `sidebar-link ${isActive ? "active" : ""}`}
              >
                {item.label}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>

      <div className="sidebar-footer">
        {session ? (
          <>
            <div className="sidebar-user">
              <div style={{ fontWeight: 700, fontSize: "0.88rem" }}>{session.full_name}</div>
              <div style={{ color: "var(--muted)", fontSize: "0.75rem" }}>{session.role}</div>
            </div>
            <button type="button" className="pad-btn" style={{ width: "100%" }} onClick={onLogout}>
              Logout
            </button>
          </>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <Link
              to="/login"
              className="pad-btn primary"
              style={{ textDecoration: "none", display: "flex", alignItems: "center", justifyContent: "center" }}
            >
              Sign In
            </Link>
            <Link
              to="/register"
              className="pad-btn"
              style={{ textDecoration: "none", display: "flex", alignItems: "center", justifyContent: "center" }}
            >
              Register
            </Link>
          </div>
        )}
      </div>
    </aside>
  );
}

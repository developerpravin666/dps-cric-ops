import { Link, NavLink } from "react-router-dom";
import type { AuthSession } from "../lib/api";

interface SidebarProps {
  session: AuthSession | null;
  collapsed: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onToggleCollapse: () => void;
  theme: "dark" | "light";
  onToggleTheme: () => void;
  onLogout: () => void;
}

interface MenuItem {
  to: string;
  label: string;
  icon: string;
  end?: boolean;
}

export function Sidebar({
  session,
  collapsed,
  mobileOpen,
  onCloseMobile,
  onToggleCollapse,
  theme,
  onToggleTheme,
  onLogout,
}: SidebarProps) {
  const isSuperadmin = Boolean(session && session.role === "platform_admin");
  const isAdmin = Boolean(
    session && ["platform_admin", "tenant_owner", "tenant_admin"].includes(session.role)
  );
  const hasTenant = Boolean(session && session.tenant_slug !== "platform");

  const groups: { title: string; items: MenuItem[] }[] = [
    {
      title: "Scoring",
      items: [
        { to: "/live", label: "Live Scorecard", icon: "🏏" },
        { to: "/matches", label: "Matches", icon: "📋" },
        { to: "/teams", label: "Teams", icon: "🛡️" },
        { to: "/players", label: "Players", icon: "👥" },
      ],
    },
    {
      title: "Bookings",
      items: [
        { to: "/booking", label: "Book a Ground", icon: "📅" },
        ...(isAdmin && hasTenant
          ? [
              { to: "/admin/grounds", label: "Grounds", icon: "🏟️" },
              { to: "/admin/surfaces", label: "Surfaces", icon: "🟩" },
              { to: "/admin/slots", label: "Slot Generator", icon: "⏱️" },
            ]
          : []),
      ],
    },
    {
      title: "Tournaments",
      items: [{ to: "/tournaments", label: "Tournaments & NRR", icon: "🏆" }],
    },
    ...(isAdmin
      ? [
          {
            title: "Administration",
            items: [
              { to: "/admin", label: "Overview & Logs", icon: "📊", end: true },
              ...(isSuperadmin
                ? [{ to: "/admin/tenants", label: "Ground Owners", icon: "🏢" }]
                : []),
            ],
          },
        ]
      : []),
  ];

  const initials = session?.full_name
    ? session.full_name
        .split(" ")
        .map((p) => p[0])
        .slice(0, 2)
        .join("")
        .toUpperCase()
    : "G";

  const showLabels = !collapsed || mobileOpen;

  return (
    <>
      {mobileOpen && (
        <div
          className="sidebar-backdrop"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}
      <aside
        className={`sidebar ${collapsed && !mobileOpen ? "collapsed" : ""} ${mobileOpen ? "mobile-open" : ""}`}
        aria-label="Sidebar navigation"
      >
      <div className="sidebar-brand">
        <div className="sidebar-brand-row">
          <Link to="/live" className="brand" title="DPS CricOps" onClick={onCloseMobile}>
            <span className="brand-dot" />
            {showLabels && <span>DPS CricOps</span>}
          </Link>
          <button
            type="button"
            className="icon-btn"
            onClick={mobileOpen ? onCloseMobile : onToggleCollapse}
            title={mobileOpen ? "Close menu" : collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-label={mobileOpen ? "Close menu" : collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {mobileOpen ? "✕" : collapsed ? "»" : "«"}
          </button>
        </div>
        {showLabels && (
          <div className="role-pill" style={{ marginTop: 10, display: "inline-block" }}>
            {session?.tenant_slug || "demo-club"}
          </div>
        )}
      </div>

      <nav className="sidebar-nav">
        {groups.map((group) => (
          <div key={group.title} className="sidebar-group">
            {showLabels && <div className="sidebar-group-title">{group.title}</div>}
            {group.items.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                title={item.label}
                onClick={onCloseMobile}
                className={({ isActive }) => `sidebar-link ${isActive ? "active" : ""}`}
              >
                <span className="sidebar-icon" aria-hidden="true">
                  {item.icon}
                </span>
                {showLabels && <span className="sidebar-label">{item.label}</span>}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>

      <div className="sidebar-footer">
        <button
          type="button"
          className="sidebar-utility-btn"
          onClick={onToggleTheme}
          title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
          aria-label="Toggle color theme"
        >
          <span aria-hidden="true">{theme === "dark" ? "☀️" : "🌙"}</span>
          {showLabels && <span>{theme === "dark" ? "Light Mode" : "Dark Mode"}</span>}
        </button>

        {session ? (
          <>
            <div className="sidebar-user">
              <div className="avatar-circle" title={session.full_name}>
                {initials}
              </div>
              {showLabels && (
                <div style={{ minWidth: 0 }}>
                  <div className="sidebar-user-name">{session.full_name}</div>
                  <div className="sidebar-user-role">{session.role}</div>
                </div>
              )}
            </div>
            <button
              type="button"
              className="pad-btn"
              style={{ width: "100%" }}
              onClick={onLogout}
              title="Logout"
            >
              {showLabels ? "Logout" : "↪"}
            </button>
          </>
        ) : (
          <div className="sidebar-auth-actions">
            <Link to="/login" className="pad-btn primary auth-link-btn" title="Sign In" onClick={onCloseMobile}>
              {showLabels ? "Sign In" : "→"}
            </Link>
            {showLabels && (
              <Link to="/register" className="pad-btn auth-link-btn" title="Register" onClick={onCloseMobile}>
                Register
              </Link>
            )}
          </div>
        )}
      </div>
    </aside>
    </>
  );
}

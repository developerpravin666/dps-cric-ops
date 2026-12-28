import { Link, NavLink } from "react-router-dom";
import type { AuthSession } from "../lib/api";

interface SidebarProps {
  session: AuthSession | null;
  collapsed: boolean;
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

  return (
    <aside
      className={`sidebar ${collapsed ? "collapsed" : ""}`}
      aria-label="Sidebar navigation"
    >
      <div className="sidebar-brand">
        <div className="sidebar-brand-row">
          <Link to="/live" className="brand" title="DPS CricOps">
            <span className="brand-dot" />
            {!collapsed && <span>DPS CricOps</span>}
          </Link>
          <button
            type="button"
            className="icon-btn"
            onClick={onToggleCollapse}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? "»" : "«"}
          </button>
        </div>
        {!collapsed && (
          <div className="role-pill" style={{ marginTop: 10, display: "inline-block" }}>
            {session?.tenant_slug || "demo-club"}
          </div>
        )}
      </div>

      <nav className="sidebar-nav">
        {groups.map((group) => (
          <div key={group.title} className="sidebar-group">
            {!collapsed && <div className="sidebar-group-title">{group.title}</div>}
            {group.items.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                title={item.label}
                className={({ isActive }) => `sidebar-link ${isActive ? "active" : ""}`}
              >
                <span className="sidebar-icon" aria-hidden="true">
                  {item.icon}
                </span>
                {!collapsed && <span className="sidebar-label">{item.label}</span>}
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
          {!collapsed && <span>{theme === "dark" ? "Light Mode" : "Dark Mode"}</span>}
        </button>

        {session ? (
          <>
            <div className="sidebar-user">
              <div className="avatar-circle" title={session.full_name}>
                {initials}
              </div>
              {!collapsed && (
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
              {collapsed ? "↪" : "Logout"}
            </button>
          </>
        ) : (
          <div className="sidebar-auth-actions">
            <Link to="/login" className="pad-btn primary auth-link-btn" title="Sign In">
              {collapsed ? "→" : "Sign In"}
            </Link>
            {!collapsed && (
              <Link to="/register" className="pad-btn auth-link-btn" title="Register">
                Register
              </Link>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}

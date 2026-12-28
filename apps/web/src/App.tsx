import { useEffect, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { AdminDashboardPage } from "./components/AdminDashboardPage";
import { BookingFormPage } from "./components/BookingFormPage";
import { BookingListPage } from "./components/BookingListPage";
import { LiveScorecardPage } from "./components/LiveScorecardPage";
import { LoginPage } from "./components/LoginPage";
import { MatchDetailsPage } from "./components/MatchDetailsPage";
import { MatchFormPage } from "./components/MatchFormPage";
import { MatchListPage } from "./components/MatchListPage";
import { PlayerFormPage } from "./components/PlayerFormPage";
import { PlayerImportPage } from "./components/PlayerImportPage";
import { PlayerListPage } from "./components/PlayerListPage";
import { RegisterPage } from "./components/RegisterPage";
import { Sidebar } from "./components/Sidebar";
import { TeamFormPage } from "./components/TeamFormPage";
import { TeamListPage } from "./components/TeamListPage";
import { TournamentHubPage } from "./components/TournamentHubPage";
import { loadStoredSession, saveStoredSession, type AuthSession } from "./lib/api";

type ThemeMode = "dark" | "light";

const PAGE_TITLES: Record<string, string> = {
  "/live": "Live Scorecard",
  "/matches": "Matches",
  "/matches/new": "New Match",
  "/teams": "Teams",
  "/teams/new": "Add Team",
  "/players": "Players Roster",
  "/players/new": "Add Player",
  "/players/import": "Import Players",
  "/booking": "Bookings",
  "/booking/new": "New Booking",
  "/tournaments": "Tournaments & NRR",
  "/admin": "Overview & Logs",
  "/admin/grounds": "Grounds",
  "/admin/grounds/new": "Add / Edit Ground",
  "/admin/surfaces": "Surfaces",
  "/admin/surfaces/new": "Add / Edit Surface",
  "/admin/slots": "Slot Generator",
  "/admin/tenants": "Ground Owners (Tenants)",
  "/admin/tenants/new": "Add Ground Owner",
};

function AppRoutes() {
  const navigate = useNavigate();
  const location = useLocation();
  const [session, setSession] = useState<AuthSession | null>(() => loadStoredSession());
  const [theme, setTheme] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem("cricops_theme");
    return saved === "light" || saved === "dark" ? saved : "dark";
  });
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    return localStorage.getItem("cricops_sidebar_collapsed") === "true";
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("cricops_theme", theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem("cricops_sidebar_collapsed", String(collapsed));
  }, [collapsed]);

  const toggleTheme = () => setTheme((prev) => (prev === "dark" ? "light" : "dark"));
  const toggleCollapse = () => setCollapsed((prev) => !prev);

  const handleAuthenticated = (next: AuthSession) => {
    setSession(next);
    saveStoredSession(next);
  };

  const handleLogout = () => {
    setSession(null);
    saveStoredSession(null);
    navigate("/login");
  };

  const goToLogin = () => navigate("/login");
  const isAuthPage = location.pathname === "/login" || location.pathname === "/register";
  const pageTitle = PAGE_TITLES[location.pathname] || "DPS CricOps";

  if (isAuthPage) {
    return (
      <main className="app-shell auth-shell">
        <div className="auth-theme-toggle">
          <button
            type="button"
            className="icon-btn"
            onClick={toggleTheme}
            title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            aria-label="Toggle color theme"
          >
            {theme === "dark" ? "☀️ Light" : "🌙 Dark"}
          </button>
        </div>
        <Routes>
          <Route path="/login" element={<LoginPage onAuthenticated={handleAuthenticated} />} />
          <Route path="/register" element={<RegisterPage onAuthenticated={handleAuthenticated} />} />
        </Routes>
      </main>
    );
  }

  const handleMenuButtonClick = () => {
    if (window.innerWidth <= 820) {
      setMobileMenuOpen((prev) => !prev);
    } else {
      toggleCollapse();
    }
  };

  return (
    <div className="layout-shell">
      <Sidebar
        session={session}
        collapsed={collapsed}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onToggleCollapse={toggleCollapse}
        theme={theme}
        onToggleTheme={toggleTheme}
        onLogout={handleLogout}
      />
      <div className="main-column">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="icon-btn"
              onClick={handleMenuButtonClick}
              title={collapsed ? "Expand sidebar" : "Toggle menu"}
              aria-label="Toggle navigation menu"
            >
              ☰
            </button>
            <h1 className="topbar-title">{pageTitle}</h1>
          </div>
          <div className="topbar-right">
            <button
              type="button"
              className="icon-btn topbar-theme-btn"
              onClick={toggleTheme}
              title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              aria-label="Toggle color theme"
            >
              {theme === "dark" ? "☀️ Light" : "🌙 Dark"}
            </button>
          </div>
        </header>

        <main className="content-area">
          <Routes>
            <Route path="/" element={<Navigate to="/live" replace />} />
            <Route
              path="/live"
              element={<LiveScorecardPage session={session} onRequireAuth={goToLogin} />}
            />
            <Route
              path="/matches"
              element={<MatchListPage session={session} onRequireAuth={goToLogin} />}
            />
            <Route
              path="/matches/new"
              element={<MatchFormPage session={session} onRequireAuth={goToLogin} />}
            />
            <Route
              path="/matches/:id/edit"
              element={<MatchFormPage session={session} onRequireAuth={goToLogin} />}
            />
            <Route
              path="/matches/:id/details"
              element={<MatchDetailsPage session={session} />}
            />
            <Route
              path="/teams"
              element={<TeamListPage session={session} onRequireAuth={goToLogin} />}
            />
            <Route
              path="/teams/new"
              element={<TeamFormPage session={session} onRequireAuth={goToLogin} />}
            />
            <Route
              path="/teams/:id/edit"
              element={<TeamFormPage session={session} onRequireAuth={goToLogin} />}
            />
            <Route
              path="/players"
              element={<PlayerListPage session={session} onRequireAuth={goToLogin} />}
            />
            <Route
              path="/players/new"
              element={<PlayerFormPage session={session} onRequireAuth={goToLogin} />}
            />
            <Route
              path="/players/:id/edit"
              element={<PlayerFormPage session={session} onRequireAuth={goToLogin} />}
            />
            <Route
              path="/players/import"
              element={<PlayerImportPage session={session} onRequireAuth={goToLogin} />}
            />
            <Route
              path="/booking"
              element={<BookingListPage session={session} onRequireAuth={goToLogin} />}
            />
            <Route
              path="/booking/new"
              element={<BookingFormPage session={session} onRequireAuth={goToLogin} />}
            />
            <Route
              path="/booking/:id/edit"
              element={<BookingFormPage session={session} onRequireAuth={goToLogin} />}
            />
            <Route
              path="/tournaments"
              element={<TournamentHubPage session={session} onRequireAuth={goToLogin} />}
            />
            <Route
              path="/admin"
              element={<AdminDashboardPage session={session} onRequireAuth={goToLogin} section="overview" />}
            />
            <Route
              path="/admin/grounds"
              element={<AdminDashboardPage session={session} onRequireAuth={goToLogin} section="grounds" mode="list" />}
            />
            <Route
              path="/admin/grounds/new"
              element={<AdminDashboardPage session={session} onRequireAuth={goToLogin} section="grounds" mode="form" />}
            />
            <Route
              path="/admin/surfaces"
              element={<AdminDashboardPage session={session} onRequireAuth={goToLogin} section="surfaces" mode="list" />}
            />
            <Route
              path="/admin/surfaces/new"
              element={<AdminDashboardPage session={session} onRequireAuth={goToLogin} section="surfaces" mode="form" />}
            />
            <Route
              path="/admin/slots"
              element={<AdminDashboardPage session={session} onRequireAuth={goToLogin} section="slots" />}
            />
            <Route
              path="/admin/tenants"
              element={<AdminDashboardPage session={session} onRequireAuth={goToLogin} section="tenants" mode="list" />}
            />
            <Route
              path="/admin/tenants/new"
              element={<AdminDashboardPage session={session} onRequireAuth={goToLogin} section="tenants" mode="form" />}
            />
            <Route path="*" element={<Navigate to="/live" replace />} />
          </Routes>
        </main>
      </div>
    </div>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}

export default App;

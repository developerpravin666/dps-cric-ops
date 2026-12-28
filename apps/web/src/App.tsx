import { useState } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { AdminDashboardPage } from "./components/AdminDashboardPage";
import { GroundBookingPage } from "./components/GroundBookingPage";
import { LiveScorecardPage } from "./components/LiveScorecardPage";
import { LoginPage } from "./components/LoginPage";
import { RegisterPage } from "./components/RegisterPage";
import { Sidebar } from "./components/Sidebar";
import { TournamentHubPage } from "./components/TournamentHubPage";
import { loadStoredSession, saveStoredSession, type AuthSession } from "./lib/api";

function AppRoutes() {
  const navigate = useNavigate();
  const location = useLocation();
  const [session, setSession] = useState<AuthSession | null>(() => loadStoredSession());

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

  if (isAuthPage) {
    return (
      <main className="app-shell">
        <Routes>
          <Route path="/login" element={<LoginPage onAuthenticated={handleAuthenticated} />} />
          <Route path="/register" element={<RegisterPage onAuthenticated={handleAuthenticated} />} />
        </Routes>
      </main>
    );
  }

  return (
    <div className="layout-shell">
      <Sidebar session={session} onLogout={handleLogout} />
      <main className="content-area">
        <Routes>
          <Route path="/" element={<Navigate to="/live" replace />} />
          <Route
            path="/live"
            element={<LiveScorecardPage session={session} onRequireAuth={goToLogin} />}
          />
          <Route
            path="/booking"
            element={<GroundBookingPage session={session} onRequireAuth={goToLogin} />}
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

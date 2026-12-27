import { useState } from "react";
import { AdminDashboardPage } from "./components/AdminDashboardPage";
import { GroundBookingPage } from "./components/GroundBookingPage";
import { LiveScorecardPage } from "./components/LiveScorecardPage";
import { Navbar, type TabKey } from "./components/Navbar";
import { TournamentHubPage } from "./components/TournamentHubPage";

export function App() {
  const [tab, setTab] = useState<TabKey>("live");

  return (
    <main className="app-shell">
      <Navbar active={tab} onSelect={setTab} />
      {tab === "live" && <LiveScorecardPage />}
      {tab === "booking" && <GroundBookingPage />}
      {tab === "tournaments" && <TournamentHubPage />}
      {tab === "admin" && <AdminDashboardPage />}
    </main>
  );
}

export default App;

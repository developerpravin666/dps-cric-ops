export type TabKey = "live" | "booking" | "tournaments" | "admin";

interface NavbarProps {
  active: TabKey;
  onSelect: (tab: TabKey) => void;
}

const TABS: { key: TabKey; label: string }[] = [
  { key: "live", label: "Live Scorecard" },
  { key: "booking", label: "Ground Booking" },
  { key: "tournaments", label: "Tournaments & NRR" },
  { key: "admin", label: "Tenant Admin" },
];

export function Navbar({ active, onSelect }: NavbarProps) {
  return (
    <header className="navbar">
      <div className="brand">
        <span className="brand-dot" />
        <span>DPS CricOps</span>
      </div>
      <nav className="nav-tabs" aria-label="Main navigation">
        {TABS.map((t) => (
          <button
            key={t.key}
            className={`tab-btn ${active === t.key ? "active" : ""}`}
            onClick={() => onSelect(t.key)}
            type="button"
          >
            {t.label}
          </button>
        ))}
      </nav>
    </header>
  );
}

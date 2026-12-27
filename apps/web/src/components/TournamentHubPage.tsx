import { formatNRR } from "../lib/api";

const STANDINGS = [
  { team: "Royal Strikers", p: 4, w: 3, l: 1, pts: 6, nrr: 1.425 },
  { team: "Thunder XI", p: 4, w: 3, l: 1, pts: 6, nrr: 0.882 },
  { team: "Spartans CC", p: 4, w: 2, l: 2, pts: 4, nrr: -0.215 },
  { team: "Metro Knights", p: 4, w: 0, l: 4, pts: 0, nrr: -1.94 },
];

export function TournamentHubPage() {
  return (
    <section>
      <div className="card">
        <h2>Monsoon Corporate T20 Cup — Standings (ICC All-Out NRR)</h2>
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Team</th>
              <th>P</th>
              <th>W</th>
              <th>L</th>
              <th>PTS</th>
              <th>NRR</th>
            </tr>
          </thead>
          <tbody>
            {STANDINGS.map((row, idx) => (
              <tr key={row.team}>
                <td>{idx + 1}</td>
                <td style={{ fontWeight: 700 }}>{row.team}</td>
                <td>{row.p}</td>
                <td>{row.w}</td>
                <td>{row.l}</td>
                <td>
                  <strong>{row.pts}</strong>
                </td>
                <td style={{ color: row.nrr >= 0 ? "var(--accent)" : "var(--danger)" }}>
                  {formatNRR(row.nrr)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h3>Knockout Bracket Preview</h3>
        <div className="grid-2">
          <div className="kpi">
            <div className="kpi-label">Semi-Final 1</div>
            <div style={{ fontWeight: 700, marginTop: 6 }}>Royal Strikers vs Metro Knights</div>
          </div>
          <div className="kpi">
            <div className="kpi-label">Semi-Final 2</div>
            <div style={{ fontWeight: 700, marginTop: 6 }}>Thunder XI vs Spartans CC</div>
          </div>
        </div>
      </div>
    </section>
  );
}

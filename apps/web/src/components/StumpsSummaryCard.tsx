export interface SummaryBatter {
  player_id: string;
  runs: number;
  balls: number;
  is_out: boolean;
}

export interface SummaryBowler {
  player_id: string;
  overs_display: string;
  runs: number;
  wickets: number;
}

export interface SummaryInnings {
  innings_number: number;
  runs: number;
  wickets: number;
  overs_display: string;
  batters: SummaryBatter[];
  bowlers: SummaryBowler[];
}

export interface SummarySnapshot {
  match_id: string;
  status: string;
  result_text: string | null;
  team_a_name?: string;
  team_b_name?: string;
  innings: SummaryInnings[];
}

interface Props {
  snapshot: SummarySnapshot;
  getTeamName: (inningsNumber: number) => string;
  dateLabel?: string;
  brandName?: string;
}

/**
 * Stumps-style dark-slate & teal Match Summary broadcast graphic card.
 */
export function StumpsSummaryCard({
  snapshot,
  getTeamName,
  dateLabel,
  brandName = "DPS CRICOPS",
}: Props) {
  const shortId = snapshot.match_id.slice(0, 8);
  const displayDate =
    dateLabel ||
    new Date().toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" });
  const bannerText =
    snapshot.result_text ||
    (snapshot.status === "INNINGS_BREAK"
      ? "Innings Break — Match in progress"
      : `${snapshot.team_a_name || "Team A"} vs ${snapshot.team_b_name || "Team B"} • ${snapshot.status}`);

  return (
    <div className="stumps-graphic-wrap">
      <div className="stumps-graphic-card">
        {/* Diagonal teal header ribbon */}
        <div className="stumps-graphic-header">
          <div className="stumps-graphic-ribbon-tl" />
          <div className="stumps-graphic-ribbon-tr" />
          <div className="stumps-graphic-header-inner">
            <div>
              <div className="stumps-graphic-title">SUMMARY</div>
              <div className="stumps-graphic-id">#{shortId}</div>
            </div>
            <div className="stumps-graphic-brand">{brandName}</div>
          </div>
        </div>

        {/* Innings blocks */}
        <div className="stumps-graphic-body">
          {snapshot.innings.map((inn) => {
            const topBatters = [...inn.batters]
              .sort((a, b) => b.runs - a.runs || a.balls - b.balls)
              .slice(0, 3);
            const topBowlers = [...inn.bowlers]
              .sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)
              .slice(0, 3);
            const rowCount = Math.max(topBatters.length, topBowlers.length, 3);

            return (
              <div key={inn.innings_number} className="stumps-graphic-inn">
                <div className="stumps-graphic-inn-head">
                  <div className="stumps-graphic-team">
                    {getTeamName(inn.innings_number).toUpperCase()}
                  </div>
                  <div className="stumps-graphic-overs">
                    <span>Overs</span> <strong>{inn.overs_display}</strong>
                  </div>
                  <div className="stumps-graphic-score">
                    {inn.runs}-{inn.wickets}
                  </div>
                </div>

                <div className="stumps-graphic-rows">
                  {Array.from({ length: rowCount }).map((_, idx) => {
                    const bat = topBatters[idx];
                    const bowl = topBowlers[idx];
                    return (
                      <div
                        key={idx}
                        className={`stumps-graphic-row ${idx % 2 === 1 ? "alt" : ""}`}
                      >
                        <div className="stumps-graphic-cell bat">
                          <span className="stumps-graphic-player">{bat ? bat.player_id : "—"}</span>
                          <span className="stumps-graphic-stat">
                            {bat ? `${bat.runs}${bat.is_out ? "" : "*"} (${bat.balls})` : ""}
                          </span>
                        </div>
                        <div className="stumps-graphic-cell bowl">
                          <span className="stumps-graphic-player">
                            {bowl ? bowl.player_id : "—"}
                          </span>
                          <span className="stumps-graphic-stat">
                            {bowl ? `${bowl.wickets} - ${bowl.runs}` : ""}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {/* Full-width teal result banner */}
        <div className="stumps-graphic-result">{bannerText}</div>
      </div>

      {/* Bottom date / brand bar */}
      <div className="stumps-graphic-footer">
        <span className="stumps-graphic-date">{displayDate}</span>
        <span className="stumps-graphic-chevron" />
        <span className="stumps-graphic-foot-brand">dpscricops</span>
      </div>
    </div>
  );
}

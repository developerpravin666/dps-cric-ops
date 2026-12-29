export interface PdfBatter {
  player_id: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strike_rate: number;
  is_out: boolean;
  dismissal_text: string;
}

export interface PdfBowler {
  player_id: string;
  overs_display: string;
  maidens: number;
  runs: number;
  wickets: number;
  wides: number;
  no_balls: number;
  economy: number;
}

export interface PdfInnings {
  innings_number: number;
  runs: number;
  wickets: number;
  overs_display: string;
  overs_limit: number;
  crr: number;
  extras: {
    total: number;
    wides: number;
    no_balls: number;
    byes: number;
    leg_byes: number;
    penalties: number;
  };
  batters: PdfBatter[];
  bowlers: PdfBowler[];
  fall_of_wickets: string[];
}

export interface PdfOverGroup {
  innings_number: number;
  over_number: number;
  overs_label?: string;
  bowler_id: string;
  bowler_figures?: string;
  batters_line?: { name: string; score: string }[];
  runs_in_over: number;
  wickets_in_over: number;
  score_after: string;
  balls: { label: string; kind: string }[];
}

export interface PdfBowlerExtras {
  zeros: number;
  fours: number;
  sixes: number;
}

export interface PdfMatchSnapshot {
  match_id: string;
  status: string;
  result_text: string | null;
  team_a_name?: string;
  team_b_name?: string;
  venue_name?: string | null;
  toss_winner_name?: string | null;
  toss_decision?: string | null;
  round_label?: string | null;
  rules: {
    match_format: string;
    overs_per_innings: number;
    balls_per_over: number;
    players_per_side: number;
  };
  innings: PdfInnings[];
}

function esc(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatExtrasBreakdown(ex: PdfInnings["extras"]): string {
  const parts: string[] = [];
  if (ex.wides) parts.push(`WD ${ex.wides}`);
  if (ex.no_balls) parts.push(`NB ${ex.no_balls}`);
  if (ex.byes) parts.push(`B ${ex.byes}`);
  if (ex.leg_byes) parts.push(`LB ${ex.leg_byes}`);
  if (ex.penalties) parts.push(`P ${ex.penalties}`);
  return parts.length ? `( ${parts.join(" | ")} )` : "( 0 )";
}

function ordinalInnings(n: number): string {
  if (n === 1) return "1st Innings Scorecard";
  if (n === 2) return "2nd Innings Scorecard";
  if (n === 3) return "Super Over 1 Scorecard";
  if (n === 4) return "Super Over 2 Scorecard";
  return `Innings ${n} Scorecard`;
}

/**
 * Generates a Stumps-style printable multi-page Match Report PDF view:
 *  - Page 1: Match Report header, Result/MVP, Match Information, Match Summary
 *  - Page 2+: Full Scorecard for each innings (Batting, Extras, FOW, Bowling)
 *  - Final pages: Over Comparison side-by-side cards
 */
export function exportMatchReportPdf(params: {
  snapshot: PdfMatchSnapshot;
  getTeamName: (inningsNumber: number) => string;
  oversByInnings?: Map<number, PdfOverGroup[]>;
  bowlerExtrasByInnings?: Map<number, Map<string, PdfBowlerExtras>>;
  mvpName?: string | null;
  dateLabel?: string;
}): boolean {
  const { snapshot, getTeamName, oversByInnings, bowlerExtrasByInnings, mvpName, dateLabel } = params;
  const win = window.open("", "_blank", "width=980,height=780");
  if (!win) {
    return false;
  }

  const shortId = snapshot.match_id.slice(0, 8);
  const when =
    dateLabel ||
    new Date().toLocaleString(undefined, {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });

  const tossText = snapshot.toss_winner_name
    ? `${snapshot.toss_winner_name} Opted To ${
        snapshot.toss_decision === "bowl" ? "Bowl" : "Bat"
      }`
    : "—";

  const summaryHtml = snapshot.innings
    .map((inn) => {
      const topBat = [...inn.batters]
        .sort((a, b) => b.runs - a.runs || a.balls - b.balls)
        .slice(0, 3);
      const topBowl = [...inn.bowlers]
        .sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)
        .slice(0, 3);
      const rows = Math.max(topBat.length, topBowl.length, 3);
      const rowHtml = Array.from({ length: rows })
        .map((_, idx) => {
          const b = topBat[idx];
          const bw = topBowl[idx];
          return `
            <tr>
              <td class="name">${b ? esc(b.player_id) : "—"}</td>
              <td class="stat teal">${b ? `${b.runs}${b.is_out ? "" : "*"}(${b.balls})` : ""}</td>
              <td class="spacer"></td>
              <td class="name">${bw ? esc(bw.player_id) : "—"}</td>
              <td class="stat teal">${bw ? `${bw.wickets}-${bw.runs}` : ""}</td>
            </tr>`;
        })
        .join("");

      return `
        <div class="sum-inn">
          <div class="sum-inn-head">
            <span class="team-teal">${esc(getTeamName(inn.innings_number).toUpperCase())}</span>
            <span class="score-teal">${inn.runs}-${inn.wickets} (${esc(inn.overs_display)})</span>
          </div>
          <table class="sum-table">${rowHtml}</table>
        </div>`;
    })
    .join("");

  const scorecardsHtml = snapshot.innings
    .map((inn) => {
      const batRows = inn.batters
        .map(
          (b) => `
          <tr>
            <td class="bold">${esc(b.player_id)}</td>
            <td class="muted">${esc(b.dismissal_text)}</td>
            <td class="num bold">${b.runs}</td>
            <td class="num">${b.balls}</td>
            <td class="num">${b.fours}</td>
            <td class="num">${b.sixes}</td>
            <td class="num">${b.strike_rate.toFixed(1)}</td>
          </tr>`
        )
        .join("");

      const exMap = bowlerExtrasByInnings?.get(inn.innings_number);
      const bowlRows = inn.bowlers
        .map((bw) => {
          const bx = exMap?.get(bw.player_id) || { zeros: 0, fours: 0, sixes: 0 };
          return `
          <tr>
            <td class="bold">${esc(bw.player_id)}</td>
            <td class="num">${esc(bw.overs_display)}</td>
            <td class="num">${bw.maidens}</td>
            <td class="num">${bw.runs}</td>
            <td class="num bold">${bw.wickets}</td>
            <td class="num">${bw.economy.toFixed(1)}</td>
            <td class="num">${bx.zeros}</td>
            <td class="num">${bx.fours}</td>
            <td class="num">${bx.sixes}</td>
            <td class="num">${bw.wides}</td>
            <td class="num">${bw.no_balls}</td>
          </tr>`;
        })
        .join("");

      const fowHtml =
        inn.fall_of_wickets.length > 0
          ? `<div class="fow-block"><div class="section-sub">Fall Of Wickets</div><div class="fow-text">${esc(
              inn.fall_of_wickets.join(", ")
            )}</div></div>`
          : "";

      return `
        <div class="page-break">
          <div class="page-content">
            <h2 class="section-title">${esc(ordinalInnings(inn.innings_number))}</h2>

            <div class="soft-card">
              <table class="sc-table">
                <thead>
                  <tr>
                    <th class="team-teal" colspan="2">${esc(
                      getTeamName(inn.innings_number).toUpperCase()
                    )}</th>
                    <th class="num team-teal">R</th>
                    <th class="num team-teal">B</th>
                    <th class="num team-teal">4s</th>
                    <th class="num team-teal">6s</th>
                    <th class="num team-teal">SR</th>
                  </tr>
                </thead>
                <tbody>${batRows || `<tr><td colspan="7" class="muted">No batting data.</td></tr>`}</tbody>
              </table>

              <div class="totals-grid">
                <div><strong>Extras</strong> <span class="muted">${esc(
                  formatExtrasBreakdown(inn.extras)
                )}</span></div>
                <div class="bold">${inn.extras.total}</div>
                <div><strong>Overs</strong></div>
                <div class="bold">${esc(inn.overs_display)}</div>
                <div><strong>Total</strong></div>
                <div class="bold">${inn.runs}/${inn.wickets}</div>
                <div><strong>Run Rate</strong></div>
                <div class="bold">${inn.crr.toFixed(1)}</div>
              </div>

              ${fowHtml}
            </div>

            <div class="soft-card" style="margin-top:18px;">
              <table class="sc-table">
                <thead>
                  <tr>
                    <th class="team-teal">Bowler</th>
                    <th class="num team-teal">O</th>
                    <th class="num team-teal">M</th>
                    <th class="num team-teal">R</th>
                    <th class="num team-teal">W</th>
                    <th class="num team-teal">Eco</th>
                    <th class="num team-teal">0s</th>
                    <th class="num team-teal">4s</th>
                    <th class="num team-teal">6s</th>
                    <th class="num team-teal">Wd</th>
                    <th class="num team-teal">NB</th>
                  </tr>
                </thead>
                <tbody>${bowlRows || `<tr><td colspan="11" class="muted">No bowling data.</td></tr>`}</tbody>
              </table>
            </div>
          </div>
          <div class="pdf-footer">
            <span>Generated by DPS CricOps • Match ID #${esc(shortId)}</span>
            <span class="foot-brand">Match report created from <strong>DPS CRICOPS</strong></span>
          </div>
        </div>`;
    })
    .join("");

  let oversHtml = "";
  if (oversByInnings && oversByInnings.size > 0) {
    const inn1Overs = oversByInnings.get(1) || [];
    const inn2Overs = oversByInnings.get(2) || [];
    const maxLen = Math.max(inn1Overs.length, inn2Overs.length);
    if (maxLen > 0) {
      const renderOverCard = (ov?: PdfOverGroup) => {
        if (!ov) return `<div class="over-empty"></div>`;
        const ballsText = ov.balls
          .map((b) => `<span class="ov-ball ${b.kind}">${esc(b.label)}</span>`)
          .join("");
        const batsHtml = (ov.batters_line || [])
          .map(
            (bl) =>
              `<div class="ov-bat-line"><span>${esc(bl.name)}</span><span>${esc(bl.score)}</span></div>`
          )
          .join("");
        return `
          <div class="over-card">
            <div class="ov-balls">${ballsText}</div>
            <div class="ov-mid-grid">
              <div class="ov-bat-col">${batsHtml}</div>
              <div class="ov-bowl-col">
                <div class="ov-bowl-name">${esc(ov.bowler_id)}</div>
                ${ov.bowler_figures ? `<div class="ov-bowl-fig">${esc(ov.bowler_figures)}</div>` : ""}
              </div>
            </div>
            <div class="ov-foot">
              <span class="team-teal">Overs ${esc(ov.overs_label || ov.over_number)}</span>
              <span>Runs <strong>${ov.runs_in_over}</strong></span>
              <span class="team-teal">Score ${esc(ov.score_after.replace("/", "-"))}</span>
            </div>
          </div>`;
      };

      const rows = Array.from({ length: maxLen })
        .map(
          (_, i) => `
          <div class="ov-row">
            ${renderOverCard(inn1Overs[i])}
            ${renderOverCard(inn2Overs[i])}
          </div>`
        )
        .join("");

      oversHtml = `
        <div class="page-break">
          <div class="page-content">
            <h2 class="section-title" style="text-align:center;">Over Comparison</h2>
            <div class="ov-head-row">
              <strong>${esc(getTeamName(1).toUpperCase())}</strong>
              <strong>${esc(getTeamName(2).toUpperCase())}</strong>
            </div>
            ${rows}
          </div>
          <div class="pdf-footer">
            <span>Generated by DPS CricOps • Match ID #${esc(shortId)}</span>
            <span class="foot-brand">Match report created from <strong>DPS CRICOPS</strong></span>
          </div>
        </div>`;
    }
  }

  const teamPillsHtml = snapshot.innings
    .map(
      (inn) => `
      <div class="top-team-row">
        <div class="team-avatar">${esc(getTeamName(inn.innings_number).slice(0, 2).toUpperCase())}</div>
        <div>
          <div class="team-teal bold">${esc(getTeamName(inn.innings_number).toUpperCase())}</div>
          <div class="bold">${inn.runs}-${inn.wickets} in ${esc(inn.overs_display)} overs</div>
        </div>
      </div>`
    )
    .join("");

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Match Report - ${esc(snapshot.team_a_name)} vs ${esc(snapshot.team_b_name)}</title>
  <style>
    @page { size: A4; margin: 14mm 12mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: #111827;
      background: #ffffff;
      font-size: 12px;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .page-content { min-height: 245mm; }
    .page-break { page-break-before: always; padding-top: 2mm; }
    h1.report-title { font-size: 26px; font-weight: 800; color: #0f766e; margin: 0 0 16px; }
    h2.section-title { font-size: 15px; font-weight: 800; color: #0f766e; margin: 18px 0 10px; }
    .soft-card {
      background: #f4f6f7;
      border-radius: 14px;
      padding: 16px 18px;
    }
    .top-grid { display: grid; grid-template-columns: 1.35fr 1fr; gap: 14px; }
    .top-team-row { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; }
    .top-team-row:last-child { margin-bottom: 0; }
    .team-avatar {
      width: 44px; height: 44px; border-radius: 999px;
      background: #0d9488; color: #ffffff; font-weight: 900; font-size: 15px;
      display: flex; align-items: center; justify-content: center; flex-shrink: 0;
    }
    .team-teal { color: #0f766e; }
    .score-teal { color: #0f766e; font-weight: 800; }
    .teal { color: #0f766e; }
    .bold { font-weight: 700; }
    .muted { color: #64748b; }
    .result-lbl { font-size: 11px; color: #0f766e; font-weight: 700; margin-bottom: 3px; }
    .result-val { font-size: 13px; font-weight: 700; margin-bottom: 12px; }
    .info-table { width: 100%; border-collapse: collapse; }
    .info-table td { padding: 6px 4px; font-size: 12.5px; }
    .info-table td:first-child { color: #334155; width: 38%; }
    .info-table td:last-child { font-weight: 600; }
    .sum-inn { margin-bottom: 14px; }
    .sum-inn:last-child { margin-bottom: 0; }
    .sum-inn-head {
      display: flex; justify-content: space-between; font-weight: 800;
      font-size: 12.5px; padding-bottom: 6px; border-bottom: 1px solid #d1d5db; margin-bottom: 6px;
    }
    .sum-table { width: 100%; border-collapse: collapse; }
    .sum-table td { padding: 4px 2px; font-size: 12px; }
    .sum-table td.stat { text-align: right; font-weight: 700; width: 16%; }
    .sum-table td.spacer { width: 6%; }
    .sc-table { width: 100%; border-collapse: collapse; }
    .sc-table th, .sc-table td { padding: 7px 6px; text-align: left; border-bottom: 1px solid #e5e7eb; }
    .sc-table th.num, .sc-table td.num { text-align: right; width: 42px; }
    .totals-grid {
      display: grid; grid-template-columns: 2.2fr 0.7fr 0.9fr 0.7fr;
      gap: 6px 10px; margin-top: 12px; padding-top: 10px; border-top: 1px solid #cbd5e1;
      font-size: 12px;
    }
    .fow-block { margin-top: 14px; }
    .section-sub { color: #0f766e; font-weight: 800; font-size: 12px; margin-bottom: 4px; }
    .fow-text { color: #334155; font-size: 11.5px; line-height: 1.5; }
    .ov-head-row { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 10px; text-align: center; }
    .ov-row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 8px; page-break-inside: avoid; }
    .over-card { background: #f4f6f7; border-radius: 10px; padding: 8px 10px; }
    .ov-balls { display: flex; gap: 5px; flex-wrap: wrap; margin-bottom: 5px; }
    .ov-ball { font-size: 10.5px; font-weight: 800; padding: 1px 5px; border-radius: 4px; background: #e2e8f0; }
    .ov-ball.wicket { background: #fee2e2; color: #b91c1c; }
    .ov-ball.four { background: #dbeafe; color: #1d4ed8; }
    .ov-ball.six { background: #f3e8ff; color: #7e22ce; }
    .ov-ball.extra { background: #fef3c7; color: #b45309; }
    .ov-mid-grid {
      display: grid; grid-template-columns: 1.25fr 1fr; gap: 8px;
      font-size: 10px; color: #334155; margin-bottom: 5px;
    }
    .ov-bat-line { display: flex; justify-content: space-between; gap: 6px; padding: 1px 0; }
    .ov-bowl-col { text-align: left; padding-left: 6px; border-left: 1px solid #e2e8f0; }
    .ov-bowl-name { font-weight: 600; color: #1e293b; }
    .ov-bowl-fig { font-size: 9.5px; color: #64748b; }
    .ov-foot { display: flex; justify-content: space-between; font-size: 11px; border-top: 1px solid #d1d5db; padding-top: 4px; }
    .pdf-footer {
      display: flex; justify-content: space-between; align-items: center;
      font-size: 10px; color: #64748b; border-top: 1px solid #e5e7eb; padding-top: 8px; margin-top: 12px;
    }
    .foot-brand strong { color: #0f172a; }
    @media print { .no-print { display: none; } }
  </style>
</head>
<body>
  <div class="page-content">
    <div style="display:flex;justify-content:space-between;align-items:center;">
      <h1 class="report-title">Match Report</h1>
      <button class="no-print" onclick="window.print()" style="padding:8px 14px;border-radius:8px;border:none;background:#0f766e;color:#fff;font-weight:700;cursor:pointer;">Save / Print PDF</button>
    </div>

    <div class="top-grid">
      <div class="soft-card">${teamPillsHtml}</div>
      <div class="soft-card">
        <div class="result-lbl">Result</div>
        <div class="result-val">${esc(snapshot.result_text || snapshot.status)}</div>
        <div class="result-lbl">Player Of The Match</div>
        <div class="bold">${esc(mvpName || "—")}</div>
      </div>
    </div>

    <h2 class="section-title">Match Information</h2>
    <div class="soft-card">
      <table class="info-table">
        <tr><td>Match Title</td><td>${esc(snapshot.round_label || "Open Match")}</td></tr>
        <tr><td>Match Format</td><td>${esc(snapshot.rules.match_format)}</td></tr>
        <tr><td>Playing</td><td>${snapshot.rules.players_per_side} Per Side</td></tr>
        <tr><td>Overs</td><td>${snapshot.rules.overs_per_innings}</td></tr>
        <tr><td>Venue</td><td>${esc(snapshot.venue_name || "—")}</td></tr>
        <tr><td>Date &amp; Time</td><td>${esc(when)}</td></tr>
        <tr><td>Toss</td><td>${esc(tossText)}</td></tr>
        <tr><td>Match ID</td><td>${esc(shortId)}</td></tr>
      </table>
    </div>

    <h2 class="section-title">Match Summary</h2>
    <div class="soft-card">${summaryHtml}</div>
  </div>

  <div class="pdf-footer">
    <span>Generated by DPS CricOps • Match ID #${esc(shortId)}</span>
    <span class="foot-brand">Match report created from <strong>DPS CRICOPS</strong></span>
  </div>

  ${scorecardsHtml}
  ${oversHtml}

  <script>
    window.addEventListener('load', function () {
      setTimeout(function () { window.print(); }, 250);
    });
  </script>
</body>
</html>`;

  win.document.open();
  win.document.write(html);
  win.document.close();
  return true;
}

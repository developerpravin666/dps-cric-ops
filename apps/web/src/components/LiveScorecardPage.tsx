import { useState } from "react";
import { computeCRR, computeRRR, formatOvers } from "../lib/api";
import type { OverBallBadge } from "../types";

interface BallRecord {
  label: string;
  kind: OverBallBadge["kind"];
  runs: number;
  isLegal: boolean;
  isWicket?: boolean;
  isFreeHitNext?: boolean;
}

const INITIAL_BALLS: BallRecord[] = [
  { label: "1", kind: "run", runs: 1, isLegal: true },
  { label: "4", kind: "four", runs: 4, isLegal: true },
  { label: "0", kind: "dot", runs: 0, isLegal: true },
  { label: "Wd", kind: "extra", runs: 1, isLegal: false },
  { label: "6", kind: "six", runs: 6, isLegal: true },
];

export function LiveScorecardPage() {
  const [balls, setBalls] = useState<BallRecord[]>(INITIAL_BALLS);
  const baseRuns = 113;
  const baseWickets = 3;
  const baseLegalBalls = 82; // 13.4 overs
  const target = 165;
  const oversLimit = 20;

  const addedRuns = balls.reduce((acc, b) => acc + b.runs, 0);
  const addedWickets = balls.filter((b) => b.isWicket).length;
  const addedLegalBalls = balls.filter((b) => b.isLegal).length;

  const totalRuns = baseRuns + addedRuns;
  const totalWickets = baseWickets + addedWickets;
  const totalLegalBalls = baseLegalBalls + addedLegalBalls;
  const freeHit = balls[balls.length - 1]?.isFreeHitNext ?? false;

  const pushBall = (ball: BallRecord) => setBalls((prev) => [...prev, ball]);
  const undoBall = () => setBalls((prev) => prev.slice(0, -1));

  return (
    <section>
      <div className="card score-hero">
        <div>
          <span className="live-pill">
            ● LIVE • T20 • {freeHit ? "FREE HIT" : "INNINGS 2"}
          </span>
          <div className="score-main">
            {totalRuns}/{totalWickets}
          </div>
          <div className="score-meta">
            <span>
              Overs: <strong>{formatOvers(totalLegalBalls)}/{oversLimit}</strong>
            </span>
            <span>
              CRR: <strong>{computeCRR(totalRuns, totalLegalBalls)}</strong>
            </span>
            <span>
              RRR: <strong>{computeRRR(target, totalRuns, totalLegalBalls, oversLimit)}</strong>
            </span>
            <span>
              Target: <strong>{target}</strong>
            </span>
            <span>
              Need <strong>{Math.max(0, target - totalRuns)}</strong> off{" "}
              <strong>{Math.max(0, oversLimit * 6 - totalLegalBalls)}</strong>
            </span>
          </div>
        </div>
        <div>
          <div className="kpi-label">Royal Strikers vs Thunder XI</div>
          <div style={{ marginTop: 6, color: "var(--muted)", fontSize: "0.9rem" }}>
            Partnership: <strong>{34 + addedRuns} ({21 + addedLegalBalls})</strong>
          </div>
          <div className="over-strip">
            {balls.map((b, i) => (
              <span key={i} className={`ball-badge ${b.kind}`}>
                {b.label}
              </span>
            ))}
          </div>
        </div>
      </div>

      <div className="card">
        <div className="kpi-label">Stumps-Style Quick Scorer Preview (Local Replay)</div>
        <div className="pad-row">
          {[0, 1, 2, 3, 4, 6].map((r) => (
            <button
              key={r}
              type="button"
              className="pad-btn"
              onClick={() =>
                pushBall({
                  label: String(r),
                  kind: r === 4 ? "four" : r === 6 ? "six" : r === 0 ? "dot" : "run",
                  runs: r,
                  isLegal: true,
                })
              }
            >
              {r}
            </button>
          ))}
          <button
            type="button"
            className="pad-btn"
            onClick={() => pushBall({ label: "Wd", kind: "extra", runs: 1, isLegal: false })}
          >
            WD
          </button>
          <button
            type="button"
            className="pad-btn"
            onClick={() =>
              pushBall({ label: "Nb", kind: "extra", runs: 1, isLegal: false, isFreeHitNext: true })
            }
          >
            NB
          </button>
          <button
            type="button"
            className="pad-btn"
            onClick={() => pushBall({ label: "1Lb", kind: "extra", runs: 1, isLegal: true })}
          >
            LB
          </button>
          <button
            type="button"
            className="pad-btn wicket"
            onClick={() =>
              pushBall({ label: "W", kind: "wicket", runs: 0, isLegal: true, isWicket: true })
            }
          >
            WICKET
          </button>
          <button type="button" className="pad-btn" onClick={undoBall}>
            UNDO
          </button>
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <h3>Current Batting</h3>
          <table>
            <thead>
              <tr>
                <th>Batter</th>
                <th>R</th>
                <th>B</th>
                <th>4s</th>
                <th>6s</th>
                <th>SR</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  R. Sharma <span className="badge-striker">*</span>
                </td>
                <td>{42 + addedRuns}</td>
                <td>{28 + addedLegalBalls}</td>
                <td>4</td>
                <td>2</td>
                <td>{(((42 + addedRuns) / Math.max(1, 28 + addedLegalBalls)) * 100).toFixed(1)}</td>
              </tr>
              <tr>
                <td>V. Iyer</td>
                <td>19</td>
                <td>15</td>
                <td>2</td>
                <td>0</td>
                <td>126.7</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="card">
          <h3>Bowling Attack</h3>
          <table>
            <thead>
              <tr>
                <th>Bowler</th>
                <th>O</th>
                <th>M</th>
                <th>R</th>
                <th>W</th>
                <th>ECO</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>M. Siraj *</td>
                <td>{formatOvers(18 + addedLegalBalls)}</td>
                <td>0</td>
                <td>{24 + addedRuns}</td>
                <td>{1 + addedWickets}</td>
                <td>{computeCRR(24 + addedRuns, 18 + addedLegalBalls)}</td>
              </tr>
              <tr>
                <td>A. Patel</td>
                <td>4.0</td>
                <td>1</td>
                <td>22</td>
                <td>2</td>
                <td>5.50</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

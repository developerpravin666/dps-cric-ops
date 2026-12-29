export interface ShotZone {
  key: string;
  label: string;
  short: string;
  angle: number;
  x: number;
  y: number;
}

/**
 * 8 classic cricket fielding regions around the ground (right-hand batter view:
 * off-side on the left, leg-side on the right, bowler's end at the bottom).
 */
export const SHOT_ZONES: ShotZone[] = [
  { key: "THIRD_MAN", label: "Third Man", short: "3rd Man", angle: 315, x: 88, y: 74 },
  { key: "FINE_LEG", label: "Fine Leg", short: "Fine Leg", angle: 45, x: 212, y: 74 },
  { key: "SQUARE_LEG", label: "Square Leg", short: "Sq. Leg", angle: 90, x: 244, y: 138 },
  { key: "MID_WICKET", label: "Mid-wicket", short: "Mid-wkt", angle: 125, x: 226, y: 206 },
  { key: "MID_ON", label: "Mid-on", short: "Mid-on", angle: 155, x: 182, y: 246 },
  { key: "MID_OFF", label: "Mid-off", short: "Mid-off", angle: 205, x: 118, y: 246 },
  { key: "COVER", label: "Cover", short: "Cover", angle: 235, x: 74, y: 206 },
  { key: "POINT", label: "Point", short: "Point", angle: 270, x: 56, y: 138 },
];

interface Props {
  runs: number;
  striker: string;
  onSelectZone: (zone: ShotZone) => void;
  onSkip: () => void;
  onCancel: () => void;
}

export function WagonWheelModal({ runs, striker, onSelectZone, onSkip, onCancel }: Props) {
  const runLabel = runs === 4 ? "FOUR (4)" : runs === 6 ? "SIX (6)" : `${runs} ${runs === 1 ? "run" : "runs"}`;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={onCancel}>
      <div className="modal-card wagon-modal" onClick={(e) => e.stopPropagation()}>
        <div className="row-between" style={{ marginBottom: 8 }}>
          <div>
            <h3 style={{ margin: 0 }}>
              Shot Direction — <span style={{ color: "var(--accent)" }}>{runLabel}</span>
            </h3>
            <div style={{ fontSize: "0.8rem", color: "var(--muted)", marginTop: 2 }}>
              Tap where <strong>{striker || "batter"}</strong> hit the ball
            </div>
          </div>
          <button type="button" className="tab-btn" onClick={onCancel}>
            ✕
          </button>
        </div>

        <div className="wagon-wheel-wrap">
          <svg
            viewBox="0 0 300 300"
            className="wagon-svg"
            role="img"
            aria-label="Cricket ground shot direction selector"
          >
            {/* Outfield */}
            <circle cx="150" cy="150" r="142" className="wagon-outfield" />
            {/* Inner 30-yard circle */}
            <circle cx="150" cy="150" r="76" className="wagon-inner" />
            {/* Crosshair dividing lines */}
            <line x1="150" y1="8" x2="150" y2="292" className="wagon-guide" />
            <line x1="8" y1="150" x2="292" y2="150" className="wagon-guide" />
            {/* Pitch strip */}
            <rect x="140" y="114" width="20" height="72" rx="4" className="wagon-pitch" />
            {/* Batter marker */}
            <circle cx="150" cy="126" r="5" className="wagon-batter-dot" />
            <text x="150" y="106" textAnchor="middle" className="wagon-side-lbl">
              OFF ← &nbsp; → LEG
            </text>

            {/* Interactive fielding zone buttons */}
            {SHOT_ZONES.map((z) => (
              <g
                key={z.key}
                className="wagon-zone-group"
                onClick={() => onSelectZone(z)}
              >
                <circle cx={z.x} cy={z.y} r="30" className="wagon-zone-circle" />
                <text x={z.x} y={z.y + 4} textAnchor="middle" className="wagon-zone-text">
                  {z.short}
                </text>
              </g>
            ))}
          </svg>
        </div>

        <div className="row-between" style={{ marginTop: 12 }}>
          <button type="button" className="pad-btn" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="pad-btn primary" onClick={onSkip}>
            Skip Direction →
          </button>
        </div>
      </div>
    </div>
  );
}

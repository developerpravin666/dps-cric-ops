export interface OverBallBadge {
  event_id: string;
  label: string;
  kind: "dot" | "run" | "four" | "six" | "wicket" | "extra";
  is_legal: boolean;
  runs_total: number;
}

export interface BatterRow {
  player_id: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  is_out: boolean;
  dismissal_text: string;
  is_on_strike: boolean;
}

export interface BowlerRow {
  player_id: string;
  overs_display: string;
  maidens: number;
  runs: number;
  wickets: number;
}

export interface DemoScoreState {
  runs: number;
  wickets: number;
  legalBalls: number;
  ballsPerOver: number;
  oversLimit: number;
  target: number | null;
  striker: string;
  nonStriker: string;
  bowler: string;
  partnershipRuns: number;
  partnershipBalls: number;
  isFreeHit: boolean;
  overBalls: OverBallBadge[];
  batters: Record<string, BatterRow>;
  bowlers: Record<string, BowlerRow>;
}

export type ExtraType = "NONE" | "WIDE" | "NO_BALL" | "BYE" | "LEG_BYE" | "PENALTY";

export type DismissalType =
  | "BOWLED"
  | "CAUGHT"
  | "LBW"
  | "RUN_OUT"
  | "STUMPED"
  | "HIT_WICKET"
  | "RETIRED_HURT"
  | "RETIRED_OUT"
  | "OBSTRUCTING_FIELD";

export type BallEventType =
  | "DELIVERY"
  | "UNDO"
  | "EDIT"
  | "SWAP_STRIKE"
  | "CHANGE_BOWLER"
  | "RETIRE_HURT"
  | "END_INNINGS"
  | "START_SUPER_OVER"
  | "REVISE_TARGET";

export interface MatchRulesConfig {
  match_format: string;
  overs_per_innings: number;
  balls_per_over: number;
  players_per_side: number;
  allow_consecutive_overs: boolean;
  free_hit_on_no_ball: boolean;
  wide_penalty_runs: number;
  no_ball_penalty_runs: number;
  penalty_runs_default: number;
}

export interface BallEventInput {
  client_event_id: string;
  event_type?: BallEventType;
  innings_number: number;
  striker_id: string;
  non_striker_id: string;
  bowler_id: string;
  runs_off_bat?: number;
  extra_type?: ExtraType;
  extra_runs?: number;
  overthrow_runs?: number;
  is_wicket?: boolean;
  dismissal_type?: DismissalType | null;
  dismissed_batter_id?: string | null;
  fielder_id?: string | null;
  next_batter_id?: string | null;
  replaces_event_id?: string | null;
  revised_target?: number | null;
  revised_overs?: number | null;
  allow_consecutive_override?: boolean;
  commentary?: string | null;
}

export interface BatterLine {
  player_id: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strike_rate: number;
  is_out: boolean;
  dismissal_text: string;
  is_on_strike: boolean;
}

export interface BowlerLine {
  player_id: string;
  overs_display: string;
  legal_balls: number;
  maidens: number;
  runs: number;
  wickets: number;
  wides: number;
  no_balls: number;
  economy: number;
}

export interface OverBallBadge {
  event_id: string;
  client_event_id: string;
  label: string;
  kind: "dot" | "run" | "four" | "six" | "wicket" | "extra";
  is_legal: boolean;
  runs_total: number;
}

export interface PartnershipSnapshot {
  runs: number;
  balls: number;
  batter_one_id: string;
  batter_two_id: string;
}

export interface InningsSnapshot {
  innings_number: number;
  runs: number;
  wickets: number;
  legal_balls: number;
  overs_display: string;
  overs_limit: number;
  balls_per_over: number;
  crr: number;
  rrr: number | null;
  target: number | null;
  required_runs: number | null;
  balls_remaining: number | null;
  is_free_hit: boolean;
  is_complete: boolean;
  extras: {
    total: number;
    wides: number;
    no_balls: number;
    byes: number;
    leg_byes: number;
    penalties: number;
  };
  striker_id: string | null;
  non_striker_id: string | null;
  current_bowler_id: string | null;
  last_over_bowler_id: string | null;
  needs_next_bowler: boolean;
  needs_next_batter: boolean;
  partnership: PartnershipSnapshot;
  current_over_balls: OverBallBadge[];
  batters: BatterLine[];
  bowlers: BowlerLine[];
  fall_of_wickets: string[];
}

export interface MatchSnapshot {
  match_id: string;
  status: string;
  current_innings: number;
  result_text: string | null;
  rules: MatchRulesConfig;
  innings: InningsSnapshot[];
  event_count: number;
}

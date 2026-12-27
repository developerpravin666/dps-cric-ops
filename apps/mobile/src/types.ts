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

export interface QueuedBallEvent {
  client_event_id: string;
  event_type:
    | "DELIVERY"
    | "SWAP_STRIKE"
    | "CHANGE_BOWLER"
    | "RETIRE_HURT"
    | "END_INNINGS"
    | "START_SUPER_OVER";
  innings_number: number;
  striker_id: string;
  non_striker_id: string;
  bowler_id: string;
  runs_off_bat: number;
  extra_type: ExtraType;
  extra_runs: number;
  is_wicket: boolean;
  dismissal_type?: DismissalType | null;
  dismissed_batter_id?: string | null;
  status: "PENDING" | "SYNCED" | "FAILED";
  created_at: string;
}

export interface OverBallBadge {
  client_event_id: string;
  label: string;
  kind: "dot" | "run" | "four" | "six" | "wicket" | "extra";
}

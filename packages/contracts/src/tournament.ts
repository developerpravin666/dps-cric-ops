export type TournamentFormat = "round_robin" | "knockout" | "hybrid";
export type MatchFormat = "T20" | "ODI" | "TEST" | "BOX_6" | "BOX_8" | "BOX_10" | "CUSTOM";
export type MatchStatus = "SCHEDULED" | "LIVE" | "INNINGS_BREAK" | "SUPER_OVER" | "COMPLETED" | "ABANDONED";

export interface StandingRow {
  team_id: string;
  team_name: string;
  played: number;
  won: number;
  lost: number;
  tied: number;
  no_result: number;
  points: number;
  runs_scored: number;
  overs_faced_decimal: number;
  runs_conceded: number;
  overs_bowled_decimal: number;
  nrr: number;
}

import { z } from "zod";

/**
 * Validate form inputs with Zod and return structured per-field error messages
 * for inline display (never rely on native HTML5 browser validation tooltips).
 */
export function validateForm<T>(
  schema: z.ZodType<T>,
  input: unknown
): { data: T | null; fieldErrors: Record<string, string> } {
  const result = schema.safeParse(input);
  if (result.success) {
    return { data: result.data, fieldErrors: {} };
  }
  const fieldErrors: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const key = issue.path.join(".") || "_form";
    if (!fieldErrors[key]) {
      fieldErrors[key] = issue.message;
    }
  }
  return { data: null, fieldErrors };
}

/**
 * Helper to validate form/request payloads with Zod and throw a concise user-facing error.
 */
export function parseOrThrow<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    const first = result.error.issues[0];
    const field = first?.path?.length ? `${first.path.join(".")}: ` : "";
    throw new Error(`${field}${first?.message || "Invalid input"}`);
  }
  return result.data;
}

// -----------------------------------------------------------------------------
// Auth Schemas
// -----------------------------------------------------------------------------
export const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address"),
  password: z.string().min(6, "Password must be at least 6 characters").max(128),
});

export const superadminLoginSchema = z.object({
  email: z.string().trim().email("Enter a valid superadmin email"),
  password: z.string().min(6, "Password must be at least 6 characters").max(128),
});

export const registerSchema = z.object({
  tenant_slug: z
    .string()
    .trim()
    .min(2, "Club slug must be at least 2 characters")
    .max(80)
    .regex(/^[a-z0-9-]+$/, "Club slug must be lowercase letters, numbers, or hyphens"),
  full_name: z.string().trim().min(2, "Full name is required").max(160),
  email: z.string().trim().email("Enter a valid email address"),
  password: z.string().min(8, "Password must be at least 8 characters").max(128),
  phone: z.string().trim().max(32).optional(),
});

// -----------------------------------------------------------------------------
// Tenant / Superadmin Schemas
// -----------------------------------------------------------------------------
export const createTenantSchema = z.object({
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2, "Tenant slug must be at least 2 characters")
    .max(60)
    .regex(/^[a-z0-9-]+$/, "Slug must contain only lowercase letters, numbers, and hyphens"),
  name: z.string().trim().min(2, "Ground / club name is required").max(160),
  owner_full_name: z.string().trim().min(2, "Owner full name is required").max(160),
  owner_email: z.string().trim().email("Enter a valid owner email"),
  owner_password: z.string().min(8, "Owner password must be at least 8 characters").max(128),
});

// -----------------------------------------------------------------------------
// Ground & Booking Schemas
// -----------------------------------------------------------------------------
export const createSurfaceSchema = z.object({
  code: z
    .string()
    .trim()
    .toLowerCase()
    .min(2, "Code must be at least 2 characters")
    .max(32)
    .regex(/^[a-z0-9_]+$/, "Use lowercase letters, numbers, or underscores"),
  label: z.string().trim().min(2, "Surface label is required").max(80),
});

export const createGroundSchema = z.object({
  name: z.string().trim().min(2, "Ground name is required").max(160),
  location: z.string().trim().min(2, "Location is required").max(240),
  surface: z
    .string()
    .trim()
    .min(2, "Select a surface")
    .max(32)
    .regex(/^[a-z0-9_]+$/, "Invalid surface code"),
  hourly_rate: z.coerce.number().positive("Hourly rate must be greater than 0"),
  has_floodlights: z.boolean().default(true),
});

export const generateSlotsSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD"),
  start_hour: z.coerce.number().int().min(0).max(22),
  end_hour: z.coerce.number().int().min(1).max(24),
  duration_hours: z.coerce.number().int().min(1).max(6).optional().default(2),
  duration_minutes: z.coerce.number().int().min(15).max(360).optional(),
});

export const holdBookingSchema = z.object({
  ground_id: z.string().min(1, "Select a ground"),
  slot_id: z.string().min(1, "Select a slot"),
  idempotency_key: z.string().min(4).max(128),
  customer_name: z.string().trim().min(1, "Customer name is required").max(160),
  customer_phone: z
    .string()
    .trim()
    .min(1, "Phone number is required")
    .regex(/^[+\d\s-]{8,20}$/, "Enter a valid phone number"),
  team_name: z.string().trim().max(140).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  amount: z.coerce
    .number({ message: "Price is required" })
    .gt(0, "Price is required and must be greater than 0"),
  negotiation_note: z.string().trim().max(500).nullable().optional(),
});

export const customBookingSchema = z.object({
  ground_id: z.string().min(1, "Select a ground"),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Select a valid date"),
  start_time: z.string().regex(/^\d{2}:\d{2}$/, "Enter a valid start time"),
  end_time: z.string().regex(/^\d{2}:\d{2}$/, "Enter a valid end time"),
  tz_offset_minutes: z.coerce.number().int().min(-840).max(840).optional().default(0),
  ends_next_day: z.boolean().optional().default(false),
  idempotency_key: z.string().min(4).max(128),
  customer_name: z.string().trim().min(1, "Customer name is required").max(160),
  customer_phone: z
    .string()
    .trim()
    .min(1, "Phone number is required")
    .regex(/^[+\d\s-]{8,20}$/, "Enter a valid phone number"),
  team_name: z.string().trim().max(140).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  amount: z.coerce
    .number({ message: "Price is required" })
    .gt(0, "Price is required and must be greater than 0"),
  negotiation_note: z.string().trim().max(500).nullable().optional(),
});

export const updateBookingSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Select a valid date").optional(),
  start_time: z.string().regex(/^\d{2}:\d{2}$/, "Enter a valid start time").optional(),
  end_time: z.string().regex(/^\d{2}:\d{2}$/, "Enter a valid end time").optional(),
  tz_offset_minutes: z.coerce.number().int().min(-840).max(840).optional().default(0),
  ends_next_day: z.boolean().optional().default(false),
  customer_name: z.string().trim().min(1, "Customer name is required").max(160),
  customer_phone: z
    .string()
    .trim()
    .min(1, "Phone number is required")
    .regex(/^[+\d\s-]{8,20}$/, "Enter a valid phone number"),
  team_name: z.string().trim().max(140).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  amount: z.coerce
    .number({ message: "Price is required" })
    .gt(0, "Price is required and must be greater than 0"),
  negotiation_note: z.string().trim().max(500).nullable().optional(),
  payment_method: z.string().trim().max(32).nullable().optional(),
  payment_ref: z.string().trim().max(120).nullable().optional(),
});

export const confirmBookingSchema = z.object({
  amount: z.coerce.number().min(0, "Amount cannot be negative").optional(),
  negotiation_note: z.string().trim().max(500).nullable().optional(),
  payment_method: z.string().trim().max(32).nullable().optional(),
  payment_ref: z.string().trim().max(120).nullable().optional(),
});

export const paymentReceivedSchema = z.object({
  payment_method: z.enum(["UPI", "CASH", "CARD", "BANK_TRANSFER"]),
  payment_ref: z.string().trim().max(120).nullable().optional(),
  amount: z.coerce.number().min(0, "Amount cannot be negative").optional(),
  negotiation_note: z.string().trim().max(500).nullable().optional(),
});

export const refundBookingSchema = z.object({
  refund_amount: z.coerce.number().min(0, "Refund amount cannot be negative"),
  refund_ref: z.string().trim().max(120).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
});

// -----------------------------------------------------------------------------
// Tournament Schemas
// -----------------------------------------------------------------------------
export const createTournamentSchema = z.object({
  name: z.string().trim().min(2, "Tournament name is required").max(180),
  format: z.enum(["round_robin", "knockout", "hybrid"]),
  match_format: z.string().min(1).max(24),
  overs_per_innings: z.coerce.number().int().min(1).max(90),
  balls_per_over: z.coerce.number().int().min(4).max(8),
  players_per_side: z.coerce.number().int().min(2).max(15),
});

export const addTeamSchema = z.object({
  name: z.string().trim().min(2, "Team name is required").max(140),
  short_code: z
    .string()
    .trim()
    .toUpperCase()
    .min(2, "Short code must be 2–10 characters")
    .max(10),
  tournament_id: z.string().nullable().optional(),
});

// -----------------------------------------------------------------------------
// Player Schemas
// -----------------------------------------------------------------------------
export const playerRoleSchema = z.enum(["batter", "bowler", "all_rounder", "wicket_keeper"]);

export const createPlayerSchema = z.object({
  full_name: z.string().trim().min(2, "Player name is required").max(140),
  nickname: z.string().trim().max(80).nullable().optional(),
  team_id: z.string().nullable().optional(),
  jersey_number: z
    .union([z.literal(""), z.null(), z.undefined(), z.coerce.number().int().min(0).max(999)])
    .transform((v) => (v === "" || v === undefined ? null : v)),
  role: playerRoleSchema,
});

// -----------------------------------------------------------------------------
// Stumps-Style Live Scoring Schemas
// -----------------------------------------------------------------------------
export const createMatchSchema = z.object({
  team_a_name: z.string().trim().min(2, "Team A name is required").max(140),
  team_b_name: z.string().trim().min(2, "Team B name is required").max(140),
  venue_name: z.string().trim().max(160).optional(),
  match_format: z.string().min(1).max(24),
  overs_per_innings: z.coerce.number().int().min(1, "Overs must be at least 1").max(90),
  balls_per_over: z.coerce.number().int().min(4).max(8),
  players_per_side: z.coerce.number().int().min(2).max(15),
  allow_consecutive_overs: z.boolean(),
  free_hit_on_no_ball: z.boolean(),
  toss_winner: z.enum(["team_a", "team_b"]),
  toss_decision: z.enum(["bat", "bowl"]),
});

export const ballEventSchema = z.object({
  client_event_id: z.string().min(1).max(64),
  event_type: z
    .enum([
      "DELIVERY",
      "UNDO",
      "EDIT",
      "SWAP_STRIKE",
      "CHANGE_BOWLER",
      "RETIRE_HURT",
      "END_INNINGS",
      "START_SUPER_OVER",
      "REVISE_TARGET",
    ])
    .default("DELIVERY"),
  innings_number: z.coerce.number().int().min(1).max(6),
  striker_id: z.string().trim().min(1, "Striker is required").max(64),
  non_striker_id: z.string().trim().min(1, "Non-striker is required").max(64),
  bowler_id: z.string().trim().min(1, "Bowler is required").max(64),
  runs_off_bat: z.coerce.number().int().min(0).max(7).optional().default(0),
  extra_type: z.enum(["NONE", "WIDE", "NO_BALL", "BYE", "LEG_BYE", "PENALTY"]).optional().default("NONE"),
  extra_runs: z.coerce.number().int().min(0).max(10).optional().default(0),
  overthrow_runs: z.coerce.number().int().min(0).max(10).optional().default(0),
  is_wicket: z.boolean().optional().default(false),
  dismissal_type: z
    .enum([
      "BOWLED",
      "CAUGHT",
      "LBW",
      "RUN_OUT",
      "STUMPED",
      "HIT_WICKET",
      "RETIRED_HURT",
      "RETIRED_OUT",
      "OBSTRUCTING_FIELD",
    ])
    .nullable()
    .optional(),
  dismissed_batter_id: z.string().trim().max(64).nullable().optional(),
  fielder_id: z.string().trim().max(64).nullable().optional(),
  next_batter_id: z.string().trim().max(64).nullable().optional(),
  replaces_event_id: z.string().max(36).nullable().optional(),
  revised_target: z.coerce.number().int().min(1).nullable().optional(),
  revised_overs: z.coerce.number().min(0.1).nullable().optional(),
  allow_consecutive_override: z.boolean().optional().default(false),
  commentary: z.string().max(500).nullable().optional(),
});

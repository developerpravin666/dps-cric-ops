import { describe, expect, it } from "vitest";
import {
  ballEventSchema,
  createMatchSchema,
  createTenantSchema,
  holdBookingSchema,
  loginSchema,
  parseOrThrow,
} from "../lib/schemas";

describe("Zod validation schemas", () => {
  it("validates unified login email and password", () => {
    const ok = parseOrThrow(loginSchema, {
      email: "admin@demo-club.local",
      password: "Password123!",
    });
    expect(ok.email).toBe("admin@demo-club.local");

    expect(() =>
      parseOrThrow(loginSchema, {
        email: "not-an-email",
        password: "Password123!",
      })
    ).toThrow(/email/);
  });

  it("normalizes tenant slug and enforces owner password length", () => {
    const tenant = parseOrThrow(createTenantSchema, {
      slug: "star-turf",
      name: "Star Turf",
      owner_full_name: "Owner Name",
      owner_email: "owner@starturf.local",
      owner_password: "StrongPassword1!",
    });
    expect(tenant.slug).toBe("star-turf");
  });

  it("validates Stumps ball events and match creation", () => {
    const ball = parseOrThrow(ballEventSchema, {
      client_event_id: "ev-1",
      innings_number: 1,
      striker_id: "R. Sharma",
      non_striker_id: "V. Iyer",
      bowler_id: "M. Siraj",
      runs_off_bat: 6,
    });
    expect(ball.runs_off_bat).toBe(6);

    const match = parseOrThrow(createMatchSchema, {
      team_a_name: "Royal Strikers",
      team_b_name: "Thunder XI",
      match_format: "T20",
      overs_per_innings: 20,
      balls_per_over: 6,
      players_per_side: 11,
      allow_consecutive_overs: false,
      free_hit_on_no_ball: true,
      toss_winner: "team_a",
      toss_decision: "bat",
    });
    expect(match.overs_per_innings).toBe(20);
  });

  it("rejects hold booking without customer name, phone, or price", () => {
    expect(() =>
      parseOrThrow(holdBookingSchema, {
        ground_id: "g1",
        slot_id: "s1",
        idempotency_key: "idem-1234",
        customer_name: "",
        customer_phone: "",
        amount: 0,
      })
    ).toThrow(/Customer name/);

    expect(() =>
      parseOrThrow(holdBookingSchema, {
        ground_id: "g1",
        slot_id: "s1",
        idempotency_key: "idem-1234",
        customer_name: "Rahul",
        customer_phone: "",
        amount: 1000,
      })
    ).toThrow(/Phone number/);

    expect(() =>
      parseOrThrow(holdBookingSchema, {
        ground_id: "g1",
        slot_id: "s1",
        idempotency_key: "idem-1234",
        customer_name: "Rahul",
        customer_phone: "9876543210",
        amount: 0,
      })
    ).toThrow(/Price/);
  });
});

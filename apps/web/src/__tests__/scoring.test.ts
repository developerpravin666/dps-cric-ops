import { describe, expect, it } from "vitest";
import { computeCRR, computeRRR, formatNRR, formatOvers } from "../lib/api";

describe("web scoring & NRR formatters", () => {
  it("formats overs for standard and custom balls per over", () => {
    expect(formatOvers(86, 6)).toBe("14.2");
    expect(formatOvers(11, 5)).toBe("2.1");
  });

  it("computes CRR and RRR accurately", () => {
    expect(computeCRR(120, 60, 6)).toBe("12.00");
    expect(computeRRR(165, 124, 86, 20, 6)).toBe("7.24");
  });

  it("formats positive and negative NRR with sign", () => {
    expect(formatNRR(1.425)).toBe("+1.425");
    expect(formatNRR(-0.215)).toBe("-0.215");
  });
});

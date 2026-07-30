import {
  estimateCapacity,
  MIN_MEANINGFUL_CRACK_BURN_J,
  selectCapacityBracket,
} from "@/game/capacity";
import type { RideOutcome } from "@/utilities/types";

const NOW = 1_700_000_000_000;
const DAY = 86_400_000;

const outcome = (over: Partial<RideOutcome>): RideOutcome => ({
  rideId: "r1",
  endedAtMs: NOW - DAY,
  ftpAtRide: 250,
  totalBurnJ: 10000,
  cracked: false,
  burnAtCrackJ: null,
  endReason: "completed",
  ...over,
});

describe("estimateCapacity", () => {
  it("returns nulls with no history", () => {
    expect(estimateCapacity([], NOW)).toEqual({
      lowerJ: null,
      upperJ: null,
      inverted: false,
      sampleCount: 0,
    });
  });

  it("takes the highest survived burn as the lower bound", () => {
    const estimate = estimateCapacity(
      [outcome({ totalBurnJ: 10000 }), outcome({ totalBurnJ: 25000 })],
      NOW
    );
    expect(estimate.lowerJ).toBe(25000);
  });

  it("takes the lowest crack burn as the upper bound", () => {
    const estimate = estimateCapacity(
      [
        outcome({ cracked: true, burnAtCrackJ: 40000 }),
        outcome({ cracked: true, burnAtCrackJ: 32000 }),
      ],
      NOW
    );
    expect(estimate.upperJ).toBe(32000);
  });

  it("counts an abandoned ride toward the lower bound", () => {
    const estimate = estimateCapacity(
      [outcome({ totalBurnJ: 30000, endReason: "abandoned", cracked: false })],
      NOW
    );
    expect(estimate.lowerJ).toBe(30000);
  });

  it("excludes a cracked ride from the lower bound", () => {
    const estimate = estimateCapacity(
      [outcome({ totalBurnJ: 99000, cracked: true, burnAtCrackJ: 50000 })],
      NOW
    );
    expect(estimate.lowerJ).toBeNull();
    expect(estimate.upperJ).toBe(50000);
  });

  it("has no upper bound at cold start", () => {
    expect(estimateCapacity([outcome({})], NOW).upperJ).toBeNull();
  });

  it("ignores rides outside the window", () => {
    const estimate = estimateCapacity(
      [outcome({ totalBurnJ: 99000, endedAtMs: NOW - 120 * DAY })],
      NOW
    );
    expect(estimate.lowerJ).toBeNull();
    expect(estimate.sampleCount).toBe(0);
  });

  it("honours a custom window", () => {
    const estimate = estimateCapacity(
      [outcome({ totalBurnJ: 20000, endedAtMs: NOW - 20 * DAY })],
      NOW,
      7
    );
    expect(estimate.sampleCount).toBe(0);
  });

  it("flags an inverted bracket rather than clamping it", () => {
    const estimate = estimateCapacity(
      [
        outcome({ totalBurnJ: 60000 }),
        outcome({ cracked: true, burnAtCrackJ: 30000 }),
      ],
      NOW
    );
    expect(estimate.lowerJ).toBe(60000);
    expect(estimate.upperJ).toBe(30000);
    expect(estimate.inverted).toBe(true);
  });

  it("ignores a cracked ride with no recorded crack burn", () => {
    const estimate = estimateCapacity(
      [outcome({ cracked: true, burnAtCrackJ: null })],
      NOW
    );
    expect(estimate.upperJ).toBeNull();
  });

  it("does not let a zero-burn crack pin the upper bound at zero", () => {
    const estimate = estimateCapacity(
      [outcome({ cracked: true, burnAtCrackJ: 0 })],
      NOW
    );
    expect(estimate.upperJ).toBeNull();
  });

  it("ignores a zero-burn crack alongside a meaningful one", () => {
    const estimate = estimateCapacity(
      [
        outcome({ cracked: true, burnAtCrackJ: 0 }),
        outcome({ cracked: true, burnAtCrackJ: 40000 }),
      ],
      NOW
    );
    expect(estimate.upperJ).toBe(40000);
  });

  it("counts a crack burn exactly at the meaningful-burn floor", () => {
    const estimate = estimateCapacity(
      [outcome({ cracked: true, burnAtCrackJ: MIN_MEANINGFUL_CRACK_BURN_J })],
      NOW
    );
    expect(estimate.upperJ).toBe(MIN_MEANINGFUL_CRACK_BURN_J);
  });
});

describe("estimateCapacity with free rides", () => {
  const base = {
    endedAtMs: 1_000_000,
    ftpAtRide: 250,
    cracked: false,
    burnAtCrackJ: null,
    endReason: "completed" as const,
  };

  it("ignores a free ride when setting the survived-burn lower bound", () => {
    const estimate = estimateCapacity(
      [
        { ...base, rideId: "workout", totalBurnJ: 20_000 },
        { ...base, rideId: "free", totalBurnJ: 90_000, freeRide: true },
      ],
      base.endedAtMs
    );

    expect(estimate.lowerJ).toBe(20_000);
  });

  it("does not count a free ride as a sample", () => {
    const estimate = estimateCapacity(
      [{ ...base, rideId: "free", totalBurnJ: 90_000, freeRide: true }],
      base.endedAtMs
    );

    expect(estimate.sampleCount).toBe(0);
    expect(estimate.lowerJ).toBeNull();
  });

  it("still counts an outcome stored before the flag existed", () => {
    const estimate = estimateCapacity(
      [{ ...base, rideId: "legacy", totalBurnJ: 30_000 }],
      base.endedAtMs
    );

    expect(estimate.sampleCount).toBe(1);
    expect(estimate.lowerJ).toBe(30_000);
  });
});

describe("selectCapacityBracket", () => {
  it("shows nothing with no data", () => {
    const bracket = selectCapacityBracket(
      { lowerJ: null, upperJ: null, inverted: false, sampleCount: 0 },
      5000
    );
    expect(bracket).toEqual({ lowerMatches: null, upperMatches: null, showBracket: false });
  });

  it("shows the lower bound alone at cold start", () => {
    const bracket = selectCapacityBracket(
      { lowerJ: 42000, upperJ: null, inverted: false, sampleCount: 3 },
      1000
    );
    expect(bracket).toEqual({ lowerMatches: 42, upperMatches: null, showBracket: false });
  });

  it("shows a full bracket once a crack has landed", () => {
    const bracket = selectCapacityBracket(
      { lowerJ: 30000, upperJ: 45000, inverted: false, sampleCount: 5 },
      1000
    );
    expect(bracket).toEqual({ lowerMatches: 30, upperMatches: 45, showBracket: true });
  });

  it("falls back to the lower bound when the bracket is inverted", () => {
    const bracket = selectCapacityBracket(
      { lowerJ: 60000, upperJ: 30000, inverted: true, sampleCount: 5 },
      1000
    );
    expect(bracket).toEqual({ lowerMatches: 60, upperMatches: 30, showBracket: false });
  });
});

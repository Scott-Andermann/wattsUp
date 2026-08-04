import { BRAKE_GRADE_OFFSET_PCT } from "@/game/cornering";
import { DRAFT_MAX_OFFSET_PCT } from "@/game/drafting";
import { composeRaceGradePct } from "@/hooks/useRaceSession";

describe("composeRaceGradePct", () => {
  const base = {
    terrainPct: 0,
    braking: false,
    shelter: 0,
    speedMps: 11.1,
    massKg: 93,
    kappa: 1.5,
    lastDraftPct: 0,
  };

  it("writes the terrain when nothing else applies", () => {
    expect(composeRaceGradePct({ ...base, terrainPct: 8 }).gradePct).toBe(8);
  });

  it("adds the spike on top of the authored grade, never instead of it", () => {
    const { gradePct } = composeRaceGradePct({ ...base, terrainPct: 8, braking: true });
    expect(gradePct).toBe(8 + BRAKE_GRADE_OFFSET_PCT);
  });

  it("zeroes the draft offset for the whole armed brake window", () => {
    const { gradePct, draftPct } = composeRaceGradePct({
      ...base,
      braking: true,
      shelter: 0.4,
      lastDraftPct: -1.5,
    });
    expect(draftPct).toBe(0);
    expect(gradePct).toBe(BRAKE_GRADE_OFFSET_PCT);
  });

  it("subtracts a quantised draft offset when sheltered and not braking", () => {
    const { gradePct, draftPct } = composeRaceGradePct({ ...base, shelter: 0.4 });
    expect(draftPct).toBeLessThan(0);
    expect(draftPct % 0.25).toBeCloseTo(0, 10);
    expect(gradePct).toBeCloseTo(draftPct, 10);
  });

  it("keeps the draft at a fraction of the spike", () => {
    const { draftPct } = composeRaceGradePct({ ...base, shelter: 0.4, speedMps: 14, kappa: 2 });
    expect(Math.abs(draftPct)).toBeLessThanOrEqual(DRAFT_MAX_OFFSET_PCT);
    expect(Math.abs(draftPct)).toBeLessThan(BRAKE_GRADE_OFFSET_PCT / 4 + 0.01);
  });

  it("holds the last written draft inside the dead band", () => {
    const first = composeRaceGradePct({ ...base, shelter: 0.4 });
    const nudged = composeRaceGradePct({
      ...base,
      shelter: 0.39,
      lastDraftPct: first.draftPct,
    });
    expect(nudged.draftPct).toBe(first.draftPct);
  });
});

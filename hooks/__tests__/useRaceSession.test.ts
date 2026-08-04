import { act, renderHook } from "@testing-library/react-native";

import { BRAKE_GRADE_OFFSET_PCT } from "@/game/cornering";
import { DRAFT_MAX_OFFSET_PCT } from "@/game/drafting";
import { NEUTRAL_ROLLOUT_SEC } from "@/game/neutralZone";
import { composeRaceGradePct, useRaceSession } from "@/hooks/useRaceSession";
import type { SensorTick } from "@/utilities/types";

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

const tick = (watts: number): SensorTick => ({
  watts,
  cadence: 90,
  speedKph: 30,
  hr: undefined,
  dt: 1,
});

/** Advance the ride clock by `seconds`, one tick at a time. */
async function advance(seconds: number) {
  for (let i = 0; i < seconds; i++) {
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
  }
}

describe("useRaceSession gating", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const opts = (over: Partial<Parameters<typeof useRaceSession>[1]> = {}) => ({
    playerFtp: 250,
    massKg: 93,
    difficulty: "standard" as const,
    seed: 42,
    ...over,
  });

  it("does not advance or write while disabled", async () => {
    const onSimParameters = jest.fn();
    const { result } = await renderHook(() =>
      useRaceSession(tick(200), opts({ enabled: false, onSimParameters })),
    );

    await advance(5);

    expect(result.current.state.neutralRemainingSec).toBe(NEUTRAL_ROLLOUT_SEC);
    expect(result.current.state.elapsedSec).toBe(0);
    expect(onSimParameters).not.toHaveBeenCalled();
  });

  it("writes a flat grade for the whole neutral", async () => {
    const onSimParameters = jest.fn();
    await renderHook(() => useRaceSession(tick(200), opts({ onSimParameters })));

    await advance(3);

    expect(onSimParameters).toHaveBeenCalled();
    for (const [params] of onSimParameters.mock.calls) {
      expect(params.gradePct).toBe(0);
    }
  });
});

import { act, renderHook } from "@testing-library/react-native";

jest.mock("@/services/rideSamples", () => ({
  saveRideSamples: jest.fn().mockResolvedValue(undefined),
}));

import { BRAKE_GRADE_OFFSET_PCT } from "@/game/cornering";
import { mpsToKph } from "@/game/coursePhysics";
import { DRAFT_MAX_OFFSET_PCT } from "@/game/drafting";
import { playerRider } from "@/game/raceReducer";
import { composeRaceGradePct, useRaceSession } from "@/hooks/useRaceSession";
import type { RaceDifficulty, SensorTick } from "@/utilities/types";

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

describe("useRaceSession recording", () => {
  const opts = {
    playerFtp: 250,
    massKg: 85,
    difficulty: "standard" as RaceDifficulty,
    seed: 42,
  };

  const sensorTick = (extra: Partial<SensorTick> = {}): SensorTick =>
    ({ watts: 250, ...extra }) as SensorTick;

  /** Advance the ride clock by `seconds` one tick at a time. */
  async function advance(seconds: number) {
    for (let i = 0; i < seconds; i++) {
      await act(async () => {
        jest.advanceTimersByTime(1000);
      });
    }
  }

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(0);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("records one sample per ride-clock tick", async () => {
    const { result } = await renderHook(() =>
      useRaceSession(sensorTick(), opts),
    );
    await advance(5);

    expect(result.current.snapshotRecording().samples).toHaveLength(5);
  });

  it("records the racing speed rather than the trainer's own speed", async () => {
    // A race is ridden in simulation mode, so the trainer's reported speed is
    // whatever its flywheel is doing — not where the rider is on the track.
    const { result } = await renderHook(() =>
      useRaceSession(sensorTick({ speedKph: 99 }), opts),
    );
    await advance(3);

    const { samples } = result.current.snapshotRecording();
    const player = playerRider(result.current.state);
    expect(samples[0].speedKph).not.toBe(99);
    expect(samples[samples.length - 1].speedKph).toBeCloseTo(
      mpsToKph(player.speedMps),
      6,
    );
  });

  it("carries watts, cadence and heart rate through to the samples", async () => {
    const { result } = await renderHook(() =>
      useRaceSession(sensorTick({ watts: 210, cadence: 88, hr: 150 }), opts),
    );
    await advance(2);

    expect(result.current.snapshotRecording().samples[1]).toMatchObject({
      watts: 210,
      cadence: 88,
      hr: 150,
    });
  });

  it("accumulates distance across the recording", async () => {
    const { result } = await renderHook(() =>
      useRaceSession(sensorTick(), opts),
    );
    await advance(4);

    const { samples, distanceM } = result.current.snapshotRecording();
    expect(samples[0].distanceM).toBeGreaterThan(0);
    expect(samples[3].distanceM).toBeGreaterThan(samples[0].distanceM);
    expect(distanceM).toBe(samples[3].distanceM);
  });

  it("records nothing while the race is paused", async () => {
    const { result } = await renderHook(() =>
      useRaceSession(sensorTick(), opts),
    );
    await advance(2);

    await act(async () => {
      result.current.pause();
    });
    await advance(3);

    expect(result.current.snapshotRecording().samples).toHaveLength(2);
  });
});

import { act, renderHook } from "@testing-library/react-native";

jest.mock("@/services/rideSamples", () => ({
  saveRideSamples: jest.fn().mockResolvedValue(undefined),
}));

import { GATE_WALL_GRADE_PCT } from "@/game/speedGates";
import { mpsToKph } from "@/game/coursePhysics";
import { DRAFT_MAX_OFFSET_PCT } from "@/game/drafting";
import { NEUTRAL_ROLLOUT_SEC } from "@/game/neutralZone";
import { playerRider } from "@/game/raceReducer";
import { composeRaceGradePct, useRaceSession } from "@/hooks/useRaceSession";
import type { RaceDifficulty, SensorTick } from "@/utilities/types";

describe("composeRaceGradePct", () => {
  const base = {
    terrainPct: 0,
    wall: false,
    shelter: 0,
    speedMps: 11.1,
    massKg: 93,
    kappa: 1.5,
    lastDraftPct: 0,
  };

  it("writes the terrain when nothing else applies", () => {
    expect(composeRaceGradePct({ ...base, terrainPct: 8 }).gradePct).toBe(8);
  });

  it("overrides the terrain with the wall, never adds to it", () => {
    // Absolute, so a gate on a descent is still a wall. Additive composition
    // would put 22% on the trainer at the top of The Block's 8% climb.
    expect(composeRaceGradePct({ ...base, terrainPct: 8, wall: true }).gradePct).toBe(
      GATE_WALL_GRADE_PCT,
    );
    expect(composeRaceGradePct({ ...base, terrainPct: -5, wall: true }).gradePct).toBe(
      GATE_WALL_GRADE_PCT,
    );
  });

  it("zeroes the draft offset for the whole wall window", () => {
    const { gradePct, draftPct } = composeRaceGradePct({
      ...base,
      wall: true,
      shelter: 0.4,
      lastDraftPct: -1.5,
    });
    expect(draftPct).toBe(0);
    expect(gradePct).toBe(GATE_WALL_GRADE_PCT);
  });

  it("subtracts a quantised draft offset when sheltered and not braking", () => {
    const { gradePct, draftPct } = composeRaceGradePct({ ...base, shelter: 0.4 });
    expect(draftPct).toBeLessThan(0);
    expect(draftPct % 0.25).toBeCloseTo(0, 10);
    expect(gradePct).toBeCloseTo(draftPct, 10);
  });

  it("keeps the draft at a fraction of the wall", () => {
    const { draftPct } = composeRaceGradePct({ ...base, shelter: 0.4, speedMps: 14, kappa: 2 });
    expect(Math.abs(draftPct)).toBeLessThanOrEqual(DRAFT_MAX_OFFSET_PCT);
    expect(Math.abs(draftPct)).toBeLessThan(GATE_WALL_GRADE_PCT / 4 + 0.01);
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
  async function advanceRecording(seconds: number) {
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
    await advanceRecording(5);

    expect(result.current.snapshotRecording().samples).toHaveLength(5);
  });

  it("records the racing speed rather than the trainer's own speed", async () => {
    // A race is ridden in simulation mode, so the trainer's reported speed is
    // whatever its flywheel is doing — not where the rider is on the track.
    const { result } = await renderHook(() =>
      useRaceSession(sensorTick({ speedKph: 99 }), opts),
    );
    await advanceRecording(3);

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
    await advanceRecording(2);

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
    await advanceRecording(4);

    const { samples, distanceM } = result.current.snapshotRecording();
    expect(samples[0].distanceM).toBeGreaterThan(0);
    expect(samples[3].distanceM).toBeGreaterThan(samples[0].distanceM);
    expect(distanceM).toBe(samples[3].distanceM);
  });

  it("records nothing while the race is paused", async () => {
    const { result } = await renderHook(() =>
      useRaceSession(sensorTick(), opts),
    );
    await advanceRecording(2);

    await act(async () => {
      result.current.pause();
    });
    await advanceRecording(3);

    expect(result.current.snapshotRecording().samples).toHaveLength(2);
  });
});

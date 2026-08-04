import { act, renderHook } from "@testing-library/react-native";

const mockCommitOutcome = jest.fn().mockResolvedValue(undefined);
const mockCommitRecords = jest.fn().mockResolvedValue(undefined);

jest.mock("@/services/effortRecords", () => ({
  commitRideOutcome: (...args: unknown[]) => mockCommitOutcome(...args),
  commitRideRecords: (...args: unknown[]) => mockCommitRecords(...args),
}));

const mockSaveRideSamples = jest.fn().mockResolvedValue(undefined);

jest.mock("@/services/rideSamples", () => ({
  saveRideSamples: (...args: unknown[]) => mockSaveRideSamples(...args),
}));

import { gradeSpikePct, nextCornerEntry } from "@/game/cornering";
import {
  draftGradeOffsetMps,
  draftShelter,
  gapToRiderAheadM,
} from "@/game/drafting";
import { initRaceState, raceGeometry } from "@/game/raceReducer";
import { BASELINE_SKILLS } from "@/game/racingSkills";
import {
  compositeGrade,
  RACE_MAX_TRAINER_GRADE_PCT,
} from "@/services/ble/TrainerDevice";
import { MockTrainerDevice } from "@/services/sensors/MockTrainerDevice";
import type { Trainer } from "@/services/types";
import { useRaceSession } from "@/hooks/useRaceSession";
import { gradeAtDistance } from "@/tracks/geometry";
import type { RaceRideState, SensorTick } from "@/utilities/types";

const tick = (watts: number): SensorTick => ({ watts }) as SensorTick;

/**
 * The composite grade the pure model says the trainer should hold at a given
 * race state. The hook feeds exactly these three components into
 * `trainer.setRaceSim`, which combines them — asserting on the combined value
 * pins the whole wiring in one place.
 */
function expectedComposite(state: RaceRideState): number {
  const distanceM = state.riderDistancesM[state.playerIndex];
  const corner = nextCornerEntry(raceGeometry, distanceM);
  return compositeGrade(
    gradeAtDistance(raceGeometry, distanceM),
    corner ? gradeSpikePct(distanceM, corner, BASELINE_SKILLS.braking) : 0,
    draftGradeOffsetMps(
      state.speedMps,
      draftShelter(
        gapToRiderAheadM(
          state.riderDistancesM,
          state.riderLaps,
          state.playerIndex,
          raceGeometry.lapDistanceM,
        ),
        BASELINE_SKILLS.drafting,
      ),
    ),
    RACE_MAX_TRAINER_GRADE_PCT,
  );
}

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
  mockCommitOutcome.mockClear();
  mockCommitRecords.mockClear();
  mockSaveRideSamples.mockClear();
});

afterEach(() => {
  jest.useRealTimers();
});

describe("useRaceSession", () => {
  it("initialises with the seed, difficulty and player FTP", async () => {
    const { result } = await renderHook(() =>
      useRaceSession(tick(0), 42, "Standard", 250, 83, new MockTrainerDevice()),
    );

    expect(result.current.state.seed).toBe(42);
    expect(result.current.state.difficulty).toBe("Standard");
    expect(result.current.state.config.thresholdWatts).toBe(250);
    expect(result.current.state.massKg).toBe(83);
    expect(result.current.state.riderDistancesM).toHaveLength(8);
    expect(result.current.state.status).toBe("active");
  });

  it("advances the player's distance on each tick", async () => {
    const { result } = await renderHook(() =>
      useRaceSession(tick(250), 42, "Standard", 250, 83, new MockTrainerDevice()),
    );

    await advance(5);

    expect(result.current.state.elapsedSec).toBe(5);
    expect(result.current.state.riderDistancesM[4]).toBeGreaterThan(-8);
  });

  it("releases ERG on mount", async () => {
    const trainer = new MockTrainerDevice();
    const spy = jest.spyOn(trainer, "setErgEnabled");

    await renderHook(() => useRaceSession(tick(200), 42, "Standard", 250, 83, trainer));

    expect(spy).toHaveBeenCalledWith(false);
  });

  it("writes the composite grade to the trainer on each tick", async () => {
    const trainer = new MockTrainerDevice();
    const spy = jest.spyOn(trainer, "setRaceSim");
    const { result } = await renderHook(() =>
      useRaceSession(tick(250), 42, "Standard", 250, 83, trainer),
    );

    await advance(1);

    // The first write reflects the state the rider was in when the tick fired
    // — on the flat, drafting the rider two metres ahead. That relief makes
    // the composite negative, and it is exactly the model's composite.
    const initial = initRaceState(42, "Standard", 250, 83);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(trainer.currentSimGradePct).toBe(expectedComposite(initial));
    expect(trainer.currentSimGradePct).toBeLessThan(0);

    await advance(2);

    expect(spy).toHaveBeenCalledTimes(3);
    expect(result.current.state.elapsedSec).toBe(3);
  });

  it("rides without a trainer", async () => {
    const { result } = await renderHook(() =>
      useRaceSession(tick(250), 42, "Standard", 250, 83, null),
    );

    await advance(3);

    expect(result.current.state.elapsedSec).toBe(3);
    expect(result.current.state.riderDistancesM[4]).toBeGreaterThan(-8);
    expect(result.current.commitStatus).toBe("pending");
  });

  it("commits the ride on end", async () => {
    const { result } = await renderHook(() =>
      useRaceSession(tick(200), 42, "Standard", 250, 83, new MockTrainerDevice()),
    );
    await advance(3);

    await act(async () => {
      result.current.endRide();
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(result.current.ended).toBe(true);
    expect(mockCommitOutcome).toHaveBeenCalledTimes(1);
    expect(mockCommitOutcome.mock.calls[0][0]).toMatchObject({
      endReason: "abandoned",
      freeRide: true,
    });
    expect(result.current.commitStatus).toBe("saved");
  });

  it("keeps the ride advancing across a trainer disconnect", async () => {
    const trainer = new MockTrainerDevice();
    const { result } = await renderHook(() =>
      useRaceSession(tick(250), 42, "Standard", 250, 83, trainer),
    );

    await advance(3);
    trainer.simulateDisconnect();
    await advance(3);
    expect(result.current.state.elapsedSec).toBe(6);

    await trainer.connect("mock-trainer");
    await advance(2);
    expect(result.current.state.elapsedSec).toBe(8);
  });

  it("keeps ticking when a trainer write is rejected", async () => {
    // A dropped link rejects every sim write until it reconnects; the ride
    // clock must not stop on a rejection, and no rejection may go unhandled.
    const trainer = {
      setErgEnabled: jest.fn().mockResolvedValue(undefined),
      setRaceSim: jest.fn().mockRejectedValue(new Error("Trainer not connected")),
    } as unknown as Trainer;
    const { result } = await renderHook(() =>
      useRaceSession(tick(250), 42, "Standard", 250, 83, trainer),
    );

    await advance(3);

    expect(result.current.state.elapsedSec).toBe(3);
  });
});

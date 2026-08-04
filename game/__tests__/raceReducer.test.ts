import { initRaceState, raceReducer } from "@/game/raceReducer";
import type { RaceRideState } from "@/utilities/types";
import { RACE_FIELD_SIZE, RACE_LAPS, RACE_ROLLING_START_MPS } from "@/game/raceFormat";

/** Drive the ride at steady effort. */
function run(
  state: RaceRideState,
  watts: number,
  maxTicks: number,
  predicate: (s: RaceRideState) => boolean = () => false,
): RaceRideState {
  let current = state;
  for (let i = 0; i < maxTicks && !predicate(current); i++) {
    current = raceReducer(current, { type: "tick", watts, dt: 1 });
  }
  return current;
}

describe("initRaceState", () => {
  it("starts with eight riders at grid positions", () => {
    const state = initRaceState(42, "Standard", 250, 83);

    expect(state.riderDistancesM).toHaveLength(RACE_FIELD_SIZE);
    expect(state.status).toBe("active");
    expect(state.elapsedSec).toBe(0);
    expect(state.speedMps).toBe(RACE_ROLLING_START_MPS);
  });

  it("places the player at index 4", () => {
    const state = initRaceState(42, "Standard", 250, 83);

    expect(state.playerIndex).toBe(4);
  });

  it("seeds the PRNG state from the seed", () => {
    const a = initRaceState(42, "Standard", 250, 83);
    const b = initRaceState(42, "Standard", 250, 83);

    expect(a.prngState).toBe(b.prngState);
  });
});

describe("raceReducer tick", () => {
  it("moves the player down the lap", () => {
    const state = initRaceState(42, "Standard", 250, 83);
    const next = raceReducer(state, { type: "tick", watts: 250, dt: 1 });

    expect(next.riderDistancesM[4]).toBeGreaterThan(state.riderDistancesM[4]);
    expect(next.elapsedSec).toBe(1);
  });

  it("increments the lap counter when the player crosses the line", () => {
    // Start the player near the lap boundary.
    let state = initRaceState(42, "Standard", 250, 83);
    state = { ...state, riderDistancesM: [0, -2, -4, -6, 1198, -10, -12, -14] };

    const next = raceReducer(state, { type: "tick", watts: 300, dt: 1 });
    // The player crossed 1200.5 m, so the distance wrapped to lap-local and the lap incremented.
    expect(next.riderDistancesM[4]).toBeLessThan(state.riderDistancesM[4]);
    expect(next.lap).toBe(state.lap + 1);
  });

  it("does not overshoot lap distance — wraps cleanly", () => {
    let state = initRaceState(42, "Standard", 250, 83);
    state = { ...state, riderDistancesM: [0, -2, -4, -6, 1199, -10, -12, -14], speedMps: 15 };

    const next = raceReducer(state, { type: "tick", watts: 300, dt: 1 });
    // Distance should wrap: old distance + 15 m ≈ 1214, mod 1200.5 ≈ 13.5
    expect(next.riderDistancesM[4]).toBeLessThan(20);
  });

  it("ends the race when the player completes all laps", () => {
    let state = initRaceState(42, "Standard", 250, 83);
    state = { ...state, lap: RACE_LAPS - 1, riderDistancesM: [0, -2, -4, -6, 1199, -10, -12, -14] };

    const next = raceReducer(state, { type: "tick", watts: 300, dt: 1 });

    expect(next.status).toBe("ended");
    expect(next.endReason).toBe("completed");
  });

  it("handles pause and resume", () => {
    const state = initRaceState(42, "Standard", 250, 83);
    const paused = raceReducer(state, { type: "pause" });
    const resumed = raceReducer(paused, { type: "resume" });

    expect(paused.paused).toBe(true);
    expect(resumed.paused).toBe(false);
  });

  it("credits paused time without advancing the race", () => {
    const state = initRaceState(42, "Standard", 250, 83);
    const paused = raceReducer(state, { type: "pause" });
    const after = raceReducer(paused, { type: "tick", watts: 250, dt: 5 });

    expect(after.pausedSec).toBe(5);
    expect(after.elapsedSec).toBe(0);
    expect(after.riderDistancesM[4]).toBe(state.riderDistancesM[4]);
  });

  it("ignores ticks after end", () => {
    let state = initRaceState(42, "Standard", 250, 83);
    state = { ...state, status: "ended" };

    const next = raceReducer(state, { type: "tick", watts: 300, dt: 1 });

    expect(next).toBe(state);
  });
});

describe("determinism", () => {
  it("produces byte-identical state for the same seed and watts trace", () => {
    const run1 = runRace(42, 250, 10);
    const run2 = runRace(42, 250, 10);

    expect(run1.riderDistancesM).toEqual(run2.riderDistancesM);
    expect(run1.elapsedSec).toBe(run2.elapsedSec);
    expect(run1.lap).toBe(run2.lap);
  });
});

function runRace(seed: number, watts: number, ticks: number): RaceRideState {
  let state = initRaceState(seed, "Standard", 250, 83);
  for (let i = 0; i < ticks; i++) {
    state = raceReducer(state, { type: "tick", watts, dt: 1 });
  }
  return state;
}

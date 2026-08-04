import {
  initRaceState,
  raceGeometry,
  raceReducer,
  subStepCount,
} from "@/game/raceReducer";
import type { RaceRideState } from "@/utilities/types";
import {
  RACE_FIELD_SIZE,
  RACE_LAPS,
  RACE_ROLLING_START_MPS,
  RACE_SUBSTEP_SEC,
} from "@/game/raceFormat";
import { advanceVirtualSpeed, SIM_CW_KG_PER_M } from "@/game/coursePhysics";
import { gradeAtDistance } from "@/tracks/geometry";
import { BASELINE_SKILLS } from "@/game/racingSkills";
import { cornerSpeedCeilingMps, brakingZoneLengthM } from "@/game/racingSkills";
import { nextCornerEntry } from "@/game/cornering";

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

  it("generates a deterministic bot field per seed", () => {
    const a = initRaceState(42, "Standard", 250, 83);
    const b = initRaceState(42, "Standard", 250, 83);

    expect(a.riderFtp).toEqual(b.riderFtp);
    expect(a.riderSkills).toEqual(b.riderSkills);
    expect(a.botStates.map((b) => b?.config.ftp)).toEqual(
      b.botStates.map((b) => b?.config.ftp),
    );
    // Player slot has no bot state; the other seven do.
    expect(a.botStates[4]).toBeNull();
    expect(a.botStates.filter((b) => b !== null)).toHaveLength(7);
  });

  it("rides each bot off its own FTP, not the player's", () => {
    const state = initRaceState(42, "Standard", 250, 83);

    const bot = state.botStates[0];
    expect(bot).not.toBeNull();
    expect(bot!.config.ftp).toBe(state.riderFtp[0]);
    expect(bot!.config.thresholdWatts).toBe(bot!.config.ftp);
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
    // Distance should wrap: old distance + ~10 m ≈ 1209, mod 1200.5 ≈ 8.5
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

describe("raceReducer — sub-stepping", () => {
  it("breaks a 1 Hz tick into ten RACE_SUBSTEP_SEC steps", () => {
    expect(RACE_SUBSTEP_SEC).toBe(0.1);
    expect(subStepCount(1)).toBe(10);
    expect(subStepCount(0.5)).toBe(5);
    expect(subStepCount(0.05)).toBe(1);
  });

  it("integrates the player through RACE_SUBSTEP_SEC steps, not one big step", () => {
    // Isolate the player: the nearest rider ahead is ~48 m off, so there is
    // no shelter and no braking on the opening element.
    const state = {
      ...initRaceState(42, "Standard", 250, 83),
      riderDistancesM: [100, 90, 80, 70, -8, 60, 50, 40],
    };
    const next = raceReducer(state, { type: "tick", watts: 250, dt: 1 });

    let v = RACE_ROLLING_START_MPS;
    let d = -8;
    for (let s = 0; s < subStepCount(1); s++) {
      v = advanceVirtualSpeed({
        watts: 250,
        gradePct: gradeAtDistance(raceGeometry, d),
        massKg: 83,
        speedMps: v,
        dt: RACE_SUBSTEP_SEC,
      });
      d += v * RACE_SUBSTEP_SEC;
    }

    expect(next.riderDistancesM[4]).toBeCloseTo(d, 6);
  });

  it("applies braking at the sub-step where the corner is entered", () => {
    const base = initRaceState(42, "Standard", 250, 83);
    // T1 is at 150 m. Braking zone at 10 m/s is ~77 m, so 60 m is outside it
    // and 100 m is inside it — both on the same -5% opening straight.
    const outside = {
      ...base,
      riderDistancesM: [0, -2, -4, -6, 60, -10, -12, -14],
    };
    const inside = {
      ...base,
      riderDistancesM: [0, -2, -4, -6, 100, -10, -12, -14],
    };

    const afterOutside = raceReducer(outside, { type: "tick", watts: 250, dt: 1 });
    const afterInside = raceReducer(inside, { type: "tick", watts: 250, dt: 1 });

    // Only the rider already inside the braking zone loses speed to the
    // corner — the one outside keeps accelerating on the descent.
    expect(afterInside.riderSpeedsMps[4]).toBeLessThan(
      afterOutside.riderSpeedsMps[4],
    );
  });
});

describe("raceReducer — braking", () => {
  it("slows the player entering a corner above the ceiling", () => {
    // Player just inside T1's braking zone, above the corner's speed ceiling.
    const state = {
      ...initRaceState(42, "Standard", 250, 83),
      riderDistancesM: [0, -2, -4, -6, 145, -10, -12, -14],
    };
    const ceiling = cornerSpeedCeilingMps(8, BASELINE_SKILLS.cornering);
    expect(ceiling).toBeLessThan(12);

    const next = raceReducer(state, { type: "tick", watts: 250, dt: 1 });

    // Braking decel exceeds the descent's natural acceleration.
    expect(next.riderSpeedsMps[4]).toBeLessThan(12);
  });

  it("does not slow the player when below the ceiling", () => {
    // Same spot, but the rider is already under the ceiling — braking is a
    // no-op and the pedalling accelerates them.
    const state = {
      ...initRaceState(42, "Standard", 250, 83),
      riderDistancesM: [0, -2, -4, -6, 145, -10, -12, -14],
      riderSpeedsMps: [10, 10, 10, 10, 4, 10, 10, 10],
      speedMps: 4,
    };

    const next = raceReducer(state, { type: "tick", watts: 250, dt: 1 });

    expect(next.riderSpeedsMps[4]).toBeGreaterThan(4);
  });
});

describe("raceReducer — drafting", () => {
  it("gives shelter to a rider close behind another at the same watts", () => {
    // Player one metre behind the leader; the same rider alone on the road
    // otherwise.
    const sheltered = {
      ...initRaceState(42, "Standard", 250, 83),
      riderDistancesM: [0, -2, -4, -6, -1, -10, -12, -14],
    };
    const alone = {
      ...initRaceState(42, "Standard", 250, 83),
      riderDistancesM: [100, -2, -4, -6, -1, -10, -12, -14],
    };

    const afterSheltered = raceReducer(sheltered, { type: "tick", watts: 250, dt: 1 });
    const afterAlone = raceReducer(alone, { type: "tick", watts: 250, dt: 1 });

    expect(afterSheltered.riderSpeedsMps[4]).toBeGreaterThan(
      afterAlone.riderSpeedsMps[4],
    );
  });

  it("gives no shelter to a rider more than 10 m behind", () => {
    // 12 m back is past DRAFT_ZERO_M, so the effective cw is the solo value
    // and the speed trace is identical to riding alone.
    const behind = {
      ...initRaceState(42, "Standard", 250, 83),
      riderDistancesM: [0, -2, -4, -6, -12, -10, -12, -14],
    };
    const alone = {
      ...initRaceState(42, "Standard", 250, 83),
      riderDistancesM: [100, -2, -4, -6, -12, -10, -12, -14],
    };

    const afterBehind = raceReducer(behind, { type: "tick", watts: 250, dt: 1 });
    const afterAlone = raceReducer(alone, { type: "tick", watts: 250, dt: 1 });

    expect(afterBehind.riderSpeedsMps[4]).toBeCloseTo(
      afterAlone.riderSpeedsMps[4],
      9,
    );
  });
});

describe("raceReducer — bots", () => {
  it("ticks all eight riders on each tick", () => {
    const state = initRaceState(42, "Standard", 250, 83);
    const next = raceReducer(state, { type: "tick", watts: 250, dt: 1 });

    for (let i = 0; i < RACE_FIELD_SIZE; i++) {
      expect(next.riderDistancesM[i]).toBeGreaterThan(state.riderDistancesM[i]);
    }
  });

  it("moves bots at their target watts, integrated through advanceVirtualSpeed", () => {
    const state = initRaceState(42, "Standard", 250, 83);
    const next = raceReducer(state, { type: "tick", watts: 250, dt: 1 });

    const bot = next.botStates[0]!;
    // A sitting-in bot picks a target inside its own %FTP band.
    expect(bot.targetWatts).toBeGreaterThanOrEqual(bot.config.ftp * 0.75);
    expect(bot.targetWatts).toBeLessThanOrEqual(bot.config.ftp * 0.95);

    // Bot 0 is the leader: nobody ahead, so no drafting, and T1 is ~140 m out
    // — no braking. Its gain is exactly the forward-Euler trace at targetWatts.
    let v = RACE_ROLLING_START_MPS;
    let d = 0;
    for (let s = 0; s < subStepCount(1); s++) {
      v = advanceVirtualSpeed({
        watts: bot.targetWatts,
        gradePct: gradeAtDistance(raceGeometry, d),
        massKg: 83,
        speedMps: v,
        dt: RACE_SUBSTEP_SEC,
        cwKgPerM: SIM_CW_KG_PER_M,
      });
      d += v * RACE_SUBSTEP_SEC;
    }

    expect(next.riderDistancesM[0]).toBeCloseTo(d, 6);
  });

  it("a cracked bot slows down", () => {
    // The pack sits on the flat back straight so the descent cannot mask the
    // crack — bot 0 has blown up, everyone else is healthy.
    let state = {
      ...initRaceState(42, "Standard", 250, 83),
      riderDistancesM: [800, 802, 804, 806, 808, 810, 812, 814],
    };
    state = {
      ...state,
      botStates: state.botStates.map((b, i) =>
        i === 0 && b
          ? {
              ...b,
              cracked: true,
              tactical: "cracked",
              effort: { burnedJ: 99999, peakBurnedJ: 99999 },
            }
          : b,
      ),
    };

    const next = raceReducer(state, { type: "tick", watts: 250, dt: 1 });

    const crackedGain = next.riderDistancesM[0] - state.riderDistancesM[0];
    const healthyGain = next.riderDistancesM[1] - state.riderDistancesM[1];
    expect(crackedGain).toBeLessThan(healthyGain);
  });
});

describe("raceReducer — attacks", () => {
  const attackSetup = (): RaceRideState => ({
    ...initRaceState(42, "Standard", 250, 83),
    // Player a metre behind the leader on the flat sprint straight, clear of
    // every braking zone and drafting the leader's wheel.
    riderDistancesM: [1151, -2, -4, -6, 1150, -10, -12, -14],
  });

  it("latches an attack when the player holds ≥140% FTP near the pack", () => {
    let state = attackSetup();

    state = run(state, 350, 3);

    expect(state.attacking[state.playerIndex]).toBe(true);
    expect(state.overThresholdSec[state.playerIndex]).toBeGreaterThanOrEqual(3);
  });

  it("does not latch an attack below the hold", () => {
    let state = attackSetup();

    state = run(state, 250, 3);

    expect(state.attacking[state.playerIndex]).toBe(false);
  });

  it("has nearby bots cover when a rider attacks", () => {
    let state = attackSetup();

    state = run(state, 350, 3);

    // The leader is still within a few metres of the attacking player.
    expect(state.botStates[0]!.tactical).toBe("covering");
    // A bot far from the action stays sitting in.
    expect(state.botStates[5]!.tactical).toBe("sitting in");
  });
});

describe("raceReducer — finish", () => {
  it("places riders who haven't finished by distance when the player crosses", () => {
    // Everyone on the final lap; the player near the line, bots spread behind.
    let state = {
      ...initRaceState(42, "Standard", 250, 83),
      lap: RACE_LAPS - 1,
      riderLaps: new Array(RACE_FIELD_SIZE).fill(RACE_LAPS - 1),
      riderDistancesM: [900, 1000, 1100, 500, 1199, 600, 700, 800],
    };

    const next = raceReducer(state, { type: "tick", watts: 300, dt: 1 });

    expect(next.status).toBe("ended");
    expect(next.endReason).toBe("completed");
    expect(next.finishTimeSec[4]).not.toBeNull();
    expect(next.positions[4]).toBe(1);

    // Still-on-course riders place by distance, leader of the pack first.
    expect(next.positions[2]).toBeLessThan(next.positions[1]);
    expect(next.positions[1]).toBeLessThan(next.positions[0]);
    expect(next.positions[0]).toBeLessThan(next.positions[3]);
  });

  it("does not award a finish time to riders still on course", () => {
    let state = {
      ...initRaceState(42, "Standard", 250, 83),
      lap: RACE_LAPS - 1,
      riderLaps: new Array(RACE_FIELD_SIZE).fill(RACE_LAPS - 1),
      riderDistancesM: [900, 1000, 1100, 500, 1199, 600, 700, 800],
    };

    const next = raceReducer(state, { type: "tick", watts: 300, dt: 1 });

    expect(next.finishTimeSec[4]).not.toBeNull();
    for (let i = 0; i < RACE_FIELD_SIZE; i++) {
      if (i === 4) continue;
      expect(next.finishTimeSec[i]).toBeNull();
    }
  });
});

describe("determinism", () => {
  it("produces byte-identical state for the same seed and watts trace", () => {
    const run1 = runRace(42, 250, 10);
    const run2 = runRace(42, 250, 10);

    expect(run1.riderDistancesM).toEqual(run2.riderDistancesM);
    expect(run1.riderLaps).toEqual(run2.riderLaps);
    expect(run1.riderSpeedsMps).toEqual(run2.riderSpeedsMps);
    expect(run1.botStates.map((b) => b?.targetWatts)).toEqual(
      run2.botStates.map((b) => b?.targetWatts),
    );
    expect(run1.elapsedSec).toBe(run2.elapsedSec);
    expect(run1.lap).toBe(run2.lap);
    expect(run1.prngState).toBe(run2.prngState);
  });
});

function runRace(seed: number, watts: number, ticks: number): RaceRideState {
  let state = initRaceState(seed, "Standard", 250, 83);
  for (let i = 0; i < ticks; i++) {
    state = raceReducer(state, { type: "tick", watts, dt: 1 });
  }
  return state;
}

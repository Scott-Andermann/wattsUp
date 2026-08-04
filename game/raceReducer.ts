import type { RaceRideState, RaceRideAction } from "@/utilities/types";
import { advanceVirtualSpeed } from "@/game/coursePhysics";
import { initBudget, updateBudget } from "@/game/effortBudget";
import { defaultBudgetConfig } from "@/game/effortBudget";
import type { RaceDifficulty } from "@/game/raceFormat";
import {
  RACE_FIELD_SIZE,
  RACE_LAPS,
  RACE_ROLLING_START_MPS,
  makeRiderGrid,
} from "@/game/raceFormat";
import { trackPolyline, gradeAtDistance } from "@/tracks/geometry";
import { THE_BLOCK } from "@/tracks/theBlock";

/**
 * The one track a race runs on. Exported so the session hook computes terrain,
 * brake and draft grades on the same geometry the reducer integrates over.
 */
export const raceGeometry = trackPolyline(THE_BLOCK);

/** Seeded xorshift32 — deterministic PRNG. */
function nextRand(state: number): [number, number] {
  let x = state | 0;
  x ^= x << 13;
  x ^= x >> 17;
  x ^= x << 5;
  return [x >>> 0, (x >>> 0) / 4294967296];
}

export function initRaceState(
  seed: number,
  difficulty: RaceDifficulty,
  playerFtp: number,
  massKg: number,
): RaceRideState {
  const config = defaultBudgetConfig(playerFtp);
  const grid = makeRiderGrid(RACE_FIELD_SIZE, 2, 4);

  return {
    config,
    massKg,
    elapsedSec: 0,
    pausedSec: 0,
    wattSum: 0,
    maxWatts: 0,
    effort: initBudget(),
    distanceM: 0,
    speedMps: RACE_ROLLING_START_MPS,
    lap: 0,
    paused: false,
    status: "active",
    endReason: null,
    riderDistancesM: grid,
    riderLaps: new Array(RACE_FIELD_SIZE).fill(0),
    playerIndex: 4,
    seed,
    prngState: seed,
    difficulty,
  };
}

export function raceReducer(
  state: RaceRideState,
  action: RaceRideAction,
): RaceRideState {
  switch (action.type) {
    case "tick": {
      if (state.status === "ended") return state;
      if (state.paused) {
        return { ...state, pausedSec: state.pausedSec + action.dt };
      }

      const { watts, dt } = action;
      const playerSpeed = advanceVirtualSpeed({
        watts,
        gradePct: gradeAtDistance(raceGeometry, state.riderDistancesM[state.playerIndex]),
        massKg: state.massKg,
        speedMps: state.speedMps,
        dt,
      });

      const rawDistance = state.riderDistancesM[state.playerIndex] + playerSpeed * dt;
      const lapDistance = raceGeometry.lapDistanceM;
      let newLap = state.lap;
      let wrappedDistance = rawDistance;

      if (rawDistance >= lapDistance) {
        newLap = state.lap + 1;
        wrappedDistance = rawDistance - lapDistance;
      }

      const completed = newLap >= RACE_LAPS;
      const newDistances = [...state.riderDistancesM];
      newDistances[state.playerIndex] = completed ? lapDistance : wrappedDistance;

      const newLaps = [...state.riderLaps];
      newLaps[state.playerIndex] = newLap;

      let nextPrng: number;
      [nextPrng] = nextRand(state.prngState);

      return {
        ...state,
        elapsedSec: state.elapsedSec + dt,
        wattSum: state.wattSum + watts * dt,
        maxWatts: Math.max(state.maxWatts, watts),
        effort: updateBudget(state.effort, watts, dt, state.config),
        speedMps: playerSpeed,
        riderDistancesM: newDistances,
        riderLaps: newLaps,
        lap: newLap,
        prngState: nextPrng,
        status: completed ? "ended" : state.status,
        endReason: completed ? "completed" : state.endReason,
        paused: completed ? false : state.paused,
      };
    }

    case "pause":
      if (state.status === "ended" || state.paused) return state;
      return { ...state, paused: true };

    case "resume":
      if (state.status === "ended" || !state.paused) return state;
      return { ...state, paused: false };

    case "end":
      if (state.status === "ended") return state;
      return { ...state, status: "ended", endReason: "abandoned", paused: false };

    default:
      return state;
  }
}

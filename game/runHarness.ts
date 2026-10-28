import { CLIMB_PAR_PCT, grindWatts, holdBandWatts, rampWatts } from "@/game/runRooms";
import { initRunState, runReducer } from "@/game/runReducer";
import type { RunState } from "@/utilities/types";

/** Share of FTP the competent rider spins at outside a room. */
export const EASY_SPIN_PCT = 0.55;
/** Multiple of FTP the competent rider sprints at. */
export const SPRINT_FTP_MULT = 2;
/** Ample: a run reaches cooldown on its own; this only stops a runaway. */
const MAX_TICKS = 4 * 3600;

/**
 * Watts a steady, competent rider produces for the current phase. It reads
 * only what the HUD shows the rider.
 */
export function competentRunWatts(state: RunState): number {
  const { phase } = state;
  if (phase.kind === "room") {
    switch (phase.roomKind) {
      case "hold": {
        const [low, high] = holdBandWatts({ ftp: state.ftp });
        return (low + high) / 2;
      }
      case "climb":
        return state.ftp * CLIMB_PAR_PCT;
      case "grind":
        return grindWatts({ ftp: state.ftp });
      case "ramp":
        return rampWatts(phase.elapsedSec, { ftp: state.ftp });
      case "sprint":
        return state.ftp * SPRINT_FTP_MULT;
    }
  }
  return state.ftp * EASY_SPIN_PCT;
}

/**
 * Folds a whole run at one-second ticks until it reaches cooldown, with the
 * competent rider unless `watts` stands in for another.
 */
export function simulateRun(input: {
  seed: number;
  ftp: number;
  massKg: number;
  watts?: (state: RunState) => number;
}): RunState {
  const watts = input.watts ?? competentRunWatts;
  let state = initRunState({ seed: input.seed, ftp: input.ftp, massKg: input.massKg });
  for (let tick = 0; tick < MAX_TICKS && state.phase.kind !== "cooldown"; tick++) {
    state = runReducer(state, { type: "tick", watts: watts(state), dtSec: 1 });
  }
  return state;
}

import { climbParWatts, grindWatts, holdBandWatts, rampWatts } from "@/game/runRooms";
import { initRunState, roomContext, runReducer } from "@/game/runReducer";
import type { RunState } from "@/utilities/types";

/** Share of FTP the competent rider spins at outside a room. */
export const EASY_SPIN_PCT = 0.55;
/** Multiple of FTP the competent rider sprints at. */
export const SPRINT_FTP_MULT = 2;
/** Ample: a run reaches cooldown or maxRooms well inside it; this only stops a runaway. */
const MAX_TICKS = 4 * 3600;

/**
 * Watts a steady, competent rider produces for the current phase. It reads
 * only what the HUD shows the rider.
 */
export function competentRunWatts(state: RunState): number {
  const { phase } = state;
  if (phase.kind === "room") {
    const ctx = roomContext(state);
    switch (phase.roomKind) {
      case "hold": {
        const [low, high] = holdBandWatts(ctx);
        return (low + high) / 2;
      }
      case "climb":
        return climbParWatts(ctx);
      case "grind":
        return grindWatts(ctx);
      case "ramp":
        return rampWatts(phase.elapsedSec, ctx);
      case "sprint":
        return state.ftp * SPRINT_FTP_MULT;
    }
  }
  return state.ftp * EASY_SPIN_PCT;
}

/**
 * Folds a run at one-second ticks until it reaches cooldown, with the
 * competent rider unless `watts` stands in for another. Endless never ends for
 * a rider who holds every target, so the rider taps End once `maxRooms` rooms
 * have closed.
 */
export function simulateRun(input: {
  seed: number;
  ftp: number;
  massKg: number;
  maxRooms: number;
  watts?: (state: RunState) => number;
}): RunState {
  const watts = input.watts ?? competentRunWatts;
  let state = initRunState({ seed: input.seed, ftp: input.ftp, massKg: input.massKg });
  for (let tick = 0; tick < MAX_TICKS && state.phase.kind !== "cooldown"; tick++) {
    if (state.rooms.length >= input.maxRooms) return runReducer(state, { type: "end" });
    state = runReducer(state, { type: "tick", watts: watts(state), dtSec: 1 });
  }
  return state;
}

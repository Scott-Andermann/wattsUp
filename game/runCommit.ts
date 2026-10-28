import type { BuildRideCommitOptions } from "@/game/types";
import type { RideCommit, RunResult, RunState, StoredRideOutcome } from "@/utilities/types";

export const RUN_SIGNATURE = "run";
export const RUN_NAME = "Run";
/** A completed run shorter than this does not count toward the ride tally. */
export const MIN_COUNTED_RUN_SEC = 300;

/**
 * A run saved the way a race is: its burn but no crack data, and `freeRide` so
 * the capacity bracket skips it. Run cracks are game events, not capacity
 * evidence. Completed means the finish was reached, however the run ended.
 */
export function buildRunCommit(state: RunState, options: BuildRideCommitOptions): RideCommit {
  const completed = state.scoreAtFinish !== null;
  return {
    rideId: options.rideId,
    workoutSignature: RUN_SIGNATURE,
    workoutName: RUN_NAME,
    endedAtMs: options.endedAtMs,
    ftpAtRide: options.ftpAtRide,
    totalBurnJ: state.effort.burnedJ,
    peakBurnJ: state.effort.peakBurnedJ,
    cracked: false,
    burnAtCrackJ: null,
    crackAtElapsedSec: null,
    pausedSec: state.pausedSec,
    elapsedSec: state.elapsedSec,
    distanceM: options.distanceM,
    endReason: completed ? "completed" : "abandoned",
    records: [],
    countsAsCompletedRide: completed && state.elapsedSec >= MIN_COUNTED_RUN_SEC,
    freeRide: true,
    runResult: toRunResult(state),
  };
}

/** The run as it stands, in the shape it is saved and shown in. */
export function toRunResult(state: RunState): RunResult {
  return {
    seed: state.seed,
    score: state.score,
    scoreAtFinish: state.scoreAtFinish,
    roomsRidden: state.rooms.length,
    roomsCleared: state.rooms.filter((r) => r.cleared).length,
    endCause: state.endCause,
    cards: state.cards.map((c) => c.id),
    rooms: state.rooms,
  };
}

/** The highest run score in the rider's history; null when there are no runs. */
export function bestRunScore(outcomes: StoredRideOutcome[]): number | null {
  let best: number | null = null;
  for (const o of outcomes) {
    if (!o.runResult) continue;
    if (best === null || o.runResult.score > best) best = o.runResult.score;
  }
  return best;
}

/**
 * Whether a score beats the personal best. With no best to beat (the first
 * run, or history not loaded) there is no flag.
 */
export function isNewBest(score: number, best: number | null): boolean {
  return best !== null && score > best;
}

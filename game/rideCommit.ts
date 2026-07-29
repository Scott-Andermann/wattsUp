import type { CourseResult } from "@/game/courseCommit";
import type { RideState } from "@/game/rideReducer";

export const DEFAULT_WORKOUT_NAME = "default ride";

export interface RideCommitRecord {
  patternKey: string;
  bestAvgWatts: number;
}

export interface RideCommit {
  rideId: string;
  workoutSignature: string;
  workoutName: string;
  endedAtMs: number;
  ftpAtRide: number;
  totalBurnJ: number;
  peakBurnJ: number;
  cracked: boolean;
  burnAtCrackJ: number | null;
  crackAtElapsedSec: number | null;
  pausedSec: number;
  /** Active ride time in seconds (excludes paused time). */
  elapsedSec: number;
  /** Metres covered, integrated from trainer speed by the recorder. */
  distanceM: number;
  endReason: "completed" | "abandoned";
  /** Only the results that beat their loaded record. */
  records: RideCommitRecord[];
  /** Whether this ride counts toward the rider's ride tally. */
  countsAsCompletedRide: boolean;
  /** True for an unstructured ride: no plan, no targets, no effort records. */
  freeRide: boolean;
  /**
   * Present only on a course ride. Optional for the same reason `distanceM`
   * is optional on `StoredRideOutcome`: every ride written before courses
   * existed has none.
   */
  courseResult?: CourseResult;
}

export interface BuildRideCommitOptions {
  rideId: string;
  ftpAtRide: number;
  endedAtMs: number;
  /** From the recorder's snapshot. No game rule reads it. */
  distanceM: number;
}

/**
 * Flatten a finished ride into the plain payload the persistence layer writes,
 * so `services/` never depends on reducer internals. Call this AFTER any
 * post-ride reclassification, so the corrected label is what gets stored.
 */
export function buildRideCommit(
  state: RideState,
  options: BuildRideCommitOptions
): RideCommit {
  const endReason = state.endReason ?? "abandoned";

  // A workout can finalize more than one set under the same patternKey (e.g.
  // [2x60, 1x120, 2x60]); the reducer can legitimately flag more than one of
  // them as a PR if each beats the one before it. Only one persisted record
  // per patternKey makes sense, so keep the highest.
  const bestByPatternKey = new Map<string, number>();
  for (const result of state.setResults) {
    if (!result.isNewPR) continue;
    const existing = bestByPatternKey.get(result.patternKey);
    if (existing === undefined || result.avgWatts > existing) {
      bestByPatternKey.set(result.patternKey, result.avgWatts);
    }
  }

  return {
    rideId: options.rideId,
    workoutSignature: state.stage.workoutSignature,
    workoutName: DEFAULT_WORKOUT_NAME,
    endedAtMs: options.endedAtMs,
    ftpAtRide: options.ftpAtRide,
    totalBurnJ: state.effort.burnedJ,
    peakBurnJ: state.effort.peakBurnedJ,
    cracked: state.cracked,
    burnAtCrackJ: state.burnAtCrackJ,
    crackAtElapsedSec: state.crackAtElapsedSec,
    pausedSec: state.pausedSec,
    elapsedSec: state.elapsedSec,
    distanceM: options.distanceM,
    endReason,
    records: Array.from(bestByPatternKey, ([patternKey, bestAvgWatts]) => ({
      patternKey,
      bestAvgWatts,
    })),
    countsAsCompletedRide: endReason === "completed",
    freeRide: false,
  };
}

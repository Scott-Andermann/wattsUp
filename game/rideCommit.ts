import type { RideState } from "@/game/rideReducer";

export interface RideCommitRecord {
  patternKey: string;
  bestAvgWatts: number;
}

export interface RideCommit {
  rideId: string;
  workoutSignature: string;
  endedAtMs: number;
  ftpAtRide: number;
  totalBurnJ: number;
  peakBurnJ: number;
  cracked: boolean;
  burnAtCrackJ: number | null;
  crackAtElapsedSec: number | null;
  pausedSec: number;
  endReason: "completed" | "abandoned";
  /** Only the results that beat their loaded record. */
  records: RideCommitRecord[];
  countsAsCompletedRide: boolean;
}

export interface BuildRideCommitOptions {
  rideId: string;
  ftpAtRide: number;
  endedAtMs: number;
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

  return {
    rideId: options.rideId,
    workoutSignature: state.stage.workoutSignature,
    endedAtMs: options.endedAtMs,
    ftpAtRide: options.ftpAtRide,
    totalBurnJ: state.effort.burnedJ,
    peakBurnJ: state.effort.peakBurnedJ,
    cracked: state.cracked,
    burnAtCrackJ: state.burnAtCrackJ,
    crackAtElapsedSec: state.crackAtElapsedSec,
    pausedSec: state.pausedSec,
    endReason,
    records: state.setResults
      .filter((result) => result.isNewPR)
      .map((result) => ({ patternKey: result.patternKey, bestAvgWatts: result.avgWatts })),
    countsAsCompletedRide: endReason === "completed",
  };
}

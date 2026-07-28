import type { FreeRideState } from "@/game/freeRideReducer";
import type { BuildRideCommitOptions, RideCommit } from "@/game/rideCommit";

/** What History shows as the row's primary label. */
export const FREE_RIDE_NAME = "Just Ride";

/** There is no structure to hash, so every free ride shares one sentinel. */
export const FREE_RIDE_SIGNATURE = "free";

/** Riding seconds a free ride must reach before it counts toward the tally. */
export const MIN_COUNTED_FREE_RIDE_SEC = 300;

/**
 * Flatten a finished free ride into the same payload the workout path
 * produces, so the persistence layer needs no free-ride branch of its own.
 *
 * `cracked` is hardcoded false rather than detected: the shortfall detector
 * measures against an interval's target, and a free ride has none. That is
 * also why `freeRide` exists — the capacity model must not read this as a
 * survived burn (see `estimateCapacity`).
 */
export function buildFreeRideCommit(
  state: FreeRideState,
  options: BuildRideCommitOptions
): RideCommit {
  return {
    rideId: options.rideId,
    workoutSignature: FREE_RIDE_SIGNATURE,
    workoutName: FREE_RIDE_NAME,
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
    // A free ride the rider ends is finished, not abandoned.
    endReason: "completed",
    records: [],
    countsAsCompletedRide: state.elapsedSec >= MIN_COUNTED_FREE_RIDE_SEC,
    freeRide: true,
  };
}

import type { RideInterval } from "@/utilities/types";
import { expandWorkout } from "@/workouts/expand";
import { resolveWorkout } from "@/workouts/resolve";

/**
 * Collapse each ramp to its mean target.
 *
 * The gamification layer's `Landmark` carries a single scalar `targetWatts`,
 * and a ramp has no single value. Mean is correct for warmups and cooldowns —
 * the only landmarks the crack detector skips anyway. It understates a ramp
 * test; subdividing instead was rejected because `detectEffortSets()` would
 * then see a run of bogus reps.
 */
export function flattenRampsToMean(intervals: RideInterval[]): RideInterval[] {
  return intervals.map((interval) => {
    if (interval.powerEndValue === null) return interval;

    return {
      ...interval,
      powerValue: Math.round((interval.powerValue + interval.powerEndValue) / 2),
      powerEndValue: null,
    };
  });
}

/** The whole contract with the gamification layer: a flat interval list. */
export async function loadRideIntervals(
  workoutId: string
): Promise<RideInterval[] | null> {
  const workout = await resolveWorkout(workoutId);
  if (!workout) return null;

  const intervals = flattenRampsToMean(expandWorkout(workout));
  // A workout with no segments (or an empty repeat) expands to `[]`, which
  // `?? undefined` would let straight through — the caller falls back to
  // `DEFAULT_WORKOUT` only on `null`, not on an empty array.
  return intervals.length > 0 ? intervals : null;
}

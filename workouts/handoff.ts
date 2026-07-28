import { expandWorkout } from "@/workouts/expand";
import { resolveWorkout } from "@/workouts/resolve";
import type { RideInterval } from "@/workouts/types";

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
    if (interval.powerEndValue === undefined) return interval;

    const { powerEndValue, ...rest } = interval;

    return {
      ...rest,
      powerValue: Math.round((interval.powerValue + powerEndValue) / 2),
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

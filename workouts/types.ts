/**
 * Workout helpers that need no more than the shared model.
 *
 * The workout domain types themselves — `Workout`, `WorkoutSegment`,
 * `RideInterval`, `Zone` and friends — are read by `app/`, `components/`,
 * `game/`, `hooks/` and `services/` as well, so they live in
 * `utilities/types.ts`.
 */

import type { Workout } from "@/utilities/types";

export const isGeneratedWorkout = (workout: Workout): boolean =>
  workout.mode !== undefined;

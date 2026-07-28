import { expandWorkout } from "@/workouts/expand";
import { isGeneratedWorkout } from "@/workouts/types";
import type { RideInterval, Workout } from "@/workouts/types";

export const MAX_NAME_LEN = 60;
export const MIN_INTERVAL_SEC = 5;
export const MAX_INTERVAL_SEC = 4 * 3600;
export const MAX_WORKOUT_SEC = 6 * 3600;
export const MIN_PERCENT = 1;
export const MAX_PERCENT = 200;
export const MIN_WATTS = 1;
export const MAX_WATTS = 2000;
export const MIN_REPS = 2;
export const MAX_REPS = 20;

export interface ValidationError {
  /** Id of the offending segment, or "name" / "workout" for whole-workout rules. */
  path: string;
  message: string;
}

export interface ValidationResult {
  ok: boolean;
  errors: ValidationError[];
}

const DURATION_MESSAGE = "Interval must be between 5s and 4h";
const PERCENT_MESSAGE = "Power must be between 1% and 200% FTP";
const WATTS_MESSAGE = "Power must be between 1W and 2000W";

function checkInterval(
  interval: RideInterval,
  path: string,
  source: Workout["source"],
  errors: ValidationError[]
): void {
  if (
    !Number.isFinite(interval.duration) ||
    interval.duration < MIN_INTERVAL_SEC ||
    interval.duration > MAX_INTERVAL_SEC
  ) {
    errors.push({ path, message: DURATION_MESSAGE });
  }

  if (source === "catalog" && interval.powerType !== "percent") {
    errors.push({ path, message: "Catalog workouts must use %FTP, not watts" });
  }

  const [min, max, message] =
    interval.powerType === "percent"
      ? ([MIN_PERCENT, MAX_PERCENT, PERCENT_MESSAGE] as const)
      : ([MIN_WATTS, MAX_WATTS, WATTS_MESSAGE] as const);

  const targets = [interval.powerValue];
  if (interval.powerEndValue !== undefined) targets.push(interval.powerEndValue);

  for (const target of targets) {
    if (!Number.isFinite(target) || target < min || target > max) {
      errors.push({ path, message });
      break;
    }
  }
}

export function validateWorkout(workout: Workout): ValidationResult {
  const errors: ValidationError[] = [];

  if (workout.name.trim().length === 0) {
    errors.push({ path: "name", message: "Name is required" });
  } else if (workout.name.length > MAX_NAME_LEN) {
    errors.push({
      path: "name",
      message: `Name must be ${MAX_NAME_LEN} characters or fewer`,
    });
  }

  // A generated workout has no segments by design; only the name rule applies.
  if (isGeneratedWorkout(workout)) {
    return { ok: errors.length === 0, errors };
  }

  for (const segment of workout.segments) {
    if (segment.kind === "interval") {
      checkInterval(segment.interval, segment.id, workout.source, errors);
      continue;
    }

    if (segment.reps < MIN_REPS || segment.reps > MAX_REPS) {
      errors.push({
        path: segment.id,
        message: `Repeat must be between ${MIN_REPS} and ${MAX_REPS} reps`,
      });
    }

    if (segment.children.length === 0) {
      errors.push({ path: segment.id, message: "Repeat needs at least one interval" });
      continue;
    }

    for (const child of segment.children) {
      checkInterval(child, child.id, workout.source, errors);
    }
  }

  const expanded = expandWorkout(workout);

  if (expanded.length === 0) {
    errors.push({ path: "workout", message: "Workout needs at least one interval" });
  }

  const totalSec = expanded.reduce((acc, i) => acc + i.duration, 0);
  if (totalSec > MAX_WORKOUT_SEC) {
    errors.push({ path: "workout", message: "Workout must be 6h or shorter" });
  }

  return { ok: errors.length === 0, errors };
}

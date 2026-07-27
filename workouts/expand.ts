import type { RideInterval, Workout } from "@/workouts/types";

/**
 * Flatten the authored form into the interval list every consumer reads.
 *
 * Flattens *structure*, not power: a ramp stays one interval carrying both
 * endpoints. Derived ids are `${segmentId}:${rep}:${childId}` so a chart can key
 * stably across edits and an interval can be traced back to its segment.
 */
export function expandWorkout(workout: Workout): RideInterval[] {
  const out: RideInterval[] = [];

  for (const segment of workout.segments) {
    if (segment.kind === "interval") {
      out.push({ ...segment.interval, id: `${segment.id}:0:${segment.interval.id}` });
      continue;
    }

    for (let rep = 0; rep < segment.reps; rep++) {
      for (const child of segment.children) {
        out.push({ ...child, id: `${segment.id}:${rep}:${child.id}` });
      }
    }
  }

  return out;
}

/**
 * Resolve an interval's target to watts. `endW` equals `startW` unless the
 * interval is a ramp.
 */
export function resolveWatts(
  interval: RideInterval,
  ftp: number
): { startW: number; endW: number } {
  const toWatts = (value: number) =>
    interval.powerType === "percent" ? (value / 100) * ftp : value;

  const startW = toWatts(interval.powerValue);
  const endW =
    interval.powerEndValue === undefined ? startW : toWatts(interval.powerEndValue);

  return { startW, endW };
}

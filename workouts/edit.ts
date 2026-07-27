import type { RideInterval, Workout, WorkoutSegment } from "@/workouts/types";

/** Defaults for a freshly added interval: five minutes of endurance riding. */
export const DEFAULT_INTERVAL_SEC = 300;
export const DEFAULT_INTERVAL_PCT = 65;

export function emptyWorkout(newId: () => string): Workout {
  return {
    id: newId(),
    name: "New Workout",
    description: "",
    segments: [],
    source: "user",
  };
}

const newInterval = (newId: () => string): RideInterval => ({
  id: newId(),
  duration: DEFAULT_INTERVAL_SEC,
  powerValue: DEFAULT_INTERVAL_PCT,
  powerType: "percent",
});

/** Append an interval. Task 14 adds the `blockId` path for repeat blocks. */
export function addInterval(workout: Workout, newId: () => string): Workout {
  const segment: WorkoutSegment = {
    kind: "interval",
    id: newId(),
    interval: newInterval(newId),
  };

  return { ...workout, segments: [...workout.segments, segment] };
}

export function updateInterval(
  workout: Workout,
  intervalId: string,
  patch: Partial<RideInterval>
): Workout {
  const patchInterval = (interval: RideInterval): RideInterval =>
    interval.id === intervalId ? { ...interval, ...patch } : interval;

  return {
    ...workout,
    segments: workout.segments.map((segment) =>
      segment.kind === "interval"
        ? { ...segment, interval: patchInterval(segment.interval) }
        : { ...segment, children: segment.children.map(patchInterval) }
    ),
  };
}

export function removeInterval(workout: Workout, intervalId: string): Workout {
  return {
    ...workout,
    segments: workout.segments
      .map((segment) =>
        segment.kind === "interval"
          ? segment
          : { ...segment, children: segment.children.filter((c) => c.id !== intervalId) }
      )
      .filter(
        (segment) => segment.kind !== "interval" || segment.interval.id !== intervalId
      ),
  };
}

export function moveSegment(
  workout: Workout,
  segmentId: string,
  direction: "up" | "down"
): Workout {
  const index = workout.segments.findIndex((segment) => segment.id === segmentId);
  const target = direction === "up" ? index - 1 : index + 1;

  if (index === -1 || target < 0 || target >= workout.segments.length) return workout;

  const segments = [...workout.segments];
  [segments[index], segments[target]] = [segments[target], segments[index]];

  return { ...workout, segments };
}

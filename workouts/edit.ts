import type { RideInterval, Workout, WorkoutSegment } from "@/utilities/types";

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
  powerEndValue: null,
  powerType: "percent",
  targetRpm: null,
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

/**
 * Merge `patch` onto `target`, but DELETE keys whose patch value is
 * explicitly `undefined` rather than spreading them in. Under the null
 * contract a cleared field is expressed as `null` — every caller here
 * passes that, never `undefined` — but `Partial<RideInterval>` still admits
 * an explicit `undefined` (tsconfig sets `strict` without
 * `exactOptionalPropertyTypes`), and Firestore's `set()` rejects any payload
 * carrying an own `undefined` value. Scrubbing here keeps that guarantee
 * even if a future caller doesn't hold the convention.
 */
function applyPatch<T extends object>(target: T, patch: Partial<T>): T {
  const next: T = { ...target, ...patch };
  for (const key of Object.keys(patch) as (keyof T)[]) {
    if (patch[key] === undefined) delete next[key];
  }
  return next;
}

export function updateInterval(
  workout: Workout,
  intervalId: string,
  patch: Partial<RideInterval>
): Workout {
  const patchInterval = (interval: RideInterval): RideInterval =>
    interval.id === intervalId ? applyPatch(interval, patch) : interval;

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

/** Default rep count for a freshly added repeat block. */
export const DEFAULT_REPS = 2;

export function addRepeat(workout: Workout, newId: () => string): Workout {
  const segment: WorkoutSegment = {
    kind: "repeat",
    id: newId(),
    reps: DEFAULT_REPS,
    children: [],
  };

  return { ...workout, segments: [...workout.segments, segment] };
}

export function addIntervalToBlock(
  workout: Workout,
  blockId: string,
  newId: () => string
): Workout {
  return {
    ...workout,
    segments: workout.segments.map((segment) =>
      segment.kind === "repeat" && segment.id === blockId
        ? { ...segment, children: [...segment.children, newInterval(newId)] }
        : segment
    ),
  };
}

export function updateRepeat(
  workout: Workout,
  blockId: string,
  patch: { reps: number }
): Workout {
  return {
    ...workout,
    segments: workout.segments.map((segment) =>
      segment.kind === "repeat" && segment.id === blockId
        ? applyPatch(segment, patch)
        : segment
    ),
  };
}

export function removeSegment(workout: Workout, segmentId: string): Workout {
  return {
    ...workout,
    segments: workout.segments.filter((segment) => segment.id !== segmentId),
  };
}

/** Reorder a child inside its own block. Children never cross a block boundary. */
export function moveChild(
  workout: Workout,
  blockId: string,
  intervalId: string,
  direction: "up" | "down"
): Workout {
  return {
    ...workout,
    segments: workout.segments.map((segment) => {
      if (segment.kind !== "repeat" || segment.id !== blockId) return segment;

      const index = segment.children.findIndex((child) => child.id === intervalId);
      const target = direction === "up" ? index - 1 : index + 1;

      if (index === -1 || target < 0 || target >= segment.children.length) return segment;

      const children = [...segment.children];
      [children[index], children[target]] = [children[target], children[index]];

      return { ...segment, children };
    }),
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

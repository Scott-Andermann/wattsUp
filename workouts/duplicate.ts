import type { RideInterval, Workout, WorkoutSegment } from "@/workouts/types";
import { MAX_NAME_LEN } from "@/workouts/validate";

const COPY_SUFFIX = " (copy)";

/**
 * Copy a workout into the rider's own library. Pure: `newId` is injected so
 * `/workouts` stays free of `Math.random()` and tests stay deterministic.
 *
 * This is the only way a catalog workout becomes editable. The builder holds
 * the result as unsaved state and writes it through the ordinary save path, so
 * an abandoned duplicate leaves nothing behind.
 */
export function duplicateWorkout(
  source: Workout,
  authorUid: string,
  newId: () => string,
): Workout {
  const copyInterval = (interval: RideInterval): RideInterval => ({
    ...interval,
    id: newId(),
  });

  const copySegment = (segment: WorkoutSegment): WorkoutSegment =>
    segment.kind === "interval"
      ? {
          kind: "interval",
          id: newId(),
          interval: copyInterval(segment.interval),
        }
      : {
          kind: "repeat",
          id: newId(),
          reps: segment.reps,
          children: segment.children.map(copyInterval),
        };

  // Take the workout id first so it is deterministic; mapping segments consumes
  // the rest of the sequence. The test asserts `copy.id === "new0"`.
  const id = newId();
  const segments = source.segments.map(copySegment);
  console.log("🚀 ~ duplicateWorkout ~ segments:", segments)
  const name = `${source.name}${COPY_SUFFIX}`;

  return {
    id,
    name:
      name.length > MAX_NAME_LEN
        ? `${source.name.slice(0, MAX_NAME_LEN - COPY_SUFFIX.length)}${COPY_SUFFIX}`
        : name,
    description: source.description,
    segments,
    source: "user",
    authorUid,
  };
}

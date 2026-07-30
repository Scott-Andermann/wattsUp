import type { RideInterval, Workout, WorkoutSegment } from "@/utilities/types";
import { AUTHORED_WORKOUTS } from "@/workouts/catalog/index";
import { ftpRampWorkout } from "@/workouts/ftpRampWorkout";
import { validateWorkout } from "@/workouts/validate";

/**
 * Workouts whose intervals are generated at ride time rather than authored.
 * The spread adds the empty `segments` the `Workout` type requires without
 * editing `ftpRampWorkout.ts`, which another feature owns.
 */
const GENERATED_WORKOUTS: Workout[] = [{ ...ftpRampWorkout, segments: [] }];

export const CATALOG_ID_PREFIX = "catalog:";

/**
 * The compact form catalog JSON is authored in. Durations are seconds and
 * targets are % of FTP — there is deliberately no watts key, so a catalog
 * workout cannot be authored against absolute power.
 */
export interface AuthoredInterval {
  sec: number;
  pct: number;
  to?: number; // ramp end, % of FTP
  rpm?: number;
}

export interface AuthoredRepeat {
  reps: number;
  children: AuthoredInterval[];
}

export type AuthoredSegment = AuthoredInterval | AuthoredRepeat;

export interface AuthoredWorkout {
  slug: string;
  name: string;
  description: string;
  segments: AuthoredSegment[];
}

const isRepeat = (segment: AuthoredSegment): segment is AuthoredRepeat =>
  (segment as AuthoredRepeat).children !== undefined;

const toInterval = (authored: AuthoredInterval, id: string): RideInterval => ({
  id,
  duration: authored.sec,
  powerValue: authored.pct,
  powerEndValue: authored.to ?? null,
  powerType: "percent",
  targetRpm: authored.rpm ?? null,
});

/** Expand the authoring format into a full `Workout` with generated ids. */
export function normalizeAuthored(authored: AuthoredWorkout): Workout {
  const segments: WorkoutSegment[] = authored.segments.map((segment, index) => {
    const segmentId = `${authored.slug}-s${index}`;

    if (isRepeat(segment)) {
      return {
        kind: "repeat",
        id: segmentId,
        reps: segment.reps,
        children: segment.children.map((child, childIndex) =>
          toInterval(child, `${segmentId}-c${childIndex}`)
        ),
      };
    }

    return {
      kind: "interval",
      id: segmentId,
      interval: toInterval(segment, `${segmentId}-i`),
    };
  });

  return {
    id: `${CATALOG_ID_PREFIX}${authored.slug}`,
    name: authored.name,
    description: authored.description,
    segments,
    source: "catalog",
  };
}

/**
 * Normalize and validate a list of authored workouts, dropping any that fail.
 *
 * A malformed workout must not blank the Library — the test suite is what
 * catches a bad seed workout before it ships, and this is the runtime net
 * behind it. Exported so the skip path is testable without a bad JSON fixture
 * in the shipped catalog.
 */
export function loadAuthored(authored: AuthoredWorkout[]): Workout[] {
  const loaded: Workout[] = [];

  for (const entry of authored) {
    const workout = normalizeAuthored(entry);
    const { ok, errors } = validateWorkout(workout);

    if (!ok) {
      console.warn(
        `Skipping invalid catalog workout "${entry.slug}": ${errors
          .map((e) => e.message)
          .join(", ")}`
      );
      continue;
    }

    loaded.push(workout);
  }

  return loaded;
}

/**
 * The bundled library. Async and Promise-returning despite being synchronous
 * today — this is the seam a remote catalog would replace, and swapping it
 * changes only this file.
 */
export async function loadCatalog(): Promise<Workout[]> {
  return [...loadAuthored(AUTHORED_WORKOUTS), ...GENERATED_WORKOUTS];
}

import { AUTHORED_COURSES } from "@/courses/catalog/index";
import type { AuthoredCourse } from "@/courses/types";
import type { Course } from "@/utilities/types";

export const COURSE_ID_PREFIX = "course:";

/**
 * The steepest gradient a catalog course may author.
 *
 * There is no trainer-difficulty scaling in this cut, so the true grade
 * reaches the trainer. 8% is roughly the ceiling that stays rideable at ~60rpm
 * on a 34x28. Raise this only alongside a difficulty setting.
 */
export const MAX_AUTHORED_GRADE_PCT = 8;

/**
 * The steepest gradient an imported GPX course may hold.
 *
 * Higher than the authored cap because real terrain is steeper than anything
 * worth hand-authoring: a 100 m stretch of a real climb reaches 12-15%
 * routinely. Anything above this in the source file is elevation noise on a
 * single trackpoint rather than road, and is clamped at sample time.
 */
export const MAX_IMPORTED_GRADE_PCT = 15;

const gradeCapFor = (source: Course["source"]): number =>
  source === "user" ? MAX_IMPORTED_GRADE_PCT : MAX_AUTHORED_GRADE_PCT;

export function normalizeAuthoredCourse(authored: AuthoredCourse): Course {
  return {
    id: `${COURSE_ID_PREFIX}${authored.slug}`,
    name: authored.name,
    description: authored.description,
    archetype: authored.archetype,
    source: "catalog",
    laps: authored.laps,
    segments: authored.segments.map((segment, index) => ({
      id: `${authored.slug}-s${index}`,
      name: segment.name,
      distanceM: segment.m,
      gradePct: segment.pct,
    })),
  };
}

export function validateCourse(course: Course): {
  ok: boolean;
  errors: string[];
} {
  const errors: string[] = [];

  if (course.segments.length === 0) {
    errors.push("course has no segments");
  }
  if (course.laps !== undefined && course.laps < 1) {
    errors.push("lap count must be at least 1");
  }

  const cap = gradeCapFor(course.source);

  const seen = new Set<string>();
  for (const segment of course.segments) {
    if (segment.distanceM <= 0) {
      errors.push(`segment "${segment.name}" has no length`);
    }
    if (Math.abs(segment.gradePct) > cap) {
      errors.push(`segment "${segment.name}" exceeds the ${cap}% gradient cap`);
    }
    if (seen.has(segment.id)) {
      errors.push(`duplicate segment id "${segment.id}"`);
    }
    seen.add(segment.id);
  }

  return { ok: errors.length === 0, errors };
}

/**
 * Normalize and validate authored courses, dropping any that fail.
 *
 * A malformed course must not blank the library — the test suite is what
 * catches a bad seed course before it ships, and this is the runtime net
 * behind it. Mirrors `loadAuthored` in `workouts/catalog.ts`.
 */
export function loadAuthoredCourses(authored: AuthoredCourse[]): Course[] {
  const loaded: Course[] = [];

  for (const entry of authored) {
    const course = normalizeAuthoredCourse(entry);
    const { ok, errors } = validateCourse(course);

    if (!ok) {
      console.warn(
        `Skipping invalid catalog course "${entry.slug}": ${errors.join(", ")}`,
      );
      continue;
    }

    loaded.push(course);
  }

  return loaded;
}

/**
 * The bundled library. Async and Promise-returning despite being synchronous
 * today — this is the seam a remote catalog would replace, matching
 * `loadCatalog` in `workouts/catalog.ts`.
 */
export async function loadCourseCatalog(): Promise<Course[]> {
  return loadAuthoredCourses(AUTHORED_COURSES);
}

export function findCourse(courses: Course[], id: string): Course | null {
  return courses.find((course) => course.id === id) ?? null;
}

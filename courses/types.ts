/**
 * Types read only inside `courses/`. No logic.
 *
 * The course model the rest of the app also reads — `Course`, `CourseSegment`,
 * `CourseArchetype`, `ExpandedSegment` — lives in `utilities/types.ts`. What
 * stays here is the authoring format the catalog JSON is written in, which
 * nothing outside this directory has any reason to know about.
 */

import type { CourseArchetype } from "@/utilities/types";

/** The compact form catalog JSON is authored in: metres and percent. */
export interface AuthoredCourseSegment {
  name: string;
  m: number;
  pct: number;
}

export interface AuthoredCourse {
  slug: string;
  name: string;
  description: string;
  archetype: CourseArchetype;
  laps?: number;
  segments: AuthoredCourseSegment[];
}

export type CourseArchetype = "climb" | "rolling" | "crit" | "flat";

/** One authored stretch of road at a constant gradient. */
export interface CourseSegment {
  id: string;
  name: string; // "The Wall", "False flat"
  distanceM: number;
  /** Percentage: 6.5 means 6.5%. Descents are negative. */
  gradePct: number;
}

export interface Course {
  id: string;
  name: string;
  description: string;
  archetype: CourseArchetype;
  segments: CourseSegment[];
  /** The segment list repeats this many times. Absent means one pass. */
  laps?: number;
}

/**
 * One traversal of one authored segment, placed on the course.
 *
 * Two identities, deliberately separate. `lap` distinguishes instances so the
 * splits table can show lap 1 against lap 8; `segmentId` is stable across laps
 * so records do not fragment — a record is about the effort, not about where
 * in the ride it sat. Nothing suffixes an id.
 */
export interface ExpandedSegment {
  segmentId: string;
  lap: number;
  name: string;
  startDistanceM: number;
  distanceM: number;
  gradePct: number;
}

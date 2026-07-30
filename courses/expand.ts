import type { Course, ExpandedSegment } from "@/utilities/types";

/**
 * Flatten the authored form into the segment list every consumer reads,
 * directly parallel to how `workouts/expand.ts` expands a `RepeatBlock`.
 */
export function expandCourse(course: Course): ExpandedSegment[] {
  const laps = course.laps && course.laps > 0 ? course.laps : 1;
  const out: ExpandedSegment[] = [];
  let startDistanceM = 0;

  for (let lap = 0; lap < laps; lap++) {
    for (const segment of course.segments) {
      out.push({
        segmentId: segment.id,
        lap,
        name: segment.name,
        startDistanceM,
        distanceM: segment.distanceM,
        gradePct: segment.gradePct,
      });
      startDistanceM += segment.distanceM;
    }
  }

  return out;
}

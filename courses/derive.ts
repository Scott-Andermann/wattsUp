import { expandCourse } from "@/courses/expand";
import type { Course, ExpandedSegment } from "@/utilities/types";

export interface CourseMetadata {
  totalDistanceM: number;
  elevationGainM: number;
  maxGradePct: number;
}

/**
 * Rise over a segment. `distanceM` is treated as horizontal run rather than
 * distance along the slope; at the gradients this app authors (≤8%) the two
 * differ by under a third of a percent.
 */
export function segmentRiseM(segment: ExpandedSegment): number {
  return segment.distanceM * (segment.gradePct / 100);
}

export function deriveCourseMetadata(course: Course): CourseMetadata {
  let totalDistanceM = 0;
  let elevationGainM = 0;
  let maxGradePct = 0;

  for (const segment of expandCourse(course)) {
    totalDistanceM += segment.distanceM;
    // Descents do not subtract: elevation gain is what the rider climbed.
    if (segment.gradePct > 0) elevationGainM += segmentRiseM(segment);
    maxGradePct = Math.max(maxGradePct, segment.gradePct);
  }

  return { totalDistanceM, elevationGainM, maxGradePct };
}

/** Metres as the library, detail and HUD all render them. */
export const formatKm = (metres: number): string =>
  `${(metres / 1000).toFixed(1)} km`;

import { segmentRiseM } from "@/courses/derive";
import type { ExpandedSegment, KeyStretch } from "@/utilities/types";

/** Where the rider is, and what is coming. */
export interface CoursePosition {
  segmentIndex: number;
  segment: ExpandedSegment;
  gradePct: number;
  distanceIntoSegmentM: number;
  /** Climbed so far. Descents never subtract from it. */
  elevationGainM: number;
  remainingM: number;
  /** Null on the final segment. */
  next: { segment: ExpandedSegment; distanceToM: number } | null;
}

export function courseTotalDistanceM(segments: ExpandedSegment[]): number {
  const last = segments[segments.length - 1];
  return last ? last.startDistanceM + last.distanceM : 0;
}

/**
 * Resolve a distance along the course into a position.
 *
 * Distance is clamped to the course, so a final tick that overshoots the
 * finish reports the last segment complete rather than running off the end.
 */
export function trackPosition(
  segments: ExpandedSegment[],
  distanceM: number,
): CoursePosition | null {
  if (segments.length === 0) return null;

  const totalM = courseTotalDistanceM(segments);
  const clamped = Math.max(0, Math.min(distanceM, totalM));

  let segmentIndex = 0;
  for (let i = segments.length - 1; i >= 0; i--) {
    if (clamped >= segments[i].startDistanceM) {
      segmentIndex = i;
      break;
    }
  }

  const segment = segments[segmentIndex];
  const distanceIntoSegmentM = Math.min(
    clamped - segment.startDistanceM,
    segment.distanceM,
  );

  let elevationGainM = 0;
  for (let i = 0; i < segmentIndex; i++) {
    if (segments[i].gradePct > 0) elevationGainM += segmentRiseM(segments[i]);
  }
  if (segment.gradePct > 0) {
    elevationGainM += distanceIntoSegmentM * (segment.gradePct / 100);
  }

  const upcoming = segments[segmentIndex + 1];

  return {
    segmentIndex,
    segment,
    gradePct: segment.gradePct,
    distanceIntoSegmentM,
    elevationGainM,
    remainingM: totalM - clamped,
    next: upcoming
      ? { segment: upcoming, distanceToM: upcoming.startDistanceM - clamped }
      : null,
  };
}

/**
 * The next key stretch the rider has not reached, and how far off it is.
 *
 * Strictly ahead, so a rider already on a climb is told what follows it rather
 * than what they are on — the grade readout and the map already say where they
 * are. Null between the last stretch and the finish, and on a course that has
 * none: stretches are sparse, and the screen renders nothing for a null.
 */
export function nextStretch(
  stretches: KeyStretch[],
  distanceM: number,
): { stretch: KeyStretch; distanceToM: number } | null {
  for (const stretch of stretches) {
    if (stretch.startDistanceM > distanceM) {
      return { stretch, distanceToM: stretch.startDistanceM - distanceM };
    }
  }

  return null;
}

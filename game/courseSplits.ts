import type { ExpandedSegment } from "@/courses/types";

/**
 * One traversal of one segment, as ridden.
 *
 * Keyed by instance, not by authored segment: a crit records eight rows for
 * the same `segmentId`, one per lap, so the summary can show lap 1 against
 * lap 8. Folding those down to one record per segment is `courseCommit`'s job,
 * not this module's.
 */
export interface CourseSplit {
  segmentId: string;
  lap: number;
  name: string;
  elapsedSec: number;
  /** Watt-seconds. Divide by elapsedSec for a time-weighted average. */
  wattSum: number;
}

export function initSplits(segments: ExpandedSegment[]): CourseSplit[] {
  return segments.map((segment) => ({
    segmentId: segment.segmentId,
    lap: segment.lap,
    name: segment.name,
    elapsedSec: 0,
    wattSum: 0,
  }));
}

export function creditSplit(
  splits: CourseSplit[],
  index: number,
  watts: number,
  dt: number,
): CourseSplit[] {
  if (index < 0 || index >= splits.length) return splits;

  const next = [...splits];
  const current = next[index];
  next[index] = {
    ...current,
    elapsedSec: current.elapsedSec + dt,
    wattSum: current.wattSum + watts * dt,
  };

  return next;
}

export function splitAvgWatts(split: CourseSplit): number {
  return split.elapsedSec > 0 ? Math.round(split.wattSum / split.elapsedSec) : 0;
}

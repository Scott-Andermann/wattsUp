import type { ExpandedSegment } from "@/courses/types";
import type { CourseSplit } from "@/game/types";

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

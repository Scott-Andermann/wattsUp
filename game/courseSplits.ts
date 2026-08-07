import type { CourseSplit, KeyStretch } from "@/utilities/types";

export function initSplits(stretches: KeyStretch[]): CourseSplit[] {
  return stretches.map((stretch) => ({
    // The field keeps its name while carrying a key-stretch id: everything
    // downstream — the commit, the record map, the summary rows — is keyed on
    // it, and renaming it buys nothing behavioural.
    segmentId: stretch.id,
    lap: stretch.lap,
    name: stretch.name,
    elapsedSec: 0,
    wattSum: 0,
  }));
}

/**
 * Credit one tick to whichever stretch the rider rode it through.
 *
 * Ranged rather than indexed, because key stretches are sparse: a tick on
 * connecting road belongs to nothing, and there is no index to hold between
 * ticks that would say so. Attribution is by the midpoint of the metres
 * covered — at 1 Hz a tick spans roughly ten metres, so the most a boundary
 * can misplace is half a tick at each end of a stretch.
 */
export function creditSplit(
  splits: CourseSplit[],
  stretches: KeyStretch[],
  fromM: number,
  toM: number,
  watts: number,
  dt: number,
): CourseSplit[] {
  const midpointM = (fromM + toM) / 2;

  const index = stretches.findIndex(
    (stretch) =>
      midpointM >= stretch.startDistanceM &&
      midpointM < stretch.startDistanceM + stretch.distanceM,
  );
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

import { MAX_IMPORTED_GRADE_PCT } from "@/courses/catalog";
import { cumulativeDistanceM, type TrackPoint } from "@/courses/gpx/geo";

/**
 * The resolution at which grade is measured. Not the resolution at which the
 * course is stored — `merge.ts` collapses these into rideable segments.
 */
export const SAMPLE_LENGTH_M = 100;

/** A shorter leftover than this is absorbed rather than left as a stub. */
export const MIN_TRAILING_SAMPLE_M = 50;

export interface GradeSample {
  distanceM: number;
  gradePct: number;
  /** The grade before clamping. Equal to `gradePct` when nothing was clamped. */
  rawPct: number;
  /** True when the raw grade was steeper than the cap and had to be pulled in. */
  clamped: boolean;
}

/**
 * Resample a track onto a fixed 100 m grid.
 *
 * Clamping happens here, per sample, rather than after the merge: one noisy
 * trackpoint spiking to 30% should not drag the average of a whole merged
 * segment steep.
 */
export function sampleGrades(points: TrackPoint[]): GradeSample[] {
  const cumulative = cumulativeDistanceM(points);
  const totalM = cumulative[cumulative.length - 1];

  const boundaries: number[] = [];
  for (let d = 0; d < totalM; d += SAMPLE_LENGTH_M) boundaries.push(d);
  boundaries.push(totalM);

  if (boundaries.length >= 3) {
    const remainderM = totalM - boundaries[boundaries.length - 2];
    if (remainderM < MIN_TRAILING_SAMPLE_M) {
      boundaries.splice(boundaries.length - 2, 1);
    }
  }

  // The cursor only ever moves forward, because boundaries only ever increase.
  let cursor = 0;
  const elevationAt = (distanceM: number): number => {
    while (cursor < points.length - 2 && cumulative[cursor + 1] < distanceM) {
      cursor++;
    }

    const spanM = cumulative[cursor + 1] - cumulative[cursor];
    if (spanM <= 0) return points[cursor].eleM;

    const fraction = (distanceM - cumulative[cursor]) / spanM;
    return (
      points[cursor].eleM +
      fraction * (points[cursor + 1].eleM - points[cursor].eleM)
    );
  };

  const samples: GradeSample[] = [];
  let startEleM = elevationAt(boundaries[0]);

  for (let i = 1; i < boundaries.length; i++) {
    const distanceM = boundaries[i] - boundaries[i - 1];
    const endEleM = elevationAt(boundaries[i]);
    const rawPct = ((endEleM - startEleM) / distanceM) * 100;
    const clamped = Math.abs(rawPct) > MAX_IMPORTED_GRADE_PCT;

    samples.push({
      distanceM,
      rawPct,
      gradePct: clamped
        ? Math.sign(rawPct) * MAX_IMPORTED_GRADE_PCT
        : rawPct,
      clamped,
    });

    startEleM = endEleM;
  }

  return samples;
}

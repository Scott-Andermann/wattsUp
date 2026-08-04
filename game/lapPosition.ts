import type { Track, TrackCorner } from "@/utilities/types";

export interface LapPosition {
  /** 0-based: the first lap is lap 0. */
  lap: number;
  lapLocalM: number;
  gradePct: number;
}

/**
 * Where a rider is, from a distance that keeps counting up across laps.
 * Laps wrap rather than expand: one lap of geometry, `distance mod lapDistance`
 * for position, `floor` for the lap number. Bots on different laps therefore
 * share one corner table and one polyline.
 */
export function lapPosition(track: Track, distanceM: number): LapPosition {
  const lap = Math.floor(distanceM / track.lapDistanceM);
  const lapLocalM = distanceM - lap * track.lapDistanceM;

  let gradePct = 0;
  for (const segment of track.segments) {
    if (lapLocalM >= segment.startM) gradePct = segment.gradePct;
    else break;
  }

  return { lap, lapLocalM, gradePct };
}

/**
 * The corner a rider is approaching, and how far to its entry. Inside a corner
 * the distance is zero and the corner is the one being ridden — braking for it
 * is already over.
 */
export function nextCorner(
  track: Track,
  distanceM: number
): { corner: TrackCorner; distanceToEntryM: number } {
  const { lapLocalM } = lapPosition(track, distanceM);

  for (const corner of track.corners) {
    if (lapLocalM < corner.entryDistanceM) {
      return { corner, distanceToEntryM: corner.entryDistanceM - lapLocalM };
    }
    if (lapLocalM < corner.exitDistanceM) {
      return { corner, distanceToEntryM: 0 };
    }
  }

  const first = track.corners[0];
  return {
    corner: first,
    distanceToEntryM: track.lapDistanceM - lapLocalM + first.entryDistanceM,
  };
}

/**
 * Gap along the road between a rider ahead and one behind, in metres. Clamped
 * at zero: there is no lateral dimension, so riders may cross and an overlap is
 * simply a zero gap.
 */
export function gapBetween(aheadM: number, behindM: number): number {
  return Math.max(0, aheadM - behindM);
}

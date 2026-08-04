import { draftCaptureFraction } from "@/game/racingSkills";
import { SIM_CW_KG_PER_M } from "@/game/coursePhysics";

export const MAX_SHELTER = 0.4;
export const DRAFT_FULL_M = 1;
export const DRAFT_ZERO_M = 10;

/**
 * Gross shelter fraction from the gap alone. Linear between 1 m (full
 * shelter) and 10 m (zero shelter). Overlap (gap ≤ 0) gets full shelter.
 */
function grossShelter(gapM: number): number {
  if (gapM <= DRAFT_FULL_M) return 1;
  if (gapM >= DRAFT_ZERO_M) return 0;
  return (DRAFT_ZERO_M - gapM) / (DRAFT_ZERO_M - DRAFT_FULL_M);
}

/**
 * Net shelter — the fraction of MAX_SHELTER actually captured, from gap
 * and the rider's drafting skill.
 */
export function draftShelter(gapM: number, drafting: number): number {
  const gross = grossShelter(gapM);
  const capture = draftCaptureFraction(drafting);
  return gross * capture * MAX_SHELTER;
}

/**
 * Effective wind resistance coefficient with drafting shelter applied.
 */
export function effectiveCw(drafting: number, shelter: number): number {
  return SIM_CW_KG_PER_M * (1 - shelter);
}

/**
 * Speed-scaled grade offset that approximates the drag reduction from
 * drafting. The offset is negative (a relief). Proportional to v².
 */
export function draftGradeOffsetMps(
  speedMps: number,
  shelter: number,
): number {
  if (shelter <= 0 || speedMps <= 0) return 0;

  // Shelter × MAX_SHELTER × (v² / g) gives a grade-equivalent offset.
  const GRAVITY = 9.80665;
  const dragReductionFraction = shelter;
  // A full MAX_SHELTER at 11 m/s (~40 km/h) yields roughly −1.2% grade relief.
  const speedFactor = (speedMps * speedMps) / (11 * 11);
  return -(dragReductionFraction * 1.2 * speedFactor);
}

/**
 * Metres of daylight between the player and the nearest rider ahead — a rider
 * whose cumulative position (laps × lap + lap position) is greater. Returns
 * Infinity when nobody is ahead, which yields zero shelter downstream. A rider
 * exactly level (gap 0) counts as ahead and gives full shelter, matching the
 * overlap rule in `draftShelter`.
 */
export function gapToRiderAheadM(
  distancesM: number[],
  laps: number[],
  playerIndex: number,
  lapDistanceM: number,
): number {
  const playerPos = laps[playerIndex] * lapDistanceM + distancesM[playerIndex];
  let gap: number | null = null;
  for (let i = 0; i < distancesM.length; i++) {
    if (i === playerIndex) continue;
    const pos = laps[i] * lapDistanceM + distancesM[i];
    const d = pos - playerPos;
    if (d < 0) continue;
    if (gap === null || d < gap) gap = d;
  }
  return gap ?? Number.POSITIVE_INFINITY;
}

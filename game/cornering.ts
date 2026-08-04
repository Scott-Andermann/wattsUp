import { brakingZoneLengthM, cornerSpeedCeilingMps } from "@/game/racingSkills";
import { wrapDistanceM } from "@/tracks/geometry";
import type { TrackGeometry, TrackRun } from "@/tracks/geometry";

export const RACE_BRAKE_DECEL_MPS2 = 0.9;
export const RACE_GRADE_SPIKE_MAX_PCT = 8;

/**
 * The next corner the rider will reach. Laps wrap, so on a cornered track
 * there is always a next corner — the search falls through to the first
 * corner of the following lap when none remain on this one. Null only on a
 * track with no corners at all.
 */
export interface CornerEntry {
  kind: "corner";
  r: number;
  turnDeg: number;
  distanceM: number;
  lengthM: number;
}

/** Corner runs are flattened by `trackPolyline`, which drops the authored
 *  radius and angle. Read them when present; default to zero otherwise. */
type CornerRunFields = { r?: number; turnDeg?: number };

export function nextCornerEntry(
  geometry: TrackGeometry,
  distanceM: number,
): CornerEntry | null {
  const wrapped = wrapDistanceM(distanceM, geometry.lapDistanceM);
  let candidate: CornerEntry | null = null;
  let firstCorner: CornerEntry | null = null;

  for (const run of geometry.runs) {
    if (run.kind !== "corner") continue;
    const corner = run as TrackRun & CornerRunFields;
    const entry: CornerEntry = {
      kind: "corner",
      r: corner.r ?? 0,
      turnDeg: corner.turnDeg ?? 0,
      distanceM: run.startDistanceM,
      lengthM: run.lengthM,
    };

    if (!firstCorner || entry.distanceM < firstCorner.distanceM) {
      firstCorner = entry;
    }
    if (entry.distanceM > wrapped) {
      if (!candidate || entry.distanceM < candidate.distanceM) {
        candidate = entry;
      }
    }
  }

  return candidate ?? firstCorner;
}

export function speedCeilingForCorner(
  corner: CornerEntry,
  cornering: number,
): number {
  return cornerSpeedCeilingMps(corner.r, cornering);
}

/**
 * The grade spike for the braking zone approaching `entry`.
 *
 * Fires roughly 1.7 s ahead of the corner. The spike starts at the braking
 * zone's leading edge and ramps linearly to RACE_GRADE_SPIKE_MAX_PCT at the
 * corner, then releases linearly after the corner.
 */
export function gradeSpikePct(
  distanceM: number,
  entry: CornerEntry,
  braking: number,
): number {
  const zoneLength = brakingZoneLengthM(10, braking); // nominal speed for zone sizing
  const aheadM = entry.distanceM - distanceM;

  if (aheadM < 0) {
    // Past the corner — release.
    const pastM = -aheadM;
    const releaseLength = zoneLength; // same length as onset
    if (pastM >= releaseLength) return 0;
    return RACE_GRADE_SPIKE_MAX_PCT * (1 - pastM / releaseLength);
  }

  if (aheadM > zoneLength) return 0;

  return RACE_GRADE_SPIKE_MAX_PCT * (1 - aheadM / zoneLength);
}

/**
 * Reduce speed toward the ceiling over dt seconds. The ceiling is enforced
 * — the rider cannot exceed it inside the braking zone.
 */
export function applyBraking(
  speedMps: number,
  ceilingMps: number,
  dt: number,
): number {
  if (speedMps <= ceilingMps) return speedMps;
  return Math.max(ceilingMps, speedMps - RACE_BRAKE_DECEL_MPS2 * dt);
}

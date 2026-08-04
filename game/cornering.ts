import { lapPosition, nextCorner } from "@/game/lapPosition";
import { lateralGrip, maxDecel } from "@/game/racingSkills";
import type { RacingSkills, Track } from "@/utilities/types";

/**
 * Floor on how long a braking zone lasts, in seconds of travel.
 *
 * A baseline braking zone from 45 km/h is genuinely only ~1.25 s, and real crit
 * braking zones are that short — so the model is right and the actuator is the
 * constraint. This inflates the *model ceiling* so there is a window worth
 * writing into. It does not inflate the deceleration, which would be bending
 * the physics to suit the hardware.
 */
export const MIN_BRAKE_ZONE_SEC = 3.0;

/**
 * Additive on the authored grade — the hill and the brake sum. 8–10% keeps the
 * write inside the linear region; hardware maxima cluster at 16–25% and
 * clamping is silent and unreportable.
 */
export const BRAKE_GRADE_OFFSET_PCT = 9;

/**
 * Measured on a KICKR CORE: grade onset is 1.66 s to watts and 2.25 s to the
 * legs, and at 40 km/h an 8 m corner is over in ~1.1 s. The spike can only ever
 * be a braking-zone cue, fired against the upcoming corner.
 */
export const BRAKE_WRITE_LEAD_SEC = 1.7;

/**
 * More aggressive than the onset lead, deliberately. Release spread measured
 * 2.9 s, and a late release leaves the wall standing into the exit sprint —
 * punishing exactly the line this design rewards. Under-feel at the end beats a
 * stuck wall.
 */
export const BRAKE_RELEASE_LEAD_SEC = 2.5;

/** `v = sqrt(a_lat · r)`. Radius is the physical primitive. `cornering` only. */
export function cornerTargetSpeedMps(
  skills: RacingSkills,
  radiusM: number
): number {
  return Math.sqrt(lateralGrip(skills) * radiusM);
}

/**
 * How much road the ceiling occupies before the corner entry. Zero for a free
 * corner — free is emergent (`v_target >= v_approach`), never a radius
 * threshold.
 */
export function brakingZoneM(
  approachSpeedMps: number,
  targetSpeedMps: number,
  skills: RacingSkills
): number {
  if (targetSpeedMps >= approachSpeedMps) return 0;
  const physicalM =
    (approachSpeedMps * approachSpeedMps - targetSpeedMps * targetSpeedMps) /
    (2 * maxDecel(skills));
  return Math.max(physicalM, approachSpeedMps * MIN_BRAKE_ZONE_SEC);
}

/**
 * The ceiling watts cannot buy through. Scrub at full `maxDecel`, reach the
 * target early if the time floor stretched the zone, hold it through the
 * leftover approach and the full arc, then drop sharply at the exit.
 *
 * `Infinity` means the rider is not in a braking zone.
 */
export function speedCeilingMps(
  track: Track,
  skills: RacingSkills,
  distanceM: number,
  approachSpeedMps: number
): number {
  const { corner, distanceToEntryM } = nextCorner(track, distanceM);
  const target = cornerTargetSpeedMps(skills, corner.radiusM);
  const { lapLocalM } = lapPosition(track, distanceM);

  const insideArc =
    lapLocalM >= corner.entryDistanceM && lapLocalM <= corner.exitDistanceM;
  if (insideArc) return target >= approachSpeedMps ? Infinity : target;

  const zoneM = brakingZoneM(approachSpeedMps, target, skills);
  if (zoneM === 0 || distanceToEntryM > zoneM) return Infinity;

  // Scrub at full decel from wherever the zone opened; clamp at the target so
  // the leftover approach holds rather than continuing to slow.
  const scrubbed = Math.sqrt(
    Math.max(
      target * target,
      target * target + 2 * maxDecel(skills) * distanceToEntryM
    )
  );
  return Math.max(target, Math.min(approachSpeedMps, scrubbed));
}

/**
 * Is the *write* window open — a separate question from whether the model is
 * braking. The spike is scheduled a lead ahead of the zone and released a
 * larger lead ahead of the exit, so the model may still be holding the ceiling
 * while the resistance is already down. That asymmetry is the whole point.
 */
export function brakeArmed(
  track: Track,
  skills: RacingSkills,
  distanceM: number,
  speedMps: number
): boolean {
  const { corner, distanceToEntryM } = nextCorner(track, distanceM);
  const target = cornerTargetSpeedMps(skills, corner.radiusM);
  // Strict: at the ceiling a rider is being *held*, not free — the write stays
  // armed through the scrub. Only strictly-under-target is genuinely free.
  if (target > speedMps) return false;

  const { lapLocalM } = lapPosition(track, distanceM);
  const zoneM = brakingZoneM(speedMps, target, skills);

  const armFromM = zoneM + speedMps * BRAKE_WRITE_LEAD_SEC;
  const releaseBeforeExitM = speedMps * BRAKE_RELEASE_LEAD_SEC;

  // Released a lead ahead of the exit, at current speed — the wall comes down
  // while the model is still holding the ceiling, in the approach or the arc.
  if (corner.exitDistanceM - lapLocalM <= releaseBeforeExitM) return false;

  const insideArc =
    lapLocalM >= corner.entryDistanceM && lapLocalM <= corner.exitDistanceM;
  if (insideArc) return true;

  return distanceToEntryM <= armFromM;
}

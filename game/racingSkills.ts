import type { RacingSkills } from "@/game/types";

/**
 * Skills the player earns over time; the baseline a green racer starts with.
 * All four at 30, leaving 70 levels of runway in each trait.
 */
export const BASELINE_SKILLS: RacingSkills = {
  braking: 30,
  cornering: 30,
  drafting: 30,
  attacking: 30,
};

function clampSkill(skill: number): number {
  return Math.max(0, Math.min(100, skill));
}

/* ── Braking ───────────────────────────────────────────────────────────── */

const BRAKE_DECEL_MPS2 = 0.9; // m/s² — anchored to a real rider braking from
                              // 40 km/h on flat asphalt, roughly 19 m to
                              // shed 10 km/h.

/**
 * How far from the corner the rider starts braking. Proportional to v² so a
 * faster rider brakes sooner; inversely proportional to skill so level 100
 * brakes up to 40% later than level 0.
 */
export function brakingZoneLengthM(
  speedMps: number,
  braking: number,
): number {
  if (speedMps <= 0) return 0;
  const s = clampSkill(braking);
  const decel = BRAKE_DECEL_MPS2 * (0.6 + 0.004 * s); // 0.6 at lvl 0, 1.0 at lvl 100
  return (speedMps * speedMps) / (2 * decel);
}

/* ── Cornering ─────────────────────────────────────────────────────────── */

/**
 * The fastest a rider can enter this corner. Anchored to real riders: a
 * level-0 rider freewheels into every corner at ~15 km/h through the tightest
 * (r=8m); a level-100 rider carries maximum speed.
 */
export function cornerSpeedCeilingMps(
  cornerRadiusM: number,
  cornering: number,
): number {
  const s = clampSkill(cornering);
  const baseLatG = 0.3; // lateral g at skill 0
  const maxLatG = 0.8;  // lateral g at skill 100
  const latG = baseLatG + (maxLatG - baseLatG) * (s / 100);
  return Math.sqrt(latG * 9.80665 * cornerRadiusM);
}

/* ── Drafting ──────────────────────────────────────────────────────────── */

/**
 * The fraction of available shelter the rider actually captures. At level 0
 * the rider captures half the shelter that exists; at level 100 they capture
 * all of it. Linear between.
 */
export function draftCaptureFraction(drafting: number): number {
  const s = clampSkill(drafting);
  return 0.5 + 0.005 * s;
}

/* ── Attacking ─────────────────────────────────────────────────────────── */

const ATTACK_MAX_DELAY_SEC = 5;

/**
 * How long the pack waits before chasing. At level 0 there is no delay (bots
 * respond instantly); at level 100 the pack waits roughly 5 s, buying ~8.3 m
 * at crit speed — just past the 10 m draft boundary.
 */
export function attackReactionDelaySec(attacking: number): number {
  return (clampSkill(attacking) / 100) * ATTACK_MAX_DELAY_SEC;
}

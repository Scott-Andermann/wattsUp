import type { RacingSkills } from "@/utilities/types";

export const SKILL_LEVEL_MIN = 0;
export const SKILL_LEVEL_MAX = 100;

/** A green club racer. The whole slice is calibrated here. */
export const BASELINE_SKILLS: RacingSkills = {
  braking: 30,
  cornering: 30,
  drafting: 30,
  attacking: 30,
};

// Endpoints are anchored to measured riders, never reverse-engineered from what
// baseline should feel like. If a baseline value comes out wrong, the endpoints
// were wrong — moving them to fix a baseline breaks the whole scale.
//
// `braking` and `cornering` have no endpoints any more: speed gates are
// authored per corner and the wall is the only brake, so nothing reads them.
// They stay on `RacingSkills` because reverting this prototype should not also
// have to rebuild field generation. If gates stay, either give the two traits a
// role in the gate model or drop them from the type.
export const SHELTER_CAPTURE_AT_ZERO = 0.55;
export const SHELTER_CAPTURE_AT_ONE = 1.0; // all the shelter the gap curve says exists
export const REACTION_LATENCY_AT_ZERO_SEC = 1.0;
export const REACTION_LATENCY_AT_ONE_SEC = 6.0;

const clamp = (v: number, lo: number, hi: number): number =>
  Math.min(hi, Math.max(lo, v));

const lerp = (a: number, b: number, t: number): number => {
  if (t <= 0) return a;
  if (t >= 1) return b;
  return a + (b - a) * t;
};

/** The one place a level becomes a fraction. No call site divides by 100. */
const traitFraction = (level: number): number =>
  clamp(level, SKILL_LEVEL_MIN, SKILL_LEVEL_MAX) /
  (SKILL_LEVEL_MAX - SKILL_LEVEL_MIN);

/** Share of the available shelter the rider captures. `drafting` only. */
export function shelterCapture(skills: RacingSkills): number {
  return lerp(
    SHELTER_CAPTURE_AT_ZERO,
    SHELTER_CAPTURE_AT_ONE,
    traitFraction(skills.drafting)
  );
}

/**
 * Seconds the pack takes to respond to this rider's attack. A property of the
 * attacker applied to the responders, which is what makes attacks symmetric
 * without a second constant. `attacking` only.
 */
export function reactionLatency(skills: RacingSkills): number {
  return lerp(
    REACTION_LATENCY_AT_ZERO_SEC,
    REACTION_LATENCY_AT_ONE_SEC,
    traitFraction(skills.attacking)
  );
}

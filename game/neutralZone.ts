import { ROLLING_START_SPEED_MPS } from "@/game/raceFormat";

/**
 * The neutral zone: an optional flat warm-up, then a fixed rolling approach to
 * the line. Neither costs the rider anything — the warm-up is never recorded
 * and the rollout is ridden at a pinned speed — so the rules here are only
 * about how long each lasts and when the rider is told to get ready.
 */

/** None, or a short, a standard and a full pre-race warm-up. */
export const WARMUP_OPTIONS_MIN = [0, 3, 5, 10] as const;

/** How long "Get Ready to Race" sits on screen before the warm-up ends. */
export const GET_READY_SEC = 5;

/** Long enough to spin the legs up from a standstill, short enough not to bore. */
export const NEUTRAL_ROLLOUT_SEC = 30;

/**
 * Derived, never restated: the field rolls this far because it rolls for
 * `NEUTRAL_ROLLOUT_SEC` at `ROLLING_START_SPEED_MPS`. 250 m today.
 */
export const NEUTRAL_ROLLOUT_M = ROLLING_START_SPEED_MPS * NEUTRAL_ROLLOUT_SEC;

/** One tick of the warm-up clock. Floors at zero; the caller ends the phase. */
export function tickWarmup(remainingSec: number, dtSec: number): number {
  return Math.max(0, remainingSec - dtSec);
}

export function showGetReady(remainingSec: number): boolean {
  return remainingSec > 0 && remainingSec <= GET_READY_SEC;
}

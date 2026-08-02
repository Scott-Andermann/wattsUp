/**
 * How a dot moves between two 1 Hz race ticks.
 *
 * PROTOTYPE — throwaway, but pure and tested, because the arithmetic is the
 * whole answer to issue #15's interpolation question and it cannot be judged
 * from a screenshot.
 *
 * The dot **chases** rather than catches. Gliding to the position a tick
 * reported means arriving where the rider already was, then sitting still
 * until the next tick — and since a JS timer never lands at exactly 1000 ms,
 * that stall is visible as a hitch at the seam of every animation. Aiming a
 * tick of travel ahead and running the glide past the tick that will replace
 * it means the dot is always mid-flight, so there is no seam to see.
 *
 * The cost is a constant lag of about a fifth of a second — roughly 2 m at
 * crit speed, well under a dot at whole-lap scale.
 */

export const NOMINAL_TICK_MS = 1000;
/** The floor on a catch-up glide. Below this a late tick reads as a jump. */
export const MIN_GLIDE_MS = 250;
/** Slack past the next tick's arrival, absorbing timer jitter. */
export const GLIDE_OVERSHOOT_MS = 200;

export interface Glide {
  /** Cumulative metres to animate toward. */
  targetM: number;
  durationMs: number;
}

/**
 * @param distanceM cumulative distance this tick reported
 * @param speedMps the rider's speed at that tick
 * @param lagMs how late the tick was, beyond the nominal interval
 */
export function glide(
  distanceM: number,
  speedMps: number,
  lagMs: number,
): Glide {
  return {
    targetM: distanceM + speedMps * (NOMINAL_TICK_MS / 1000),
    durationMs: Math.max(
      MIN_GLIDE_MS,
      NOMINAL_TICK_MS + GLIDE_OVERSHOOT_MS - Math.max(lagMs, 0),
    ),
  };
}

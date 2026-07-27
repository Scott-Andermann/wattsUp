/**
 * Turning an irregular BLE sample stream into an even ride clock.
 *
 * FTMS notifications arrive when the trainer feels like it — 1-4Hz while the
 * rider pedals, and nothing at all once they stop or the link drops. The
 * reducer needs a steady tick regardless, so the ride screen samples-and-holds
 * the last reading on a wall-clock interval and uses these two rules to decide
 * what that tick carries.
 */

/** A sample older than this reads as "not pedalling", not as "still at 240W". */
export const SAMPLE_STALE_MS = 4000;

/** Longest ride time one tick may advance, so a backgrounded app cannot skip intervals. */
export const MAX_TICK_DT_SEC = 5;

export interface TimestampedSample {
  watts: number;
  atMs: number;
}

/**
 * Watts to credit for a tick. A silent trainer means zero power, not the last
 * number it happened to send: holding a stale value would keep the effort
 * budget burning and hide a shortfall from the crack detector.
 */
export function resolveTickWatts(
  sample: TimestampedSample | null,
  nowMs: number,
  staleMs: number = SAMPLE_STALE_MS,
): number {
  if (!sample) return 0;
  if (nowMs - sample.atMs > staleMs) return 0;
  return Math.max(0, sample.watts);
}

/**
 * Seconds of ride time one tick advances. Measured from the wall clock so
 * timer drift does not accumulate, and clamped so a long suspension (the app
 * backgrounded, the phone asleep) resumes rather than fast-forwards.
 */
export function resolveTickDt(
  lastTickMs: number,
  nowMs: number,
  maxDtSec: number = MAX_TICK_DT_SEC,
): number {
  const dt = (nowMs - lastTickMs) / 1000;
  if (!Number.isFinite(dt) || dt <= 0) return 0;
  return Math.min(dt, maxDtSec);
}

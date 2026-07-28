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

/**
 * The last reading a trainer sent, stamped with when it arrived.
 *
 * Structurally compatible with `SensorTick` plus `atMs`, but declared here
 * rather than imported: `game/` is the pure model layer and must not depend on
 * `services/`.
 */
export interface TimestampedSample {
  watts: number;
  cadence?: number;
  speedKph?: number;
  hr?: number;
  atMs: number;
}

/** A reading after the staleness rule has been applied to it. */
export interface ResolvedTick {
  watts: number;
  cadence: number | null;
  speedKph: number | null;
  hr: number | null;
  /** False once the last sample aged out — the rider stopped or the link dropped. */
  fresh: boolean;
}

const STALE: ResolvedTick = {
  watts: 0,
  cadence: null,
  speedKph: null,
  hr: null,
  fresh: false,
};

/**
 * What a tick carries. A silent trainer means zero power and no cadence, not
 * the last numbers it happened to send: holding stale values would keep the
 * effort budget burning, hide a shortfall from the crack detector, and write a
 * recording that claims the rider never stopped.
 */
export function resolveTickSample(
  sample: TimestampedSample | null,
  nowMs: number,
  staleMs: number = SAMPLE_STALE_MS,
): ResolvedTick {
  if (!sample) return { ...STALE };
  if (nowMs - sample.atMs > staleMs) return { ...STALE };

  return {
    watts: Math.max(0, sample.watts),
    cadence: sample.cadence ?? null,
    speedKph: sample.speedKph ?? null,
    hr: sample.hr ?? null,
    fresh: true,
  };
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

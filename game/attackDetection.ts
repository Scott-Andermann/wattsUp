import {
  BOT_MATCH_CEILING,
  type BotState,
  type RiderSnapshot,
} from "@/game/botTactics";

/* ── Attack latch / release ────────────────────────────────────────────── */

/** The effort that counts as an attack: ≥140% FTP. */
export const ATTACK_WATTS_PCT = 1.4;
/** How long that effort must hold before the attack latches. */
export const ATTACK_HOLD_SEC = 3;
/** The attack must start within 10 m of another rider. */
export const ATTACK_NEAR_M = 10;
/** The attack ends once effort drops below 120% FTP… */
export const END_ATTACK_WATTS_PCT = 1.2;
/** …and stays there for 2 s. */
export const END_ATTACK_HOLD_SEC = 2;
/** …or a rider gets within 3 m from behind. */
export const CAUGHT_M = 3;

/** Seeded xorshift32 — identical to the race reducer's PRNG stream. */
export function nextRand(state: number): [number, number] {
  let x = state | 0;
  x ^= x << 13;
  x ^= x >> 17;
  x ^= x << 5;
  return [x >>> 0, (x >>> 0) / 4294967296];
}

/** True when `other` is behind `rider` in race order (lap, then distance). */
function isBehind(rider: RiderSnapshot, other: RiderSnapshot): boolean {
  return (
    other.lap < rider.lap ||
    (other.lap === rider.lap && other.distanceM < rider.distanceM)
  );
}

/** The gap between two riders; riders a lap apart are treated as far apart. */
function gapTo(rider: RiderSnapshot, other: RiderSnapshot): number {
  return rider.lap === other.lap
    ? Math.abs(rider.distanceM - other.distanceM)
    : Infinity;
}

function otherRiders(
  rider: RiderSnapshot,
  field: RiderSnapshot[],
): RiderSnapshot[] {
  return field.filter((r) => r.index !== rider.index);
}

/** The closest other rider in any direction; Infinity when alone. */
function nearestGap(rider: RiderSnapshot, field: RiderSnapshot[]): number {
  let best = Infinity;
  for (const other of otherRiders(rider, field)) {
    const gap = gapTo(rider, other);
    if (gap < best) best = gap;
  }
  return best;
}

/** The rider closest behind `rider` — the pack the attack has to drop. */
function nearestBehind(
  rider: RiderSnapshot,
  field: RiderSnapshot[],
): RiderSnapshot | null {
  let best: RiderSnapshot | null = null;
  for (const other of otherRiders(rider, field)) {
    if (!isBehind(rider, other)) continue;
    if (best === null || !isBehind(best, other)) best = other;
  }
  return best;
}

/**
 * The attack latch. True when the rider has held ≥140% FTP for the full
 * `ATTACK_HOLD_SEC`, is within `ATTACK_NEAR_M` of another rider, and is
 * faster than the rider directly behind — the gap is opening. The reducer
 * feeds `overThresholdSec`, its count of consecutive over-threshold ticks.
 */
export function detectAttack(
  rider: RiderSnapshot,
  field: RiderSnapshot[],
  overThresholdSec: number,
): boolean {
  if (rider.attacking) return false;
  if (rider.cracked) return false;
  if (overThresholdSec < ATTACK_HOLD_SEC) return false;
  if (nearestGap(rider, field) > ATTACK_NEAR_M) return false;

  const behind = nearestBehind(rider, field);
  if (behind === null) return false;
  return rider.speedMps > behind.speedMps;
}

/**
 * The attack release. True when the rider cracks, holds under 120% FTP for
 * `END_ATTACK_HOLD_SEC`, or is caught — the rider behind closes within
 * `CAUGHT_M`. `underThresholdSec` is the reducer's count of consecutive
 * under-threshold ticks. There is no timeout: an attack ends only this way.
 */
export function endAttack(
  rider: RiderSnapshot,
  field: RiderSnapshot[],
  underThresholdSec: number,
): boolean {
  if (!rider.attacking) return false;
  if (rider.cracked) return true;
  if (underThresholdSec >= END_ATTACK_HOLD_SEC) return true;

  const behind = nearestBehind(rider, field);
  if (behind !== null && gapTo(rider, behind) <= CAUGHT_M) return true;
  return false;
}

/* ── Chase response ────────────────────────────────────────────────────── */

/** The bottom of the chase-roll range: a spent bot at the back. */
export const CHASE_MIN_P = 0.15;
/** The top of the chase-roll range: a fresh bot in the pack. */
export const CHASE_MAX_P = 0.95;
/** The probability pulled toward as the bot reaches the front of the field. */
export const CHASE_FULL_P = 1.0;
/** Finish-gravity shape: each decline makes the next recovery harder to avoid. */
export const DECLINE_RECOVERY_FACTOR = 2;

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** The share of the bot's matches still in hand, 0 (spent) to 1 (fresh). */
function matchFraction(bot: BotState): number {
  const burned = bot.effort.burnedJ / bot.config.joulesPerMatch;
  const remaining = BOT_MATCH_CEILING - burned;
  return clamp01(remaining / BOT_MATCH_CEILING);
}

/**
 * The share of the field the bot is ahead of: 1 at the front, 0 at the back.
 * `attackPosition` is the bot's 1-indexed position in the field.
 */
function positionFraction(fieldSize: number, attackPosition: number): number {
  return clamp01((fieldSize - attackPosition) / fieldSize);
}

/**
 * How likely a decline is to be walked back on a later attack. Finish
 * gravity: the more attacks a bot has already declined, the harder it is for
 * the next decline to stick.
 */
export function declineRecoveryProbability(priorDeclines: number): number {
  if (priorDeclines <= 0) return 0;
  return priorDeclines / (priorDeclines + DECLINE_RECOVERY_FACTOR);
}

/**
 * The theoretical chase probability: roll 1 (`P = lerp(lerp(0.15, 0.95,
 * matchFraction), 1, positionFraction²)` from the design), plus roll 2 when
 * the bot has declined before — the decline-recovery re-roll.
 */
export function chaseProbability(
  bot: BotState,
  field: RiderSnapshot[],
  attackPosition: number,
  priorDeclines = 0,
): number {
  const p1 = lerp(
    lerp(CHASE_MIN_P, CHASE_MAX_P, matchFraction(bot)),
    CHASE_FULL_P,
    positionFraction(field.length, attackPosition) ** 2,
  );
  const recovery = declineRecoveryProbability(priorDeclines);
  return p1 + (1 - p1) * recovery;
}

/**
 * The sticky per-attack roll, resolved once at latency elapse. Seeded and
 * threaded through `prngState`, so the same state and inputs give the same
 * commitment — a given bot-on-bot pair either commits or doesn't, every
 * time. A bot with a decline history gets the recovery re-roll.
 */
export function chaseRoll(
  bot: BotState,
  field: RiderSnapshot[],
  attackPosition: number,
  prngState: number,
  priorDeclines = 0,
): { chase: boolean; prngState: number } {
  const [s1, u1] = nextRand(prngState);

  const p1 = lerp(
    lerp(CHASE_MIN_P, CHASE_MAX_P, matchFraction(bot)),
    CHASE_FULL_P,
    positionFraction(field.length, attackPosition) ** 2,
  );
  if (u1 < p1) return { chase: true, prngState: s1 };

  const recovery = declineRecoveryProbability(priorDeclines);
  if (recovery <= 0) return { chase: false, prngState: s1 };

  const [s2, u2] = nextRand(s1);
  return { chase: u2 < recovery, prngState: s2 };
}

import { SIM_CW_KG_PER_M } from "@/game/coursePhysics";
import { shelterCapture } from "@/game/racingSkills";
import type { RacingSkills } from "@/utilities/types";

const GRAVITY_MPS2 = 9.80665;

/** Top of the real-world single-wheel band. Tunable, but never raised to buy feel. */
export const MAX_SHELTER = 0.4;

/** Plateau at or below this gap — includes overlap, which clamps to zero. */
export const DRAFT_FULL_GAP_M = 1;

/**
 * Zero at or beyond. Load-bearing: a level-100 attacker buys ~8.3 m of road on
 * reaction latency alone and a baseline one ~3.5 m, so this boundary is what
 * decides that skill alone just escapes and baseline does not. Moving it moves
 * attacking.
 */
export const DRAFT_ZERO_GAP_M = 10;

/**
 * Measured on a KICKR CORE: 0.75% grade steps are clearly felt, 0.5% is at
 * threshold, and nothing below resolves. Writing smaller changes spends write
 * budget on something the rider provably cannot perceive.
 */
export const DRAFT_DEAD_BAND_PCT = 0.5;
export const DRAFT_QUANTUM_PCT = 0.25;

/**
 * At the default gain and full shelter the raw term reaches 2.74% by 45 km/h.
 * Clamping here keeps the draft at a quarter of the 9% corner spike, so
 * additive composition on the one grade field stays spike-dominated.
 */
export const DRAFT_MAX_OFFSET_PCT = 2.0;

/**
 * Wire-only gain. Physics-faithful draft has almost no dynamic range: even at
 * maximum shelter the term clears the perceptible 0.75% only above ~33 km/h,
 * and at crit speed the whole shelter range is about one perceptible step wide.
 *
 * The trade, deliberately: at kappa > 1 the legs feel more relief than the
 * model grants in speed. The rider gets the race outcome physics says they get,
 * with the sensation of a stronger tow. Safe because this number never reaches
 * `advanceVirtualSpeed` — it touches the resistance write and nothing else.
 */
export const DEFAULT_DRAFT_GAIN_KAPPA = 1.5;

/** Shelter available at a gap, before the rider's ability to capture it. */
export function shelterAtGap(gapM: number): number {
  if (gapM <= DRAFT_FULL_GAP_M) return MAX_SHELTER;
  if (gapM >= DRAFT_ZERO_GAP_M) return 0;
  const t = (gapM - DRAFT_FULL_GAP_M) / (DRAFT_ZERO_GAP_M - DRAFT_FULL_GAP_M);
  return MAX_SHELTER * (1 - t);
}

/**
 * How much shelter this rider actually gets. The gap curve owns how much exists;
 * `shelterCapture` owns what share of it is captured. Nearest rider ahead only —
 * no pack accumulation.
 */
export function effectiveShelter(gapM: number, skills: RacingSkills): number {
  return shelterAtGap(gapM) * shelterCapture(skills);
}

/** The model half: reduced drag into `advanceVirtualSpeed`. Always at kappa = 1. */
export function draftedCwKgPerM(gapM: number, skills: RacingSkills): number {
  return SIM_CW_KG_PER_M * (1 - effectiveShelter(gapM, skills));
}

/** 0..1 for the three-chevron indicator. Shelter without a number. */
export function hudShelter(gapM: number, skills: RacingSkills): number {
  return effectiveShelter(gapM, skills) / MAX_SHELTER;
}

/**
 * The wire half: aero saving re-expressed as a negative grade, because `cw` is
 * not honoured on this hardware.
 *
 * `dg = -shelter * 50 * cw * v^2 / (m * g)` — the 50 is 100 * 0.5, converting a
 * force fraction to a percentage under the `F = 0.5 * cw * v^2` convention.
 *
 * The v^2 shape is what keeps a climb honest: on an 8% wall the draft is a small
 * trim, because real aero saving genuinely vanishes there. A fixed offset would
 * hand the rider free watts uphill.
 */
export function draftGradeOffsetPct(
  shelter: number,
  speedMps: number,
  massKg: number,
  kappa: number
): number {
  if (shelter <= 0 || speedMps <= 0 || massKg <= 0) return 0;
  const raw =
    (50 * SIM_CW_KG_PER_M * speedMps * speedMps * shelter) /
    (massKg * GRAVITY_MPS2);
  return -Math.min(DRAFT_MAX_OFFSET_PCT, kappa * raw);
}

/**
 * What to actually write. Hold the last value inside the dead band, and quantise
 * outside it.
 *
 * Recognition of a sub-percent step is flat at ~3 s regardless of magnitude — it
 * registers as the load having changed, seconds later, never as an event. So the
 * draft offset must be hysteretic and must never try to render a gap event. The
 * lead-term machinery belongs to the corner spike alone.
 */
export function quantiseDraftOffsetPct(
  desiredPct: number,
  lastWrittenPct: number
): number {
  if (desiredPct === 0) return 0;
  if (Math.abs(desiredPct - lastWrittenPct) < DRAFT_DEAD_BAND_PCT) {
    return lastWrittenPct;
  }
  const steps = Math.round(desiredPct / DRAFT_QUANTUM_PCT);
  return steps * DRAFT_QUANTUM_PCT;
}

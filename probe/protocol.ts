/**
 * The scripted ride for the FTMS cw probe (issue #18).
 *
 * Pure: a config in, a time-ordered list of control-point writes out. The
 * session driver walks the list against a monotonic clock; nothing here knows
 * about Bluetooth, React or the current time.
 *
 * Every step carries a payload different from the one before it. That is not
 * cosmetic — clients (and possibly trainers) suppress byte-identical writes,
 * and a suppressed write is indistinguishable from a dropped one in the trace.
 */

import { SIM_CRR, SIM_CW_KG_PER_M } from '@/game/coursePhysics';

import type { CoastCondition, ProbeStep } from './types';

export interface ProbeConfig {
  crr: number;
  /** Open air. Our `SIM_CW_KG_PER_M`, and what the racing design writes unsheltered. */
  openCw: number;
  /** Sheltered. What the racing design would write in a draft. */
  draftCw: number;
  /**
   * In force through every spin-up. Distinct from all three conditions so no
   * two consecutive writes carry the same payload even when a condition runs
   * twice in a row, and identical across legs so every coast is entered from
   * the same resistance.
   */
  spinUpCw: number;
  flatGradePct: number;
  /**
   * The positive control. At crit speed this is worth hundreds of watts of
   * retarding power — large enough that a live actuator cannot hide behind it.
   */
  controlGradePct: number;
  targetSpeedKph: number;

  warmupMs: number;
  spinUpMs: number;
  /** Between the condition write and the stop cue, so the write has landed. */
  armMs: number;
  coastMs: number;
  /** The control leg decays far faster and needs less room. */
  controlCoastMs: number;
  /**
   * A palindrome. Flywheel and brake temperature rise through the session and
   * the rider tires on the spin-ups; alternating ABABAB would land that entire
   * drift on the open-versus-draft difference, which is the measurement.
   */
  coastOrder: CoastCondition[];

  pedalledLeadInMs: number;
  pedalledHoldMs: number;

  /** Trailing time after the last step, so the release lands before teardown. */
  tailMs: number;
}

export const DEFAULT_PROBE_CONFIG: ProbeConfig = {
  crr: SIM_CRR,
  openCw: SIM_CW_KG_PER_M,
  draftCw: 0.26,
  spinUpCw: 0.33,
  flatGradePct: 0,
  controlGradePct: 6,
  targetSpeedKph: 40,

  warmupMs: 90_000,
  spinUpMs: 22_000,
  armMs: 5_000,
  coastMs: 40_000,
  controlCoastMs: 20_000,
  coastOrder: [
    'openCw',
    'draftCw',
    'gradeControl',
    'gradeControl',
    'draftCw',
    'openCw',
  ],

  pedalledLeadInMs: 20_000,
  pedalledHoldMs: 25_000,

  tailMs: 5_000,
};

/**
 * open, draft, draft, open. The two draft holds carry identical parameters, so
 * they are written once and ridden as a single double-length hold rather than
 * as a repeated payload — which keeps the palindrome without breaking the
 * no-duplicate rule.
 */
const PEDALLED_LEGS: { cw: 'open' | 'draft'; holds: number }[] = [
  { cw: 'open', holds: 1 },
  { cw: 'draft', holds: 2 },
  { cw: 'open', holds: 1 },
];

export function buildProbeProtocol(
  config: ProbeConfig = DEFAULT_PROBE_CONFIG,
): ProbeStep[] {
  const steps: ProbeStep[] = [];
  let t = 0;

  const sim = (gradePct: number, cw: number) => ({
    windSpeedMps: 0,
    gradePct,
    crr: config.crr,
    cw,
  });

  const conditionParams = (condition: CoastCondition) =>
    condition === 'gradeControl'
      ? sim(config.controlGradePct, config.openCw)
      : sim(
          config.flatGradePct,
          condition === 'openCw' ? config.openCw : config.draftCw,
        );

  // 1. Warm up. Nothing is measured; the rider has six hard spin-ups coming.
  steps.push({
    atMs: t,
    phase: 'warmup',
    params: sim(config.flatGradePct, config.openCw),
    cue: 'Warm up. Nothing is measured yet — six hard spin-ups are coming.',
  });
  t += config.warmupMs;

  // 2. The coasts. Each leg: spin up against a fixed resistance, arm the
  //    condition, then stop pedalling and let the flywheel report the answer.
  for (const condition of config.coastOrder) {
    steps.push({
      atMs: t,
      phase: 'coastDown',
      params: sim(config.flatGradePct, config.spinUpCw),
      cue: `Spin up to ${config.targetSpeedKph} km/h.`,
    });
    t += config.spinUpMs;

    steps.push({
      atMs: t,
      phase: 'coastDown',
      params: conditionParams(condition),
      condition,
      cue: `Hold ${config.targetSpeedKph} km/h — stop when told.`,
    });
    t += config.armMs;

    steps.push({
      atMs: t,
      phase: 'coastDown',
      params: null,
      condition,
      cue: 'STOP PEDALLING. Sit still and let it coast.',
    });
    t +=
      condition === 'gradeControl' ? config.controlCoastMs : config.coastMs;
  }

  // 3. The fallback, for a trainer that freewheels resistance-free. Weaker,
  //    because the rider is back in the loop — but it carries the one question
  //    a coast cannot answer, which is whether the step is perceptible.
  steps.push({
    atMs: t,
    phase: 'pedalledCw',
    params: sim(config.flatGradePct, config.spinUpCw),
    cue: `Back up to ${config.targetSpeedKph} km/h and hold it there.`,
  });
  t += config.pedalledLeadInMs;

  for (const leg of PEDALLED_LEGS) {
    const cw = leg.cw === 'open' ? config.openCw : config.draftCw;
    steps.push({
      atMs: t,
      phase: 'pedalledCw',
      params: sim(config.flatGradePct, cw),
      ask: 'felt',
      cue:
        leg.cw === 'open'
          ? `Open air (cw ${cw.toFixed(2)}). Hold ${config.targetSpeedKph} km/h by speed, not cadence.`
          : `Shelter (cw ${cw.toFixed(2)}) — tap FELT IT if anything changes.`,
    });
    t += leg.holds * config.pedalledHoldMs;
  }

  // 4. Cue the spin-down and write nothing. `ProbeSession.finish()` flattens
  //    the trainer and releases control, and it does that on an abort too —
  //    which a scripted release step would not.
  steps.push({
    atMs: t,
    phase: 'release',
    params: null,
    cue: 'Done. Spin down.',
  });

  return steps;
}

export function probeDurationMs(
  config: ProbeConfig = DEFAULT_PROBE_CONFIG,
): number {
  const steps = buildProbeProtocol(config);
  return steps[steps.length - 1]!.atMs + config.tailMs;
}

/**
 * The scripted ride for the draft-grade perceptibility probe (issue #24).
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

import type { ProbeStep } from './types';

export interface ProbeConfig {
  baselineGradePct: number;
  baselineCw: number;
  shamCw: number;
  crr: number;
  deltaPcts: number[];
  pairsPerDirection: number;
  holdMs: number;
  warmupMs: number;
  tailMs: number;
}

export const DEFAULT_PROBE_CONFIG: ProbeConfig = {
  baselineGradePct: 0,
  baselineCw: SIM_CW_KG_PER_M,
  shamCw: 0.26,
  crr: SIM_CRR,
  deltaPcts: [0.5, 0.75, 1.0],
  pairsPerDirection: 2,
  holdMs: 8_000,
  warmupMs: 90_000,
  tailMs: 5_000,
};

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

  steps.push({
    atMs: t,
    phase: 'warmup',
    params: sim(config.baselineGradePct, config.baselineCw),
    cue: 'Spin up to ~40 km/h in a gear you can hold. Nothing measured yet.',
  });
  t += config.warmupMs;

  for (const deltaPct of config.deltaPcts) {
    // pairsPerDirection times: plus on/off, then minus on/off, repeated.
    for (let i = 0; i < config.pairsPerDirection; i++) {
      for (const direction of ['plus', 'minus'] as const) {
        const signed = direction === 'plus' ? deltaPct : -deltaPct;
        steps.push({
          atMs: t,
          phase: 'gradeStep',
          params: sim(signed, config.baselineCw),
          cue: `Grade ${signed > 0 ? '+' : ''}${signed}% — tap FELT IT, then rate.`,
          ask: 'feltAndRate',
          trial: { kind: 'grade', deltaPct, direction, leg: 'on' },
        });
        t += config.holdMs;

        steps.push({
          atMs: t,
          phase: 'gradeStep',
          params: sim(config.baselineGradePct, config.baselineCw),
          cue: `Back to ${config.baselineGradePct}% — tap FELT IT, then rate.`,
          ask: 'feltAndRate',
          trial: { kind: 'grade', deltaPct, direction, leg: 'off' },
        });
        t += config.holdMs;
      }
    }

    const shamCw = config.shamCw;
    // Off-leg always leaves grade 0 + baselineCw, so shamCw always differs.
    steps.push({
      atMs: t,
      phase: 'sham',
      params: sim(0, shamCw),
      cue: 'Hold steady — tap FELT IT if anything changes, then rate.',
      ask: 'feltAndRate',
      trial: { kind: 'sham' },
    });
    t += config.holdMs;
  }

  steps.push({
    atMs: t,
    phase: 'release',
    params: sim(0, config.baselineCw),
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

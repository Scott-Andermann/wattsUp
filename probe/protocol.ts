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

import type { ProbeStep } from './types';

export interface ProbeConfig {
  crr: number;
  openCw: number;
  flatGradePct: number;
  warmupMs: number;
  /** Trailing time after the last write, so it lands before teardown. */
  tailMs: number;
}

export const DEFAULT_PROBE_CONFIG: ProbeConfig = {
  crr: SIM_CRR,
  openCw: SIM_CW_KG_PER_M,
  flatGradePct: 0,
  warmupMs: 90_000,
  tailMs: 5_000,
};

export function buildProbeProtocol(
  config: ProbeConfig = DEFAULT_PROBE_CONFIG,
): ProbeStep[] {
  const sim = (gradePct: number, cw: number) => ({
    windSpeedMps: 0,
    gradePct,
    crr: config.crr,
    cw,
  });

  return [
    {
      atMs: 0,
      phase: 'warmup',
      params: sim(config.flatGradePct, config.openCw),
      cue: 'Warm up. Nothing is measured yet.',
    },
    {
      atMs: config.warmupMs,
      phase: 'release',
      params: sim(config.flatGradePct, config.openCw + 0.01),
      cue: 'Done. Spin down.',
    },
  ];
}

export function probeDurationMs(
  config: ProbeConfig = DEFAULT_PROBE_CONFIG,
): number {
  const steps = buildProbeProtocol(config);
  return steps[steps.length - 1]!.atMs + config.tailMs;
}

/**
 * The scripted ride for the FTMS response probe (issue #6).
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
  /** The grade the rider sits at between measurements. */
  baselineGradePct: number;
  /** The step used to time onset — big enough to feel, inside every trainer's linear region. */
  stepGradePct: number;
  /**
   * The corner brake under test. Research §4 warns that anything past ~15 %
   * is likely clamped, and clamping is silent, so this stays just under.
   */
  spikeGradePct: number;
  baselineCw: number;
  /** The sheltered value the racing design would write in a draft. */
  draftCw: number;
  crr: number;

  warmupMs: number;

  latencyRepeats: number;
  latencyHoldMs: number;

  spikeRepeats: number;
  spikeSettleMs: number;
  spikeHoldMs: number;

  /** Held constant through the cw probe so `cw` is the only thing moving. */
  cwGradePct: number;
  cwCycles: number;
  cwHoldMs: number;

  alternationCycles: number;
  alternationHoldMs: number;

  writeRateRungsMs: number[];
  writesPerRung: number;
  rungGapMs: number;

  /** Trailing time after the last write, so the release lands before teardown. */
  tailMs: number;
}

export const DEFAULT_PROBE_CONFIG: ProbeConfig = {
  baselineGradePct: 1,
  stepGradePct: 8,
  spikeGradePct: 14,
  baselineCw: SIM_CW_KG_PER_M,
  draftCw: 0.26,
  crr: SIM_CRR,

  warmupMs: 90_000,

  latencyRepeats: 6,
  latencyHoldMs: 8_000,

  spikeRepeats: 3,
  spikeSettleMs: 20_000,
  spikeHoldMs: 8_000,

  cwGradePct: 2,
  cwCycles: 4,
  cwHoldMs: 12_000,

  alternationCycles: 6,
  alternationHoldMs: 3_000,

  writeRateRungsMs: [1000, 500, 250, 125, 60],
  writesPerRung: 12,
  rungGapMs: 3_000,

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

  // 1. Warm up to race pace. Nothing is measured here; the trainer just needs
  //    the rider at a speed where the aerodynamic term is not negligible.
  steps.push({
    atMs: t,
    phase: 'warmup',
    params: sim(config.baselineGradePct, config.baselineCw),
    cue: 'Spin up to race pace in a gear you can hold. Nothing is measured yet.',
  });
  t += config.warmupMs;

  // 2. Onset latency, both directions. Rising and falling are analysed apart:
  //    adding brake torque and shedding flywheel energy are different jobs.
  for (let i = 0; i < config.latencyRepeats; i++) {
    steps.push({
      atMs: t,
      phase: 'gradeLatency',
      params: sim(config.stepGradePct, config.baselineCw),
      cue: `Grade up to ${config.stepGradePct}% — tap FELT IT the instant it bites.`,
      ask: 'felt',
    });
    t += config.latencyHoldMs;

    steps.push({
      atMs: t,
      phase: 'gradeLatency',
      params: sim(config.baselineGradePct, config.baselineCw),
      cue: `Grade back to ${config.baselineGradePct}% — tap FELT IT when it lets go.`,
      ask: 'felt',
    });
    t += config.latencyHoldMs;
  }

  // 3. The corner brake itself. Long settle first so the spike starts from a
  //    known speed, which is what the deceleration is measured against.
  t += config.spikeSettleMs;
  for (let i = 0; i < config.spikeRepeats; i++) {
    steps.push({
      atMs: t,
      phase: 'gradeSpike',
      params: sim(config.spikeGradePct, config.baselineCw),
      cue: `Brake test ${i + 1}/${config.spikeRepeats} — ${config.spikeGradePct}%. Tap FELT IT, then rate it.`,
      ask: 'feltAndRate',
    });
    t += config.spikeHoldMs;

    steps.push({
      atMs: t,
      phase: 'gradeSpike',
      params: sim(config.baselineGradePct, config.baselineCw),
      cue: 'Released. Get back up to speed.',
    });
    t += config.spikeSettleMs;
  }

  // 4. Does `cw` do anything at all? Grade is pinned so any watt change at
  //    matched cadence is attributable to the drag term.
  for (let i = 0; i < config.cwCycles; i++) {
    steps.push({
      atMs: t,
      phase: 'cwProbe',
      params: sim(config.cwGradePct, config.baselineCw),
      cue: `Fixed gear, steady cadence. Open air (cw ${config.baselineCw.toFixed(2)}).`,
      ask: 'felt',
    });
    t += config.cwHoldMs;

    steps.push({
      atMs: t,
      phase: 'cwProbe',
      params: sim(config.cwGradePct, config.draftCw),
      cue: `Shelter (cw ${config.draftCw.toFixed(2)}) — tap FELT IT if anything changes.`,
      ask: 'felt',
    });
    t += config.cwHoldMs;
  }

  // 5. Spike and release faster than a lap, to see whether the trainer lags,
  //    queues or silently drops one end of the pair.
  for (let i = 0; i < config.alternationCycles; i++) {
    steps.push({
      atMs: t,
      phase: 'alternation',
      params: sim(config.spikeGradePct, config.baselineCw),
      cue: 'Rapid alternation — just keep pedalling.',
    });
    t += config.alternationHoldMs;

    steps.push({
      atMs: t,
      phase: 'alternation',
      params: sim(config.baselineGradePct, config.baselineCw),
      cue: 'Rapid alternation — just keep pedalling.',
    });
    t += config.alternationHoldMs;
  }

  // 6. How fast can we write before the trainer misbehaves? Grade toggles by
  //    half a percent per write: enough to change the payload, too small to
  //    dominate the rider's legs while the rate climbs.
  let toggle = 0;
  for (const intervalMs of config.writeRateRungsMs) {
    for (let i = 0; i < config.writesPerRung; i++) {
      steps.push({
        atMs: t,
        phase: 'writeRate',
        params: sim(
          config.baselineGradePct + (toggle % 2 === 0 ? 0.5 : 0),
          config.baselineCw,
        ),
        cue: `Write rate ${intervalMs} ms — keep pedalling steadily.`,
        rungMs: intervalMs,
      });
      toggle++;
      t += intervalMs;
    }
    t += config.rungGapMs;
  }

  // 7. Hand the trainer back flat.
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

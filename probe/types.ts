/**
 * Types for the throwaway FTMS response probe. Types and no logic.
 *
 * Everything in `probe/` exists to answer issue #18 — does a real trainer
 * honour a coast-down `cw` change fast enough to carry the racing design —
 * and is meant to be deleted once the numbers are recorded in
 * `docs/research/ftms-trainer-response.md`. See `probe/README.md`.
 */

import type { SimulationParameters } from '@/services/ble/ftmsControl';

export type ProbePhaseId = 'warmup' | 'coastDown' | 'pedalledCw' | 'release';

/**
 * Which leg of the coast-down a step belongs to. `gradeControl` is the positive
 * control: a trainer that sheds resistance while freewheeling produces exactly
 * the flat curve a trainer that ignores `cw` produces, so without a condition
 * known to bite, a null result cannot be read.
 */
export type CoastCondition = 'openCw' | 'draftCw' | 'gradeControl';

/** What the rider is asked to do at a step, beyond pedalling. */
export type ProbeAsk =
  /** Tap FELT IT if the resistance changes. */
  'felt';

export interface ProbeStep {
  atMs: number;
  phase: ProbePhaseId;
  /**
   * Null for a cue-only step. The stop cue must not re-write the condition
   * already in force: an identical consecutive payload can be suppressed, and a
   * suppressed write is indistinguishable from a dropped one in the trace.
   */
  params: SimulationParameters | null;
  /** Shown to the rider while this step is in force. */
  cue: string;
  ask?: ProbeAsk;
  /** Set on the coast legs. Absent on the spin-ups between them. */
  condition?: CoastCondition;
}

export type ProbeEvent =
  | {
      t: number;
      kind: 'run';
      startedAtIso: string;
      trainerName: string;
      riderMassKg: number;
    }
  | { t: number; kind: 'phase'; phase: ProbePhaseId }
  | {
      t: number;
      kind: 'write';
      seq: number;
      phase: ProbePhaseId;
      params: SimulationParameters;
      payload: number[];
      condition?: CoastCondition;
    }
  | { t: number; kind: 'writeAck'; seq: number; roundTripMs: number }
  | {
      t: number;
      kind: 'writeError';
      seq: number;
      roundTripMs: number;
      message: string;
    }
  /** Raw control-point indication (0x2AD9) — response code per FTMS §4.16.4. */
  | { t: number; kind: 'indication'; payload: number[] }
  /** Raw Fitness Machine Status notification (0x2ADA). */
  | { t: number; kind: 'status'; payload: number[] }
  | {
      t: number;
      kind: 'sample';
      watts?: number;
      cadenceRpm?: number;
      speedKph?: number;
    }
  | { t: number; kind: 'note'; text: string }
  /** A cue with no write behind it, so the trace says when the rider was told. */
  | { t: number; kind: 'cue'; text: string }
  /** Rider tap, attributed to the write it was a response to. */
  | { t: number; kind: 'felt'; seq: number };

export interface SpeedBand {
  fromKph: number;
  toKph: number;
}

/** One coast: the flywheel decaying with the rider stopped. */
export interface CoastRun {
  condition: CoastCondition;
  gradePct: number;
  cw: number;
  fromMs: number;
  toMs: number;
  peakSpeedKph: number;
  troughSpeedKph: number;
  /** Seconds through the common band. Null when this coast never covered it. */
  bandSecs: number | null;
  /**
   * Fitted `k/m` from `1/v = 1/v₀ + (k/m)·t`, in 1/m. The comparison that
   * needs no effective mass — which matters because FTMS gives no way to set
   * or read the one the trainer assumes.
   */
  decayPerM: number | null;
  /**
   * RMS residual of that fit, in s/m. Near zero means the speed readout is an
   * analytic curve, i.e. model-derived rather than flywheel-derived.
   */
  fitResidual: number | null;
}

/**
 * `void` is not a negative answer. It means the coast-down could not read the
 * trainer at all — the control leg did not bite, or a leg produced no usable
 * coast — and the pedalled fallback is what has to be believed instead.
 */
export type CwVerdict = 'honoured' | 'notHonoured' | 'void';

/**
 * Mean deceleration in a speed band, per condition. Drag is cubic, so this is
 * where the design finding lives: how much of the sheltering effect is left by
 * the time the rider is on a ramp rather than in a crit.
 */
export interface SpeedBinDecel {
  /** Bin centre, km/h. */
  speedKph: number;
  /** km/h per second. Null where no coast of that condition crossed the bin. */
  byCondition: Record<CoastCondition, number | null>;
}

/**
 * The pedalled fallback, for a trainer that freewheels resistance-free. The
 * rider is back in the loop and drift is a real confound — this is the weaker
 * instrument, and the only one that can answer whether the step is felt.
 */
export interface PedalledCwResult {
  highCw: number;
  lowCw: number;
  meanWattsHighCw: number | null;
  meanWattsLowCw: number | null;
  meanSpeedHighCwKph: number | null;
  meanSpeedLowCwKph: number | null;
  /** highCw watts − lowCw watts. Positive means less `cw` cost less power. */
  deltaWatts: number | null;
  steps: number;
  /** Steps the rider tapped for. Perceptibility, which watts cannot answer. */
  perceivedSteps: number;
}

export interface CoastDownResult {
  band: SpeedBand | null;
  coasts: CoastRun[];
  bins: SpeedBinDecel[];
  meanBandSecs: Record<CoastCondition, number | null>;
  meanDecayPerM: Record<CoastCondition, number | null>;
  /** open ÷ draft. Equals `commandedRatio` if the trainer used the cw we sent. */
  decayRatio: number | null;
  /** What `decayRatio` would be under a pure cubic drag law, i.e. openCw ÷ draftCw. */
  commandedRatio: number | null;
  /** control ÷ open. Comfortably above 1 means the actuator is live while freewheeling. */
  controlRatio: number | null;
  verdict: CwVerdict;
}

export interface ProbeReport {
  coastDown: CoastDownResult | null;
  pedalledCw: PedalledCwResult | null;
  /** Writes that got neither an ack nor an error. */
  lostWriteSeqs: number[];
}

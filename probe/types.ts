/**
 * Types for the throwaway FTMS response probe. Types and no logic.
 *
 * Everything in `probe/` exists to answer issue #6 — does a real trainer
 * honour a grade spike and a `cw` change fast enough to carry the racing
 * design — and is meant to be deleted once the numbers are recorded in
 * `docs/research/ftms-trainer-response.md`. See `probe/README.md`.
 */

import type { SimulationParameters } from '@/services/ble/ftmsControl';

export type ProbePhaseId =
  | 'warmup'
  | 'gradeLatency'
  | 'gradeSpike'
  | 'cwProbe'
  | 'alternation'
  | 'writeRate'
  | 'release';

/** What the rider is asked to do at a step, beyond pedalling. */
export type ProbeAsk =
  /** Tap FELT IT the instant the resistance changes. */
  | 'felt'
  /** Tap FELT IT, then rate the deceleration once the spike ends. */
  | 'feltAndRate';

/** One scheduled control-point write, `atMs` after the run started. */
export interface ProbeStep {
  atMs: number;
  phase: ProbePhaseId;
  params: SimulationParameters;
  /** Shown to the rider while this step is in force. */
  cue: string;
  ask?: ProbeAsk;
  /**
   * Set only in the `writeRate` phase: the nominal spacing of the rung this
   * step belongs to. The analyser groups round trips and errors by it.
   */
  rungMs?: number;
}

export type SpikeRating = 'decisive' | 'mushy' | 'nothing';

/**
 * One line of the trace. `t` is milliseconds since the run started, from a
 * monotonic clock — never wall time, because the whole point is differences.
 */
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
      rungMs?: number;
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
  /** Rider tap, attributed to the write it was a response to. */
  | { t: number; kind: 'felt'; seq: number }
  | { t: number; kind: 'rating'; seq: number; value: SpikeRating }
  | { t: number; kind: 'note'; text: string };

export interface LatencyStats {
  count: number;
  medianMs: number;
  minMs: number;
  maxMs: number;
  /** max − min. The consistency the ticket asks about. */
  spreadMs: number;
}

export interface SpikeResult {
  seq: number;
  gradePct: number;
  rating: SpikeRating | null;
  speedAtSpikeKph: number | null;
  /** Speed shed over the measurement window. Positive means it slowed. */
  speedLostKph: number | null;
  /** Steepest sample-to-sample deceleration in the window. */
  peakDecelKphPerS: number | null;
}

export interface CwResult {
  highCw: number;
  lowCw: number;
  meanWattsHighCw: number | null;
  meanWattsLowCw: number | null;
  meanCadenceHighCw: number | null;
  meanCadenceLowCw: number | null;
  /**
   * Drag power goes with the cube of speed, so a watt delta means nothing
   * without the speed it was measured at — the draft curve is fitted through
   * these, not through the delta alone.
   */
  meanSpeedHighCwKph: number | null;
  meanSpeedLowCwKph: number | null;
  /** highCw watts − lowCw watts. Positive means less `cw` cost less power. */
  deltaWatts: number | null;
  /**
   * True only when the delta clears `CW_NOISE_WATTS` and points the way
   * physics demands. Anything else reads as "not honoured".
   */
  honoured: boolean;
  /** cw steps the rider was asked about. */
  steps: number;
  /**
   * cw steps the rider actually felt. The ticket asks whether a 0.40 → 0.26
   * step is *perceptible*, which the watt delta cannot answer.
   */
  perceivedSteps: number;
}

/**
 * The spike/release pair ridden faster than a lap, which is where a trainer
 * that lags, queues or drops writes would show it.
 */
export interface AlternationResult {
  spikes: number;
  rejected: number;
  lost: number;
  /**
   * Power response for the spikes in this phase. Slower than
   * `powerResponseRising` means the trainer is falling behind the pace.
   */
  powerResponse: LatencyStats | null;
}

export interface WriteRateRung {
  intervalMs: number;
  writes: number;
  errors: number;
  errorMessages: string[];
  medianRoundTripMs: number | null;
  maxRoundTripMs: number | null;
}

export interface ProbeReport {
  /** Write → rider tap, for writes that raised the grade. */
  feltLatencyRising: LatencyStats | null;
  /** Write → rider tap, for writes that lowered the grade. */
  feltLatencyFalling: LatencyStats | null;
  /** Write → first sustained watts deviation. Floored by the 1 Hz sample rate. */
  powerResponseRising: LatencyStats | null;
  spikes: SpikeResult[];
  cw: CwResult | null;
  alternation: AlternationResult | null;
  writeRate: WriteRateRung[];
  /** Writes that got neither an ack nor an error. */
  lostWriteSeqs: number[];
}

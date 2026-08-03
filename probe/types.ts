/**
 * Types for the throwaway FTMS perceptibility probe. Types and no logic.
 *
 * Everything in `probe/` exists to answer issue #24 — how small a grade step
 * is perceptible at crit speed on this hardware — and is meant to be deleted
 * once the numbers are recorded. See `probe/README.md`.
 */

import type { SimulationParameters } from '@/services/ble/ftmsControl';

export type ProbePhaseId = 'warmup' | 'gradeStep' | 'sham' | 'release';

/** FELT IT on onset, then rate perceptibility. */
export type ProbeAsk = 'feltAndRate';

export type PerceptibilityRating = 'felt' | 'maybe' | 'nothing';

/**
 * Tags a measured write so analysis does not infer cells from grade alone
 * (returns to baseline are grade 0; shams are also grade 0).
 */
export type StepTrial =
  | {
      kind: 'grade';
      deltaPct: number;
      direction: 'plus' | 'minus';
      /** Away from baseline, or return to 0. */
      leg: 'on' | 'off';
    }
  | { kind: 'sham' };

export interface ProbeStep {
  atMs: number;
  phase: ProbePhaseId;
  params: SimulationParameters;
  cue: string;
  ask?: ProbeAsk;
  trial?: StepTrial;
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
      trial?: StepTrial;
    }
  | { t: number; kind: 'writeAck'; seq: number; roundTripMs: number }
  | {
      t: number;
      kind: 'writeError';
      seq: number;
      roundTripMs: number;
      message: string;
    }
  | { t: number; kind: 'indication'; payload: number[] }
  | { t: number; kind: 'status'; payload: number[] }
  | {
      t: number;
      kind: 'sample';
      watts?: number;
      cadenceRpm?: number;
      speedKph?: number;
    }
  | { t: number; kind: 'felt'; seq: number }
  | { t: number; kind: 'rating'; seq: number; value: PerceptibilityRating }
  | { t: number; kind: 'note'; text: string };

export interface LatencyStats {
  count: number;
  medianMs: number;
  minMs: number;
  maxMs: number;
  spreadMs: number;
}

export interface GradeStepCell {
  deltaPct: number;
  direction: 'plus' | 'minus';
  /** Ratings on the `on` leg (step onto ±Δg). */
  on: { felt: number; maybe: number; nothing: number; unrated: number };
  /** Ratings on the return to baseline. */
  off: { felt: number; maybe: number; nothing: number; unrated: number };
  /** Write → FELT IT for `on` legs rated `felt`. */
  medianFeltLatencyOnMs: number | null;
  medianFeltLatencyOffMs: number | null;
}

export interface ShamSummary {
  trials: number;
  /** Rated `felt` or `maybe`. */
  falsePositives: number;
  /** falsePositives / trials, or null if trials === 0. */
  rate: number | null;
  /** True when rate !== null && rate > 0.5 — subjective ladder is void. */
  voidsSubjective: boolean;
}

export interface ProbeReport {
  cells: GradeStepCell[];
  sham: ShamSummary;
  /**
   * Recommended hybrid dead-band in grade %, or null when nothing clear /
   * subjective void.
   */
  recommendedDeadBandPct: number | null;
  recommendedNote: string;
  lostWriteSeqs: number[];
}

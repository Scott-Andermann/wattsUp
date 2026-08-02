/**
 * Types for the throwaway FTMS response probe. Types and no logic.
 *
 * Everything in `probe/` exists to answer issue #18 — does a real trainer
 * honour a coast-down `cw` change fast enough to carry the racing design —
 * and is meant to be deleted once the numbers are recorded in
 * `docs/research/ftms-trainer-response.md`. See `probe/README.md`.
 */

import type { SimulationParameters } from '@/services/ble/ftmsControl';

export type ProbePhaseId = 'warmup' | 'release';

/** One scheduled control-point write, `atMs` after the run started. */
export interface ProbeStep {
  atMs: number;
  phase: ProbePhaseId;
  params: SimulationParameters;
  /** Shown to the rider while this step is in force. */
  cue: string;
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
  | { t: number; kind: 'note'; text: string };

export interface ProbeReport {
  /** Writes that got neither an ack nor an error. */
  lostWriteSeqs: number[];
}

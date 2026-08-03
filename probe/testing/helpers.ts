/** Trace factories for the probe tests. Keep construction out of assertions. */

import type { SimulationParameters } from '@/services/ble/ftmsControl';
import { setSimulationParameters } from '@/services/ble/ftmsControl';

import { DEFAULT_PROBE_CONFIG } from '../protocol';
import type {
  PerceptibilityRating,
  ProbeEvent,
  ProbePhaseId,
  StepTrial,
} from '../types';

export function sim(
  gradePct: number,
  cw = DEFAULT_PROBE_CONFIG.baselineCw,
): SimulationParameters {
  return {
    windSpeedMps: 0,
    gradePct,
    crr: DEFAULT_PROBE_CONFIG.crr,
    cw,
  };
}

export function write(
  t: number,
  seq: number,
  phase: ProbePhaseId,
  params: SimulationParameters,
  trial?: StepTrial,
): ProbeEvent {
  return {
    t,
    kind: 'write',
    seq,
    phase,
    params,
    payload: setSimulationParameters(params),
    ...(trial === undefined ? {} : { trial }),
  };
}

export function ack(t: number, seq: number, roundTripMs: number): ProbeEvent {
  return { t, kind: 'writeAck', seq, roundTripMs };
}

export function writeError(
  t: number,
  seq: number,
  roundTripMs: number,
  message: string,
): ProbeEvent {
  return { t, kind: 'writeError', seq, roundTripMs, message };
}

export function felt(t: number, seq: number): ProbeEvent {
  return { t, kind: 'felt', seq };
}

export function rating(
  t: number,
  seq: number,
  value: PerceptibilityRating,
): ProbeEvent {
  return { t, kind: 'rating', seq, value };
}

export function sample(
  t: number,
  fields: { watts?: number; cadenceRpm?: number; speedKph?: number },
): ProbeEvent {
  return { t, kind: 'sample', ...fields };
}

/** A run of 1 Hz samples, the rate a trainer actually broadcasts at. */
export function samples(
  fromMs: number,
  count: number,
  fields: (i: number) => { watts?: number; cadenceRpm?: number; speedKph?: number },
  stepMs = 1000,
): ProbeEvent[] {
  return Array.from({ length: count }, (_, i) =>
    sample(fromMs + i * stepMs, fields(i)),
  );
}

/**
 * Trace persistence and the pasteable summary.
 *
 * JSONL rather than JSON because the trace is appended to while the rider is
 * on the bike: a run that dies mid-write still yields every complete line
 * before it, and `parseTraceJsonl` drops the partial tail. The raw 7-byte
 * payloads are kept on every write event so a trace can be re-read when a
 * second trainer turns up.
 */

import {
  BIN_HALF_WIDTH_KPH,
  CONTROL_MIN_RATIO,
  CW_MIN_RATIO,
  MIN_COAST_SAMPLES,
  PEDALLED_SETTLE_MS,
} from './analysis';
import type {
  CoastDownResult,
  CwVerdict,
  PedalledCwResult,
  ProbeEvent,
  ProbeReport,
} from './types';

export function toTraceJsonl(events: ProbeEvent[]): string {
  return events.map((event) => JSON.stringify(event)).join('\n') + '\n';
}

export function parseTraceJsonl(text: string): ProbeEvent[] {
  const events: ProbeEvent[] = [];
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    try {
      events.push(JSON.parse(trimmed) as ProbeEvent);
    } catch {
      // A torn final line. Everything before it is still good.
    }
  }
  return events;
}

const VERDICT_LINE: Record<CwVerdict, string> = {
  honoured: 'cw is HONOURED — the trainer acts on the field we send',
  notHonoured:
    'cw is NOT HONOURED — the control leg bit, the cw legs did not',
  void: 'VOID — the coast-down could not read this trainer at all',
};

export function formatProbeReport(report: ProbeReport): string {
  const lines: string[] = [];

  const verdict = report.coastDown?.verdict ?? null;
  lines.push(
    `FTMS cw probe — ${verdict === null ? 'NOT MEASURED' : VERDICT_LINE[verdict]}`,
    '',
  );
  if (verdict === 'void') {
    lines.push(
      // The void run on #6 was nearly read as a negative. Say it in the output.
      'A void result is NOT a negative answer about cw. The trainer sheds',
      'resistance while freewheeling, so the cw legs and a dead actuator look',
      'identical. Believe the pedalled fallback below, or re-ride pedalled.',
      '',
    );
  }

  lines.push(...coastSection(report.coastDown));
  lines.push('');
  lines.push(...pedalledSection(report.pedalledCw));
  lines.push(
    '',
    `Lost writes: ${
      report.lostWriteSeqs.length === 0
        ? 'none'
        : report.lostWriteSeqs.join(', ')
    }`,
    '',
    // A recorded summary has to say what it was judged against, or the numbers
    // cannot be compared with a later run under different thresholds.
    `Judged at: control ratio ≥ ${CONTROL_MIN_RATIO} · cw decay ratio ≥ ${CW_MIN_RATIO} · coast ≥ ${MIN_COAST_SAMPLES} samples · bins ±${BIN_HALF_WIDTH_KPH} km/h · pedalled settle ${PEDALLED_SETTLE_MS / 1000}s`,
  );

  return lines.join('\n');
}

function coastSection(result: CoastDownResult | null): string[] {
  if (result === null) return ['Coast-down', '  not measured'];

  const lines = ['Coast-down'];
  lines.push(
    result.band === null
      ? '  no common speed band — the coasts never overlapped'
      : `  band ${result.band.fromKph.toFixed(1)} → ${result.band.toKph.toFixed(1)} km/h`,
  );

  // The mass-free comparison, and the one the verdict turns on.
  lines.push(
    `  decay ratio open/draft ${num(result.decayRatio, 3)} against a commanded ${num(result.commandedRatio, 3)}`,
    `  control ratio grade/open ${num(result.controlRatio, 2)}`,
  );

  for (const coast of result.coasts) {
    lines.push(
      `  ${coast.condition.padEnd(12)} cw ${coast.cw.toFixed(2)} grade ${coast.gradePct}%  ` +
        `${coast.peakSpeedKph.toFixed(1)}→${coast.troughSpeedKph.toFixed(1)} km/h  ` +
        `band ${num(coast.bandSecs, 1)} s  decay ${num(coast.decayPerM, 5)}  residual ${num(coast.fitResidual, 7)}`,
    );
  }

  lines.push('  deceleration km/h/s by speed (open / draft / control)');
  for (const bin of result.bins) {
    lines.push(
      `    ${String(bin.speedKph).padStart(2)} km/h  ` +
        `${num(bin.byCondition.openCw, 2)} / ${num(bin.byCondition.draftCw, 2)} / ${num(bin.byCondition.gradeControl, 2)}`,
    );
  }

  return lines;
}

function pedalledSection(result: PedalledCwResult | null): string[] {
  if (result === null) return ['Pedalled fallback', '  not measured'];

  return [
    'Pedalled fallback (rider in the loop — the weaker instrument)',
    `  cw ${result.highCw.toFixed(2)} → ${result.lowCw.toFixed(2)}: ${num(result.deltaWatts, 1)} W`,
    `  watts ${num(result.meanWattsHighCw, 0)} → ${num(result.meanWattsLowCw, 0)} at speed ${num(result.meanSpeedHighCwKph, 1)} → ${num(result.meanSpeedLowCwKph, 1)} km/h`,
    `  perceptible: felt ${result.perceivedSteps}/${result.steps} steps`,
  ];
}

function num(value: number | null, places: number): string {
  return value === null ? '—' : value.toFixed(places);
}

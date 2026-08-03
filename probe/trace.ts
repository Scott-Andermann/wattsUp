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
  CADENCE_MATCH_RPM,
  CW_NOISE_WATTS,
  CW_SETTLE_MS,
  RESPONSE_FRACTION,
  RESPONSE_WATTS,
  RESPONSE_WINDOW_MS,
  SPIKE_WINDOW_MS,
} from './analysis';
import type {
  LatencyStats,
  ProbeEvent,
  ProbeReport,
  WriteRateRung,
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

export function formatProbeReport(report: ProbeReport): string {
  const lines: string[] = ['FTMS trainer response — measured', ''];

  lines.push(
    `Grade onset  (write → felt)   ${latency(report.feltLatencyRising)}`,
    `Grade release (write → felt)  ${latency(report.feltLatencyFalling)}`,
    `Grade onset  (write → watts)  ${latency(report.powerResponseRising)}  [1 Hz sample floor]`,
    '',
  );

  lines.push('Spikes');
  if (report.spikes.length === 0) {
    lines.push('  not measured');
  }
  for (const spike of report.spikes) {
    const speed =
      spike.speedAtSpikeKph === null
        ? 'speed not reported'
        : `${spike.speedAtSpikeKph.toFixed(1)} km/h, shed ${spike.speedLostKph!.toFixed(1)}, peak ${spike.peakDecelKphPerS!.toFixed(2)} km/h/s`;
    lines.push(
      `  #${spike.seq}  ${spike.gradePct}%  ${spike.rating ?? 'unrated'}  ${speed}`,
    );
  }
  lines.push('');

  lines.push('Drafting (cw)');
  if (report.cw === null) {
    lines.push('  not measured');
  } else {
    const { cw } = report;
    lines.push(
      `  cw ${cw.highCw.toFixed(2)} → ${cw.lowCw.toFixed(2)}: ${
        cw.deltaWatts === null ? 'no samples' : `${cw.deltaWatts.toFixed(1)} W`
      } — ${cw.honoured ? 'HONOURED' : 'NOT HONOURED'}`,
      `  watts ${num(cw.meanWattsHighCw)} → ${num(cw.meanWattsLowCw)} at cadence ${num(cw.meanCadenceHighCw)} → ${num(cw.meanCadenceLowCw)} rpm`,
      // Drag is cubic in speed, so the delta is meaningless without it.
      `  speed ${num(cw.meanSpeedHighCwKph)} → ${num(cw.meanSpeedLowCwKph)} km/h`,
      `  perceptible: felt ${cw.perceivedSteps}/${cw.steps} steps`,
    );
    if (!cadenceMatched(cw.meanCadenceHighCw, cw.meanCadenceLowCw)) {
      lines.push(
        `  cadence drifted more than ${CADENCE_MATCH_RPM} rpm — the watt comparison is void, ride it again`,
      );
    }
  }
  lines.push('');

  lines.push('Alternation (spike/release at speed)');
  if (report.alternation === null) {
    lines.push('  not measured');
  } else {
    const a = report.alternation;
    lines.push(
      `  ${a.spikes} spikes, ${a.rejected} rejected, ${a.lost} lost`,
      `  power response ${latency(a.powerResponse)}`,
    );
  }
  lines.push('');

  lines.push('Write rate');
  if (report.writeRate.length === 0) {
    lines.push('  not measured');
  }
  for (const rung of report.writeRate) {
    lines.push(`  ${rung.intervalMs} ms  ${formatRung(rung)}`);
  }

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
    `Judged at: cw noise floor ${CW_NOISE_WATTS} W · cadence match ${CADENCE_MATCH_RPM} rpm · response ≥ ${RESPONSE_WATTS} W or ${Math.round(RESPONSE_FRACTION * 100)}% sustained two samples · windows ${RESPONSE_WINDOW_MS / 1000}s response, ${SPIKE_WINDOW_MS / 1000}s spike, ${CW_SETTLE_MS / 1000}s cw settle`,
  );

  return lines.join('\n');
}

function formatRung(r: WriteRateRung): string {
  const roundTrip =
    r.medianRoundTripMs === null
      ? 'no round trips'
      : `round trip ${r.medianRoundTripMs} ms median / ${r.maxRoundTripMs} ms max`;
  const errors =
    r.errors === 0
      ? '0 rejected'
      : `${r.errors} rejected (${r.errorMessages.join('; ')})`;
  return `${r.writes} writes, ${errors}, ${roundTrip}`;
}

function latency(stats: LatencyStats | null): string {
  if (stats === null) return 'not measured';
  return `${stats.medianMs} ms median, ${stats.minMs}–${stats.maxMs} ms over ${stats.count}`;
}

function num(value: number | null): string {
  return value === null ? '—' : value.toFixed(0);
}

function cadenceMatched(a: number | null, b: number | null): boolean {
  if (a === null || b === null) return true;
  return Math.abs(a - b) <= CADENCE_MATCH_RPM;
}

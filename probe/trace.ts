/**
 * Trace persistence and the pasteable summary.
 *
 * JSONL rather than JSON because the trace is appended to while the rider is
 * on the bike: a run that dies mid-write still yields every complete line
 * before it, and `parseTraceJsonl` drops the partial tail. The raw 7-byte
 * payloads are kept on every write event so a trace can be re-read when a
 * second trainer turns up.
 */

import type { ProbeEvent, ProbeReport } from './types';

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
  const lines: string[] = [
    'Draft-grade perceptibility (#24)',
    '',
    report.recommendedNote,
    '',
    `Lost writes: ${
      report.lostWriteSeqs.length === 0
        ? 'none'
        : report.lostWriteSeqs.join(', ')
    }`,
  ];

  return lines.join('\n');
}

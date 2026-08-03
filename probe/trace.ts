/**
 * Trace persistence and the pasteable summary.
 *
 * JSONL rather than JSON because the trace is appended to while the rider is
 * on the bike: a run that dies mid-write still yields every complete line
 * before it, and `parseTraceJsonl` drops the partial tail. The raw 7-byte
 * payloads are kept on every write event so a trace can be re-read when a
 * second trainer turns up.
 */

import type { GradeStepCell, ProbeEvent, ProbeReport } from './types';

function formatDeltaLabel(cell: GradeStepCell): string {
  const sign = cell.direction === 'plus' ? '+' : '−';
  return `${sign}${cell.deltaPct}%`;
}

function formatRatingCounts(counts: GradeStepCell['on']): string {
  return `felt=${counts.felt} maybe=${counts.maybe} nothing=${counts.nothing} unrated=${counts.unrated}`;
}

function formatCellLine(cell: GradeStepCell): string {
  const onLatency =
    cell.medianFeltLatencyOnMs === null
      ? '—'
      : `${cell.medianFeltLatencyOnMs}ms`;
  const offLatency =
    cell.medianFeltLatencyOffMs === null
      ? '—'
      : `${cell.medianFeltLatencyOffMs}ms`;

  return [
    `${formatDeltaLabel(cell)}:`,
    `on ${formatRatingCounts(cell.on)}`,
    `| off ${formatRatingCounts(cell.off)}`,
    `| median felt on=${onLatency} off=${offLatency}`,
  ].join(' ');
}

function formatShamLine(report: ProbeReport): string {
  const { sham } = report;
  const rateText =
    sham.rate === null ? '—' : `${Math.round(sham.rate * 100)}%`;
  const voidSuffix = sham.voidsSubjective ? ' — voids subjective ladder' : '';

  return `Sham: ${sham.falsePositives}/${sham.trials} false positives (${rateText})${voidSuffix}`;
}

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
  const lines: string[] = ['Draft-grade perceptibility (#24)', ''];

  if (report.recommendedDeadBandPct !== null) {
    lines.push(`Dead-band: ${report.recommendedDeadBandPct}%`);
  }
  lines.push(report.recommendedNote, '', formatShamLine(report));

  if (report.cells.length > 0) {
    lines.push('');
    lines.push(...report.cells.map(formatCellLine));
  }

  lines.push(
    '',
    `Lost writes: ${
      report.lostWriteSeqs.length === 0
        ? 'none'
        : report.lostWriteSeqs.join(', ')
    }`,
  );

  return lines.join('\n');
}

/**
 * Turns a probe trace into the numbers issue #24 asks for. Pure — a list of
 * events in, a report out — so the hybrid dead-band recommendation can be
 * re-derived from a saved trace at any time.
 */

import type { ProbeEvent, ProbeReport } from './types';

export function analyseProbeTrace(events: ProbeEvent[]): ProbeReport {
  const ordered = [...events].sort((a, b) => a.t - b.t);

  return {
    cells: [],
    sham: {
      trials: 0,
      falsePositives: 0,
      rate: null,
      voidsSubjective: false,
    },
    recommendedDeadBandPct: null,
    recommendedNote: 'not measured',
    lostWriteSeqs: lostWrites(ordered),
  };
}

function lostWrites(ordered: ProbeEvent[]): number[] {
  const answered = new Set<number>();
  for (const event of ordered) {
    if (event.kind === 'writeAck' || event.kind === 'writeError') {
      answered.add(event.seq);
    }
  }
  return ordered
    .filter(
      (e): e is Extract<ProbeEvent, { kind: 'write' }> =>
        e.kind === 'write' && !answered.has(e.seq),
    )
    .map((e) => e.seq);
}

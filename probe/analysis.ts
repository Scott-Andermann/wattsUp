/**
 * Turns a probe trace into the numbers issue #24 asks for. Pure — a list of
 * events in, a report out — so the hybrid dead-band recommendation can be
 * re-derived from a saved trace at any time.
 */

import type {
  GradeStepCell,
  PerceptibilityRating,
  ProbeEvent,
  ProbeReport,
  ShamSummary,
} from './types';

type RatingCounts = GradeStepCell['on'];

function emptyCounts(): RatingCounts {
  return { felt: 0, maybe: 0, nothing: 0, unrated: 0 };
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1]! + sorted[mid]!) / 2;
  }
  return sorted[mid]!;
}

function cellKey(deltaPct: number, direction: 'plus' | 'minus'): string {
  return `${deltaPct}:${direction}`;
}

function isClearOnLeg(counts: Omit<RatingCounts, 'unrated'>): boolean {
  return counts.felt > counts.maybe + counts.nothing;
}

function recommendDeadBand(
  cells: GradeStepCell[],
  sham: ShamSummary,
): { pct: number | null; note: string } {
  if (sham.voidsSubjective) {
    return {
      pct: null,
      note: 'Sham false-positive rate voids subjective ladder; dead-band not recommended.',
    };
  }

  const deltas = [...new Set(cells.map((c) => c.deltaPct))].sort((a, b) => a - b);

  for (const delta of deltas) {
    const plus = cells.find((c) => c.deltaPct === delta && c.direction === 'plus');
    const minus = cells.find((c) => c.deltaPct === delta && c.direction === 'minus');
    if (
      plus &&
      minus &&
      isClearOnLeg(plus.on) &&
      isClearOnLeg(minus.on)
    ) {
      return {
        pct: delta,
        note: `Lowest clear on-leg rung is ${delta}%; write when |Δg| ≥ ${delta}%.`,
      };
    }
  }

  return { pct: null, note: 'not measured' };
}

export function analyseProbeTrace(events: ProbeEvent[]): ProbeReport {
  const ordered = [...events].sort((a, b) => a.t - b.t);

  const feltAt = new Map<number, number>();
  const ratingBySeq = new Map<number, PerceptibilityRating>();
  for (const event of ordered) {
    if (event.kind === 'felt') {
      feltAt.set(event.seq, event.t);
    } else if (event.kind === 'rating') {
      ratingBySeq.set(event.seq, event.value);
    }
  }

  const cellsMap = new Map<string, GradeStepCell>();
  const feltLatenciesOn = new Map<string, number[]>();
  const feltLatenciesOff = new Map<string, number[]>();

  function getOrCreateCell(deltaPct: number, direction: 'plus' | 'minus'): GradeStepCell {
    const key = cellKey(deltaPct, direction);
    let cell = cellsMap.get(key);
    if (!cell) {
      cell = {
        deltaPct,
        direction,
        on: emptyCounts(),
        off: emptyCounts(),
        medianFeltLatencyOnMs: null,
        medianFeltLatencyOffMs: null,
      };
      cellsMap.set(key, cell);
    }
    return cell;
  }

  let shamTrials = 0;
  let shamFalsePositives = 0;

  for (const event of ordered) {
    if (event.kind !== 'write' || event.trial === undefined) continue;

    if (event.trial.kind === 'sham') {
      shamTrials++;
      const value = ratingBySeq.get(event.seq);
      if (value === 'felt' || value === 'maybe') {
        shamFalsePositives++;
      }
      continue;
    }

    const { deltaPct, direction, leg } = event.trial;
    const cell = getOrCreateCell(deltaPct, direction);
    const bucket = leg === 'on' ? cell.on : cell.off;
    const value = ratingBySeq.get(event.seq);

    if (value === undefined) {
      bucket.unrated++;
    } else {
      bucket[value]++;
      if (value === 'felt') {
        const feltT = feltAt.get(event.seq);
        if (feltT !== undefined) {
          const latency = feltT - event.t;
          const key = cellKey(deltaPct, direction);
          const latencies = leg === 'on' ? feltLatenciesOn : feltLatenciesOff;
          if (!latencies.has(key)) latencies.set(key, []);
          latencies.get(key)!.push(latency);
        }
      }
    }
  }

  const cells = [...cellsMap.values()].sort(
    (a, b) => a.deltaPct - b.deltaPct || a.direction.localeCompare(b.direction),
  );

  for (const cell of cells) {
    const key = cellKey(cell.deltaPct, cell.direction);
    cell.medianFeltLatencyOnMs = median(feltLatenciesOn.get(key) ?? []);
    cell.medianFeltLatencyOffMs = median(feltLatenciesOff.get(key) ?? []);
  }

  const shamRate = shamTrials === 0 ? null : shamFalsePositives / shamTrials;
  const sham: ShamSummary = {
    trials: shamTrials,
    falsePositives: shamFalsePositives,
    rate: shamRate,
    voidsSubjective: shamRate !== null && shamRate > 0.5,
  };

  const { pct, note } = recommendDeadBand(cells, sham);

  return {
    cells,
    sham,
    recommendedDeadBandPct: pct,
    recommendedNote: note,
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

/**
 * Turns a probe trace into the numbers issue #18 asks for. Pure — a list of
 * events in, a report out — so the figures that decide whether drafting by
 * `cw` is viable can be re-derived from a saved trace at any time.
 */

import type {
  CoastCondition,
  CoastDownResult,
  CoastRun,
  ProbeEvent,
  ProbePhaseId,
  ProbeReport,
  SpeedBand,
} from './types';

/** Below this a coast has too few points for a decay fit to mean anything. */
export const MIN_COAST_SAMPLES = 5;

const COAST_CONDITIONS: CoastCondition[] = [
  'openCw',
  'draftCw',
  'gradeControl',
];

interface SampleRecord {
  t: number;
  watts?: number;
  cadenceRpm?: number;
  speedKph?: number;
}

interface WriteRecord {
  seq: number;
  t: number;
  phase: ProbePhaseId;
  gradePct: number;
  cw: number;
  condition?: CoastCondition;
  /** When the next write superseded this one, or null if it was the last. */
  nextT: number | null;
}

export function analyseProbeTrace(events: ProbeEvent[]): ProbeReport {
  const ordered = [...events].sort((a, b) => a.t - b.t);
  const writes = collectWrites(ordered);
  const samples = ordered.filter(
    (e): e is Extract<ProbeEvent, { kind: 'sample' }> => e.kind === 'sample',
  );

  return {
    coastDown: coastDownResult(writes, samples),
    lostWriteSeqs: lostWrites(ordered),
  };
}

function collectWrites(ordered: ProbeEvent[]): WriteRecord[] {
  const writes: WriteRecord[] = [];
  for (const event of ordered) {
    if (event.kind !== 'write') continue;
    const last = writes[writes.length - 1];
    if (last) last.nextT = event.t;
    writes.push({
      seq: event.seq,
      t: event.t,
      phase: event.phase,
      gradePct: event.params.gradePct,
      cw: event.params.cw,
      ...(event.condition === undefined ? {} : { condition: event.condition }),
      nextT: null,
    });
  }
  return writes;
}

/**
 * Coasting is the absence of the rider: no cadence and no power. A trainer that
 * omits either field while freewheeling reads as absent rather than as some
 * value, so both are treated as zero when missing.
 */
function isCoasting(s: SampleRecord): boolean {
  return (
    (s.cadenceRpm ?? 0) === 0 &&
    (s.watts ?? 0) === 0 &&
    s.speedKph !== undefined
  );
}

/**
 * The decaying stretch of one leg. Taken as the longest coasting run, then
 * trimmed to run from its fastest sample to its slowest — a sample or two of
 * noise at either end would otherwise set the peak and trough, which are what
 * the common band is built from.
 */
function coastSeries(
  samples: SampleRecord[],
  fromT: number,
  toT: number,
): SampleRecord[] {
  const window = samples.filter((s) => s.t >= fromT && s.t < toT);

  let best: SampleRecord[] = [];
  let run: SampleRecord[] = [];
  for (const s of window) {
    if (isCoasting(s)) {
      run.push(s);
      if (run.length > best.length) best = run;
    } else {
      run = [];
    }
  }
  if (best.length < MIN_COAST_SAMPLES) return [];

  const speeds = best.map((s) => s.speedKph!);
  const peakAt = speeds.indexOf(Math.max(...speeds));
  const rest = speeds.slice(peakAt);
  const troughAt = peakAt + rest.indexOf(Math.min(...rest));

  const trimmed = best.slice(peakAt, troughAt + 1);
  return trimmed.length < MIN_COAST_SAMPLES ? [] : trimmed;
}

/**
 * The time a coast crossed a speed, interpolated between the samples that
 * bracket it. Indoor Bike Data arrives at ~1 Hz, which is coarse against a
 * band crossing of a few seconds.
 */
function crossingMs(series: SampleRecord[], speedKph: number): number | null {
  for (let i = 1; i < series.length; i++) {
    const a = series[i - 1]!;
    const b = series[i]!;
    if (a.speedKph! >= speedKph && b.speedKph! <= speedKph) {
      const span = a.speedKph! - b.speedKph!;
      if (span === 0) return a.t;
      return a.t + ((a.speedKph! - speedKph) / span) * (b.t - a.t);
    }
  }
  return null;
}

function coastDownResult(
  writes: WriteRecord[],
  samples: SampleRecord[],
): CoastDownResult | null {
  const legs = writes.filter((w) => w.condition !== undefined);
  if (legs.length === 0) return null;

  const found = legs
    .map((leg) => ({
      leg,
      series: coastSeries(samples, leg.t, leg.nextT ?? Infinity),
    }))
    .filter((c) => c.series.length > 0);

  const band = commonBand(found.map((c) => c.series));

  const coasts: CoastRun[] = found.map(({ leg, series }) => ({
    condition: leg.condition!,
    gradePct: leg.gradePct,
    cw: leg.cw,
    fromMs: series[0]!.t,
    toMs: series[series.length - 1]!.t,
    peakSpeedKph: series[0]!.speedKph!,
    troughSpeedKph: series[series.length - 1]!.speedKph!,
    bandSecs: bandSecsOf(series, band),
    decayPerM: null,
    fitResidual: null,
  }));

  return {
    band,
    coasts,
    meanBandSecs: byCondition(coasts, (c) => c.bandSecs),
  };
}

function commonBand(seriesList: SampleRecord[][]): SpeedBand | null {
  if (seriesList.length === 0) return null;
  const fromKph = Math.min(...seriesList.map((s) => s[0]!.speedKph!));
  const toKph = Math.max(
    ...seriesList.map((s) => s[s.length - 1]!.speedKph!),
  );
  return fromKph > toKph ? { fromKph, toKph } : null;
}

function bandSecsOf(
  series: SampleRecord[],
  band: SpeedBand | null,
): number | null {
  if (band === null) return null;
  const enter = crossingMs(series, band.fromKph);
  const leave = crossingMs(series, band.toKph);
  if (enter === null || leave === null) return null;
  return (leave - enter) / 1000;
}

function byCondition(
  coasts: CoastRun[],
  pick: (c: CoastRun) => number | null,
): Record<CoastCondition, number | null> {
  const out = {} as Record<CoastCondition, number | null>;
  for (const condition of COAST_CONDITIONS) {
    out[condition] = meanOf(
      coasts.filter((c) => c.condition === condition).map(pick),
    );
  }
  return out;
}

function meanOf(values: (number | null | undefined)[]): number | null {
  const present = values.filter((v): v is number => v !== null && v !== undefined);
  if (present.length === 0) return null;
  return present.reduce((sum, v) => sum + v, 0) / present.length;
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

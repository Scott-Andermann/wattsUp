/**
 * Turns a probe trace into the numbers issue #18 asks for. Pure — a list of
 * events in, a report out — so the figures that decide whether drafting by
 * `cw` is viable can be re-derived from a saved trace at any time.
 */

import type {
  CoastCondition,
  CoastDownResult,
  CoastRun,
  CwVerdict,
  ProbeEvent,
  ProbePhaseId,
  ProbeReport,
  SpeedBand,
} from './types';

/** Below this a coast has too few points for a decay fit to mean anything. */
export const MIN_COAST_SAMPLES = 5;

/**
 * Below this the grade control leg did not bend the decay curve, so the
 * trainer is not rendering simulation resistance while the flywheel freewheels
 * — and a flat cw result says nothing about cw. Grade at the configured
 * control percentage is worth several hundred watts of retarding power at crit
 * speed, so a live actuator clears this by a wide margin.
 */
export const CONTROL_MIN_RATIO = 1.25;
/**
 * A pure cubic drag law would put the decay ratio at the commanded 0.40/0.26 =
 * 1.54. Rolling resistance and bearing friction are shared by both legs and
 * pull the ratio toward 1, so the floor sits well under the commanded value.
 */
export const CW_MIN_RATIO = 1.15;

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

/**
 * Least-squares slope of `1/v` against `t`, with v in m/s and t in seconds.
 * A pure drag decay `m·v·dv/dt = −k·v³` integrates to `1/v = 1/v₀ + (k/m)·t`,
 * so the slope is the retarding coefficient per unit effective mass. The mass
 * never has to be known — which is the point, because FTMS carries no mass
 * field and the trainer never tells us the one it assumes.
 */
function decayFit(series: SampleRecord[]): {
  decayPerM: number | null;
  fitResidual: number | null;
} {
  const points = series
    .filter((s) => (s.speedKph ?? 0) > 0)
    .map((s) => ({ x: (s.t - series[0]!.t) / 1000, y: 3.6 / s.speedKph! }));
  if (points.length < MIN_COAST_SAMPLES) {
    return { decayPerM: null, fitResidual: null };
  }

  const n = points.length;
  const meanX = points.reduce((sum, p) => sum + p.x, 0) / n;
  const meanY = points.reduce((sum, p) => sum + p.y, 0) / n;
  const sxx = points.reduce((sum, p) => sum + (p.x - meanX) ** 2, 0);
  if (sxx === 0) return { decayPerM: null, fitResidual: null };

  const sxy = points.reduce(
    (sum, p) => sum + (p.x - meanX) * (p.y - meanY),
    0,
  );
  const slope = sxy / sxx;
  const intercept = meanY - slope * meanX;
  const residual = Math.sqrt(
    points.reduce((sum, p) => sum + (p.y - (slope * p.x + intercept)) ** 2, 0) /
      n,
  );

  return { decayPerM: slope, fitResidual: residual };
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
    ...decayFit(series),
  }));

  const meanDecayPerM = byCondition(coasts, (c) => c.decayPerM);
  const decayRatio = ratio(meanDecayPerM.openCw, meanDecayPerM.draftCw);
  const controlRatio = ratio(meanDecayPerM.gradeControl, meanDecayPerM.openCw);
  const commanded = commandedRatio(coasts);

  return {
    band,
    coasts,
    meanBandSecs: byCondition(coasts, (c) => c.bandSecs),
    meanDecayPerM,
    decayRatio,
    commandedRatio: commanded,
    controlRatio,
    verdict: verdictOf(controlRatio, decayRatio),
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

function ratio(a: number | null, b: number | null): number | null {
  if (a === null || b === null || b === 0) return null;
  return a / b;
}

/** What `decayRatio` should be if the trainer used exactly the cw we sent. */
function commandedRatio(coasts: CoastRun[]): number | null {
  const open = coasts.find((c) => c.condition === 'openCw')?.cw ?? null;
  const draft = coasts.find((c) => c.condition === 'draftCw')?.cw ?? null;
  return ratio(open, draft);
}

function verdictOf(
  controlRatio: number | null,
  decayRatio: number | null,
): CwVerdict {
  if (controlRatio === null || controlRatio < CONTROL_MIN_RATIO) return 'void';
  if (decayRatio === null) return 'void';
  return decayRatio >= CW_MIN_RATIO ? 'honoured' : 'notHonoured';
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

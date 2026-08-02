/**
 * Turns a probe trace into the numbers issue #6 asks for. Pure — a list of
 * events in, a report out — so the figures that end up tuning the braking-zone
 * length and the draft curve can be re-derived from a saved trace at any time.
 *
 * Every figure is scoped to the phase that was designed to produce it. The
 * `writeRate` rungs toggle grade by half a percent up to sixteen times a
 * second and the `cwProbe` opens with a 1 % → 2 % step; counting either as a
 * grade transition would quietly poison the latency spread, which is the
 * "whether it is consistent" answer the ticket asks for.
 */

import type {
  AlternationResult,
  CwResult,
  LatencyStats,
  ProbeEvent,
  ProbePhaseId,
  ProbeReport,
  SpikeRating,
  SpikeResult,
  WriteRateRung,
} from './types';

/** The phases whose grade changes are deliberate, held, and worth timing. */
const LATENCY_PHASES: ProbePhaseId[] = ['gradeLatency', 'gradeSpike'];

/**
 * Indoor Bike Data arrives at ~1 Hz, so a power-response figure is quantised
 * to the sample period and can only ever bound the true actuation latency
 * from above. The rider's tap is the finer instrument; this is the objective
 * check on it.
 */
export const BASELINE_WINDOW_MS = 3000;
/** A deviation must clear both floors, and hold for two consecutive samples. */
export const RESPONSE_WATTS = 15;
export const RESPONSE_FRACTION = 0.1;
/**
 * Give up on a response after this long, or at the next write, whichever comes
 * first. Without the cap, a write the trainer ignored reports the next
 * unrelated deviation minutes later as though it were the answer.
 */
export const RESPONSE_WINDOW_MS = 6000;
/** How long after a spike write the deceleration is judged over. */
export const SPIKE_WINDOW_MS = 6000;
/** Samples this soon after a cw write are still settling and are discarded. */
export const CW_SETTLE_MS = 3000;
/**
 * Below this the watt difference is trainer and rider noise, not drag. Drag
 * power is `0.5 · cw · v³`, so a 0.40 → 0.26 step is worth roughly 96 W at
 * 40 km/h but only about 12 W at 20 km/h: a null result here means "ride it
 * faster" before it means "cw is ignored".
 */
export const CW_NOISE_WATTS = 5;
/** More than this apart and the two cw halves were not ridden the same way. */
export const CADENCE_MATCH_RPM = 3;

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
  /** Grade in force immediately before this write, or null for the first one. */
  previousGradePct: number | null;
  /** When the next write superseded this one, or null if it was the last. */
  nextT: number | null;
}

export function analyseProbeTrace(events: ProbeEvent[]): ProbeReport {
  const ordered = [...events].sort((a, b) => a.t - b.t);
  const writes = collectWrites(ordered);
  const bySeq = new Map(writes.map((w) => [w.seq, w]));
  const samples = ordered.filter(
    (e): e is Extract<ProbeEvent, { kind: 'sample' }> => e.kind === 'sample',
  );

  const rising: number[] = [];
  const falling: number[] = [];
  for (const event of ordered) {
    if (event.kind !== 'felt') continue;
    const write = bySeq.get(event.seq);
    if (!write || !LATENCY_PHASES.includes(write.phase)) continue;
    if (!rose(write) && !fell(write)) continue;
    (rose(write) ? rising : falling).push(event.t - write.t);
  }

  const ratings = new Map<number, SpikeRating>();
  for (const event of ordered) {
    if (event.kind === 'rating') ratings.set(event.seq, event.value);
  }

  const spikes: SpikeResult[] = writes
    .filter((w) => w.phase === 'gradeSpike' && rose(w))
    .map((w) => ({
      seq: w.seq,
      gradePct: w.gradePct,
      rating: ratings.get(w.seq) ?? null,
      ...decelerationOf(samples, w.t),
    }));

  return {
    feltLatencyRising: stats(rising),
    feltLatencyFalling: stats(falling),
    powerResponseRising: stats(
      powerResponses(
        writes.filter((w) => LATENCY_PHASES.includes(w.phase) && rose(w)),
        samples,
      ),
    ),
    spikes,
    cw: cwResult(writes, samples, ordered),
    alternation: alternationResult(writes, samples, ordered),
    writeRate: writeRateRungs(ordered),
    lostWriteSeqs: lostWrites(ordered),
  };
}

function rose(write: WriteRecord): boolean {
  return (
    write.previousGradePct !== null && write.gradePct > write.previousGradePct
  );
}

function fell(write: WriteRecord): boolean {
  return (
    write.previousGradePct !== null && write.gradePct < write.previousGradePct
  );
}

function collectWrites(ordered: ProbeEvent[]): WriteRecord[] {
  const writes: WriteRecord[] = [];
  let previousGradePct: number | null = null;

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
      previousGradePct,
      nextT: null,
    });
    previousGradePct = event.params.gradePct;
  }

  return writes;
}

function powerResponses(
  writes: WriteRecord[],
  samples: SampleRecord[],
): number[] {
  const out: number[] = [];
  for (const write of writes) {
    const latencyMs = powerResponseMs(samples, write);
    if (latencyMs !== null) out.push(latencyMs);
  }
  return out;
}

/**
 * Milliseconds from a write to the first sample whose watts deviate from the
 * pre-write baseline and stay deviated for the sample after it. Null when
 * there is no baseline to measure against, or nothing sustained arrived before
 * the next write superseded this one.
 */
function powerResponseMs(
  samples: SampleRecord[],
  write: WriteRecord,
): number | null {
  const baselineWatts = meanOf(
    samples
      .filter((s) => s.t >= write.t - BASELINE_WINDOW_MS && s.t < write.t)
      .map((s) => s.watts),
  );
  if (baselineWatts === null) return null;

  const until = Math.min(
    write.nextT ?? Infinity,
    write.t + RESPONSE_WINDOW_MS,
  );
  const threshold = Math.max(
    RESPONSE_WATTS,
    Math.abs(baselineWatts) * RESPONSE_FRACTION,
  );
  const deviated = (s: SampleRecord) =>
    Math.abs(s.watts! - baselineWatts) >= threshold;

  const after = samples.filter(
    (s) => s.t > write.t && s.t < until && s.watts !== undefined,
  );
  for (let i = 0; i < after.length - 1; i++) {
    if (deviated(after[i]!) && deviated(after[i + 1]!)) {
      return after[i]!.t - write.t;
    }
  }

  return null;
}

/**
 * A trainer cannot brake — it adds retarding torque and the flywheel bleeds
 * off at whatever rate that allows. Peak deceleration is the number that says
 * whether a corner reads as a wall or as mush.
 */
function decelerationOf(
  samples: SampleRecord[],
  writeT: number,
): Pick<
  SpikeResult,
  'speedAtSpikeKph' | 'speedLostKph' | 'peakDecelKphPerS'
> {
  const withSpeed = samples.filter((s) => s.speedKph !== undefined);
  const anchor = withSpeed.filter((s) => s.t <= writeT).pop();
  const window = withSpeed.filter(
    (s) => s.t > writeT && s.t <= writeT + SPIKE_WINDOW_MS,
  );

  if (!anchor || window.length === 0) {
    return {
      speedAtSpikeKph: null,
      speedLostKph: null,
      peakDecelKphPerS: null,
    };
  }

  const series = [anchor, ...window];
  let peakDecelKphPerS = 0;
  for (let i = 1; i < series.length; i++) {
    const dtSec = (series[i]!.t - series[i - 1]!.t) / 1000;
    if (dtSec <= 0) continue;
    const drop = (series[i - 1]!.speedKph! - series[i]!.speedKph!) / dtSec;
    peakDecelKphPerS = Math.max(peakDecelKphPerS, drop);
  }

  return {
    speedAtSpikeKph: anchor.speedKph!,
    speedLostKph:
      anchor.speedKph! - Math.min(...window.map((s) => s.speedKph!)),
    peakDecelKphPerS,
  };
}

/**
 * The load-bearing question: does the trainer act on `cw` at all? Grade is
 * pinned across the probe, so watts at matched cadence is the whole objective
 * signal — and the rider's taps answer the separate question of whether the
 * step is perceptible, which watts cannot.
 */
function cwResult(
  writes: WriteRecord[],
  samples: SampleRecord[],
  ordered: ProbeEvent[],
): CwResult | null {
  const probeWrites = writes.filter((w) => w.phase === 'cwProbe');
  if (probeWrites.length === 0) return null;

  const cws = probeWrites.map((w) => w.cw);
  const highCw = Math.max(...cws);
  const lowCw = Math.min(...cws);

  const settled = (cw: number): SampleRecord[] =>
    probeWrites
      .filter((w) => w.cw === cw)
      .flatMap((w) =>
        samples.filter(
          (s) => s.t >= w.t + CW_SETTLE_MS && s.t < (w.nextT ?? Infinity),
        ),
      );

  const high = settled(highCw);
  const low = settled(lowCw);

  const meanWattsHighCw = meanOf(high.map((s) => s.watts));
  const meanWattsLowCw = meanOf(low.map((s) => s.watts));
  const deltaWatts =
    meanWattsHighCw === null || meanWattsLowCw === null
      ? null
      : meanWattsHighCw - meanWattsLowCw;

  const probeSeqs = new Set(probeWrites.map((w) => w.seq));

  return {
    highCw,
    lowCw,
    meanWattsHighCw,
    meanWattsLowCw,
    meanCadenceHighCw: meanOf(high.map((s) => s.cadenceRpm)),
    meanCadenceLowCw: meanOf(low.map((s) => s.cadenceRpm)),
    meanSpeedHighCwKph: meanOf(high.map((s) => s.speedKph)),
    meanSpeedLowCwKph: meanOf(low.map((s) => s.speedKph)),
    deltaWatts,
    honoured: deltaWatts !== null && deltaWatts >= CW_NOISE_WATTS,
    steps: probeWrites.length,
    perceivedSteps: ordered.filter(
      (e) => e.kind === 'felt' && probeSeqs.has(e.seq),
    ).length,
  };
}

/**
 * Spike and release faster than a lap. The failure this looks for is not a
 * slow trainer but a lost one: FTMS §4.16.4 discards a rejected write rather
 * than queueing it, so a dropped *release* leaves the rider stuck on the brake.
 */
function alternationResult(
  writes: WriteRecord[],
  samples: SampleRecord[],
  ordered: ProbeEvent[],
): AlternationResult | null {
  const phaseWrites = writes.filter((w) => w.phase === 'alternation');
  if (phaseWrites.length === 0) return null;

  const seqs = new Set(phaseWrites.map((w) => w.seq));
  const answered = new Set<number>();
  let rejected = 0;
  for (const event of ordered) {
    if (event.kind === 'writeAck' && seqs.has(event.seq)) {
      answered.add(event.seq);
    }
    if (event.kind === 'writeError' && seqs.has(event.seq)) {
      answered.add(event.seq);
      rejected++;
    }
  }

  const spikes = phaseWrites.filter(rose);
  return {
    spikes: spikes.length,
    rejected,
    lost: phaseWrites.filter((w) => !answered.has(w.seq)).length,
    powerResponse: stats(powerResponses(spikes, samples)),
  };
}

/**
 * FTMS §4.16.3: a write issued while a procedure is in progress is rejected
 * with `Procedure Already In Progress` and, per §4.16.4, is *not* queued. So
 * the rung where `errors` first goes non-zero is the practical write-rate
 * floor, and the messages say which way it failed.
 */
function writeRateRungs(ordered: ProbeEvent[]): WriteRateRung[] {
  const rungs = new Map<
    number,
    { writes: number; errors: number; errorMessages: string[] }
  >();
  const rungOfSeq = new Map<number, number>();

  for (const event of ordered) {
    if (event.kind !== 'write' || event.rungMs === undefined) continue;
    const rung = rungs.get(event.rungMs) ?? {
      writes: 0,
      errors: 0,
      errorMessages: [],
    };
    rung.writes++;
    rungs.set(event.rungMs, rung);
    rungOfSeq.set(event.seq, event.rungMs);
  }

  const roundTrips = new Map<number, number[]>();
  for (const event of ordered) {
    if (event.kind !== 'writeAck' && event.kind !== 'writeError') continue;
    const intervalMs = rungOfSeq.get(event.seq);
    if (intervalMs === undefined) continue;
    const rung = rungs.get(intervalMs)!;

    if (event.kind === 'writeError') {
      rung.errors++;
      if (!rung.errorMessages.includes(event.message)) {
        rung.errorMessages.push(event.message);
      }
      continue;
    }
    // Round trips are timed over accepted writes only; a rejection is timed by
    // how fast the trainer said no, which is a different quantity.
    roundTrips.set(intervalMs, [
      ...(roundTrips.get(intervalMs) ?? []),
      event.roundTripMs,
    ]);
  }

  return [...rungs.entries()].map(([intervalMs, rung]) => {
    const times = (roundTrips.get(intervalMs) ?? []).sort((a, b) => a - b);
    return {
      intervalMs,
      writes: rung.writes,
      errors: rung.errors,
      errorMessages: rung.errorMessages,
      medianRoundTripMs: times.length === 0 ? null : median(times),
      maxRoundTripMs: times.length === 0 ? null : times[times.length - 1]!,
    };
  });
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

function meanOf(values: (number | undefined)[]): number | null {
  const present = values.filter((v): v is number => v !== undefined);
  if (present.length === 0) return null;
  return present.reduce((sum, v) => sum + v, 0) / present.length;
}

function stats(values: number[]): LatencyStats | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const minMs = sorted[0]!;
  const maxMs = sorted[sorted.length - 1]!;

  return {
    count: sorted.length,
    medianMs: median(sorted),
    minMs,
    maxMs,
    spreadMs: maxMs - minMs,
  };
}

function median(sorted: number[]): number {
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]!
    : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

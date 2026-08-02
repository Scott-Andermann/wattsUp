import {
  MIN_COAST_SAMPLES,
  SPEED_BINS_KPH,
  analyseProbeTrace,
} from '@/probe/analysis';
import {
  ack,
  coastSamples,
  cue,
  felt,
  samples,
  sim,
  write,
  writeError,
} from '@/probe/testing/helpers';
import type { CoastCondition, ProbeEvent } from '@/probe/types';
import type { SimulationParameters } from '@/services/ble/ftmsControl';

/** A whole leg: spin-up write, condition write, stop cue, then the coast. */
function leg(
  fromMs: number,
  seq: number,
  condition: CoastCondition,
  params: SimulationParameters,
  startKph: number,
  decayPerM: number,
  count = 20,
): ProbeEvent[] {
  return [
    write(fromMs, seq, 'coastDown', sim(0, 0.33)),
    ...samples(fromMs, 5, () => ({ watts: 200, cadenceRpm: 90, speedKph: startKph })),
    write(fromMs + 5_000, seq + 1, 'coastDown', params, condition),
    cue(fromMs + 10_000, 'STOP PEDALLING'),
    ...coastSamples(fromMs + 11_000, startKph, decayPerM, count),
  ];
}

describe('analyseProbeTrace', () => {
  it('reports a write that got neither an ack nor an error as lost', () => {
    const report = analyseProbeTrace([
      write(0, 0, 'warmup', sim(0)),
      ack(120, 0, 120),
      write(1000, 1, 'warmup', sim(1)),
      write(2000, 2, 'warmup', sim(2)),
      writeError(2100, 2, 100, 'Procedure Already In Progress'),
    ]);

    expect(report.lostWriteSeqs).toEqual([1]);
  });

  it('reports no lost writes when every write was answered', () => {
    const report = analyseProbeTrace([
      write(0, 0, 'warmup', sim(0)),
      ack(120, 0, 120),
    ]);

    expect(report.lostWriteSeqs).toEqual([]);
  });
});

describe('coast detection', () => {
  it('finds one coast per condition leg and reads its parameters off the write', () => {
    const events = [
      ...leg(0, 0, 'openCw', sim(0, 0.4), 40, 0.006),
      ...leg(60_000, 2, 'draftCw', sim(0, 0.26), 40, 0.004),
    ];

    const coasts = analyseProbeTrace(events).coastDown!.coasts;

    expect(coasts).toHaveLength(2);
    expect(coasts.map((c) => c.condition)).toEqual(['openCw', 'draftCw']);
    expect(coasts.map((c) => c.cw)).toEqual([0.4, 0.26]);
    expect(coasts.every((c) => c.gradePct === 0)).toBe(true);
  });

  it('ignores the spin-up, keeping only the samples where the rider had stopped', () => {
    const events = leg(0, 0, 'openCw', sim(0, 0.4), 40, 0.006);

    const coast = analyseProbeTrace(events).coastDown!.coasts[0]!;

    expect(coast.fromMs).toBe(11_000);
    expect(coast.peakSpeedKph).toBeCloseTo(40, 5);
    expect(coast.troughSpeedKph).toBeLessThan(40);
  });

  it('discards a leg where the rider never really stopped', () => {
    const events = [
      write(0, 0, 'coastDown', sim(0, 0.4), 'openCw'),
      ...samples(1000, 20, () => ({ watts: 180, cadenceRpm: 85, speedKph: 38 })),
    ];

    expect(analyseProbeTrace(events).coastDown!.coasts).toEqual([]);
  });

  it('discards a coast too short to fit', () => {
    const events = [
      write(0, 0, 'coastDown', sim(0, 0.4), 'openCw'),
      ...coastSamples(1000, 40, 0.006, MIN_COAST_SAMPLES - 1),
    ];

    expect(analyseProbeTrace(events).coastDown!.coasts).toEqual([]);
  });

  it('reports no coast-down result at all when the phase never ran', () => {
    const report = analyseProbeTrace([write(0, 0, 'warmup', sim(0, 0.4))]);

    expect(report.coastDown).toBeNull();
  });
});

describe('the common speed band', () => {
  it('spans the lowest peak and the highest trough, so every coast is compared over the same range', () => {
    const events = [
      ...leg(0, 0, 'openCw', sim(0, 0.4), 40, 0.006, 20),
      ...leg(60_000, 2, 'draftCw', sim(0, 0.26), 36, 0.004, 12),
    ];

    const band = analyseProbeTrace(events).coastDown!.band!;

    expect(band.fromKph).toBeCloseTo(36, 5);
    expect(band.toKph).toBeGreaterThan(0);
    expect(band.toKph).toBeLessThan(band.fromKph);
  });

  it('times a faster-decaying coast through the band as quicker', () => {
    const events = [
      ...leg(0, 0, 'openCw', sim(0, 0.4), 40, 0.006, 30),
      ...leg(60_000, 2, 'draftCw', sim(0, 0.26), 40, 0.004, 30),
    ];

    const { coasts } = analyseProbeTrace(events).coastDown!;

    expect(coasts[0]!.bandSecs).toBeLessThan(coasts[1]!.bandSecs!);
  });

  it('averages the band time over the repeats of a condition', () => {
    const events = [
      ...leg(0, 0, 'openCw', sim(0, 0.4), 40, 0.006, 30),
      ...leg(60_000, 2, 'openCw', sim(0, 0.4), 40, 0.006, 30),
      ...leg(120_000, 4, 'draftCw', sim(0, 0.26), 40, 0.004, 30),
    ];

    const { coasts, meanBandSecs } = analyseProbeTrace(events).coastDown!;

    expect(meanBandSecs.openCw).toBeCloseTo(coasts[0]!.bandSecs!, 5);
    expect(meanBandSecs.gradeControl).toBeNull();
  });

  it('reports no band when the coasts never overlapped in speed', () => {
    const events = [
      ...leg(0, 0, 'openCw', sim(0, 0.4), 40, 0.006, 6),
      ...leg(60_000, 2, 'draftCw', sim(0, 0.26), 20, 0.004, 6),
    ];

    const { band, coasts } = analyseProbeTrace(events).coastDown!;

    expect(band).toBeNull();
    expect(coasts.every((c) => c.bandSecs === null)).toBe(true);
  });
});

describe('the decay fit', () => {
  it('recovers the decay constant the coast was generated from', () => {
    const events = leg(0, 0, 'openCw', sim(0, 0.4), 40, 0.006, 30);

    const coast = analyseProbeTrace(events).coastDown!.coasts[0]!;

    expect(coast.decayPerM).toBeCloseTo(0.006, 6);
  });

  it('reports a near-zero residual for an analytic decay, which is what a model-derived speed looks like', () => {
    const events = leg(0, 0, 'openCw', sim(0, 0.4), 40, 0.006, 30);

    const coast = analyseProbeTrace(events).coastDown!.coasts[0]!;

    expect(coast.fitResidual).toBeLessThan(1e-6);
  });

  it('reports a larger residual for a noisy decay, which is what a flywheel-derived speed looks like', () => {
    const clean = leg(0, 0, 'openCw', sim(0, 0.4), 40, 0.006, 30);
    const noisy = clean.map((e, i) =>
      e.kind === 'sample' && e.speedKph !== undefined
        ? { ...e, speedKph: e.speedKph + (i % 2 === 0 ? 0.5 : -0.5) }
        : e,
    );

    const cleanCoast = analyseProbeTrace(clean).coastDown!.coasts[0]!;
    const noisyCoast = analyseProbeTrace(noisy).coastDown!.coasts[0]!;

    expect(noisyCoast.fitResidual!).toBeGreaterThan(cleanCoast.fitResidual! * 10);
  });
});

describe('the verdict', () => {
  const honouredTrace = () => [
    ...leg(0, 0, 'openCw', sim(0, 0.4), 40, 0.006, 30),
    ...leg(100_000, 2, 'draftCw', sim(0, 0.26), 40, 0.0039, 30),
    ...leg(200_000, 4, 'gradeControl', sim(6, 0.4), 40, 0.02, 30),
  ];

  it('reads a cw difference alongside a live control leg as honoured', () => {
    const result = analyseProbeTrace(honouredTrace()).coastDown!;

    expect(result.verdict).toBe('honoured');
    expect(result.decayRatio).toBeCloseTo(0.006 / 0.0039, 3);
    expect(result.commandedRatio).toBeCloseTo(0.4 / 0.26, 6);
    expect(result.controlRatio!).toBeGreaterThan(1);
  });

  it('reads a live control leg with no cw difference as not honoured', () => {
    const result = analyseProbeTrace([
      ...leg(0, 0, 'openCw', sim(0, 0.4), 40, 0.006, 30),
      ...leg(100_000, 2, 'draftCw', sim(0, 0.26), 40, 0.006, 30),
      ...leg(200_000, 4, 'gradeControl', sim(6, 0.4), 40, 0.02, 30),
    ]).coastDown!;

    expect(result.verdict).toBe('notHonoured');
    expect(result.decayRatio).toBeCloseTo(1, 3);
  });

  it('reads a dead control leg as void, not as a negative answer about cw', () => {
    const result = analyseProbeTrace([
      ...leg(0, 0, 'openCw', sim(0, 0.4), 40, 0.006, 30),
      ...leg(100_000, 2, 'draftCw', sim(0, 0.26), 40, 0.006, 30),
      ...leg(200_000, 4, 'gradeControl', sim(6, 0.4), 40, 0.006, 30),
    ]).coastDown!;

    expect(result.verdict).toBe('void');
  });

  it('is void when the control leg was never ridden, because nothing disambiguates a null', () => {
    const result = analyseProbeTrace([
      ...leg(0, 0, 'openCw', sim(0, 0.4), 40, 0.006, 30),
      ...leg(100_000, 2, 'draftCw', sim(0, 0.26), 40, 0.0039, 30),
    ]).coastDown!;

    expect(result.controlRatio).toBeNull();
    expect(result.verdict).toBe('void');
  });

  it('is void when a cw leg produced no usable coast', () => {
    const result = analyseProbeTrace([
      ...leg(0, 0, 'openCw', sim(0, 0.4), 40, 0.006, 30),
      ...leg(200_000, 2, 'gradeControl', sim(6, 0.4), 40, 0.02, 30),
    ]).coastDown!;

    expect(result.decayRatio).toBeNull();
    expect(result.verdict).toBe('void');
  });
});

describe('deceleration per speed bin', () => {
  it('reports a bin for each standard speed', () => {
    const events = leg(0, 0, 'openCw', sim(0, 0.4), 40, 0.006, 40);

    const bins = analyseProbeTrace(events).coastDown!.bins;

    expect(bins.map((b) => b.speedKph)).toEqual(SPEED_BINS_KPH);
  });

  it('shows drag collapsing as the flywheel slows, which is why shelter vanishes on a ramp', () => {
    const events = leg(0, 0, 'openCw', sim(0, 0.4), 42, 0.006, 60);

    const bins = analyseProbeTrace(events).coastDown!.bins;
    const fast = bins.find((b) => b.speedKph === 40)!.byCondition.openCw!;
    const slow = bins.find((b) => b.speedKph === 20)!.byCondition.openCw!;

    expect(fast).toBeGreaterThan(slow * 2);
  });

  it('separates the conditions inside each bin', () => {
    const events = [
      ...leg(0, 0, 'openCw', sim(0, 0.4), 42, 0.006, 60),
      ...leg(200_000, 2, 'draftCw', sim(0, 0.26), 42, 0.0039, 60),
    ];

    const bin = analyseProbeTrace(events).coastDown!.bins.find(
      (b) => b.speedKph === 40,
    )!;

    expect(bin.byCondition.openCw!).toBeGreaterThan(bin.byCondition.draftCw!);
    expect(bin.byCondition.gradeControl).toBeNull();
  });

  it('reports null for a bin no coast reached', () => {
    const events = leg(0, 0, 'openCw', sim(0, 0.4), 40, 0.006, 8);

    const bin = analyseProbeTrace(events).coastDown!.bins.find(
      (b) => b.speedKph === 20,
    )!;

    expect(bin.byCondition.openCw).toBeNull();
  });
});

describe('the pedalled fallback', () => {
  function pedalled(
    fromMs: number,
    seq: number,
    cw: number,
    watts: number,
  ): ProbeEvent[] {
    return [
      write(fromMs, seq, 'pedalledCw', sim(0, cw)),
      ...samples(fromMs, 25, () => ({
        watts,
        cadenceRpm: 95,
        speedKph: 40,
      })),
    ];
  }

  it('compares watts between the open and sheltered holds', () => {
    const result = analyseProbeTrace([
      ...pedalled(0, 0, 0.4, 300),
      ...pedalled(25_000, 1, 0.26, 210),
      ...pedalled(75_000, 2, 0.4, 300),
    ]).pedalledCw!;

    expect(result.highCw).toBe(0.4);
    expect(result.lowCw).toBe(0.26);
    expect(result.deltaWatts).toBeCloseTo(90, 5);
    expect(result.meanSpeedHighCwKph).toBeCloseTo(40, 5);
  });

  it('discards the samples still settling after each write', () => {
    const result = analyseProbeTrace([
      write(0, 0, 'pedalledCw', sim(0, 0.4)),
      ...samples(0, 5, () => ({ watts: 999, cadenceRpm: 95, speedKph: 40 })),
      ...samples(5000, 20, () => ({ watts: 300, cadenceRpm: 95, speedKph: 40 })),
      write(25_000, 1, 'pedalledCw', sim(0, 0.26)),
      ...samples(25_000, 5, () => ({ watts: 999, cadenceRpm: 95, speedKph: 40 })),
      ...samples(30_000, 20, () => ({ watts: 210, cadenceRpm: 95, speedKph: 40 })),
    ]).pedalledCw!;

    expect(result.meanWattsHighCw).toBeCloseTo(300, 5);
    expect(result.meanWattsLowCw).toBeCloseTo(210, 5);
  });

  it('counts how many steps the rider actually felt', () => {
    const result = analyseProbeTrace([
      ...pedalled(0, 0, 0.4, 300),
      ...pedalled(25_000, 1, 0.26, 210),
      felt(27_000, 1),
      ...pedalled(75_000, 2, 0.4, 300),
    ]).pedalledCw!;

    expect(result.steps).toBe(3);
    expect(result.perceivedSteps).toBe(1);
  });

  it('reports no fallback result when the phase never ran', () => {
    expect(analyseProbeTrace([write(0, 0, 'warmup', sim(0, 0.4))]).pedalledCw)
      .toBeNull();
  });
});

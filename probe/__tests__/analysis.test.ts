import { analyseProbeTrace } from '@/probe/analysis';
import {
  ack,
  felt,
  rating,
  sample,
  samples,
  sim,
  write,
  writeError,
} from '@/probe/testing/helpers';

describe('analyseProbeTrace — felt latency', () => {
  it('separates rising from falling grade transitions', () => {
    const events = [
      write(0, 0, 'warmup', sim(1)),
      write(1000, 1, 'gradeLatency', sim(8)),
      felt(1400, 1),
      write(9000, 2, 'gradeLatency', sim(1)),
      felt(9700, 2),
      write(17000, 3, 'gradeLatency', sim(8)),
      felt(17600, 3),
    ];

    const report = analyseProbeTrace(events);

    expect(report.feltLatencyRising).toEqual({
      count: 2,
      medianMs: 500,
      minMs: 400,
      maxMs: 600,
      spreadMs: 200,
    });
    expect(report.feltLatencyFalling).toEqual({
      count: 1,
      medianMs: 700,
      minMs: 700,
      maxMs: 700,
      spreadMs: 0,
    });
  });

  it('reports null rather than zero when the rider never tapped', () => {
    const events = [
      write(0, 0, 'warmup', sim(1)),
      write(1000, 1, 'gradeLatency', sim(8)),
    ];

    const report = analyseProbeTrace(events);

    expect(report.feltLatencyRising).toBeNull();
    expect(report.feltLatencyFalling).toBeNull();
  });

  it('ignores a tap that names a write the trace never recorded', () => {
    const events = [
      write(0, 0, 'warmup', sim(1)),
      write(1000, 1, 'gradeLatency', sim(8)),
      felt(1400, 1),
      felt(2000, 99),
    ];

    const report = analyseProbeTrace(events);

    expect(report.feltLatencyRising?.count).toBe(1);
  });
});

describe('analyseProbeTrace — power response', () => {
  it('times a rising grade write to the first sustained watts deviation', () => {
    const events = [
      write(0, 0, 'warmup', sim(1)),
      ...samples(1000, 5, () => ({ watts: 200, cadenceRpm: 90 })),
      write(5500, 1, 'gradeLatency', sim(8)),
      sample(6000, { watts: 205, cadenceRpm: 90 }),
      sample(7000, { watts: 240, cadenceRpm: 90 }),
      sample(8000, { watts: 245, cadenceRpm: 90 }),
    ];

    const report = analyseProbeTrace(events);

    expect(report.powerResponseRising).toMatchObject({
      count: 1,
      medianMs: 1500,
    });
  });

  it('does not mistake a single noisy sample for the response', () => {
    const events = [
      write(0, 0, 'warmup', sim(1)),
      ...samples(1000, 5, () => ({ watts: 200, cadenceRpm: 90 })),
      write(5500, 1, 'gradeLatency', sim(8)),
      sample(6000, { watts: 260, cadenceRpm: 90 }),
      sample(7000, { watts: 200, cadenceRpm: 90 }),
      sample(8000, { watts: 250, cadenceRpm: 90 }),
      sample(9000, { watts: 255, cadenceRpm: 90 }),
    ];

    const report = analyseProbeTrace(events);

    expect(report.powerResponseRising?.medianMs).toBe(2500);
  });

  it('skips a write with no samples to establish a baseline against', () => {
    const events = [
      write(0, 0, 'warmup', sim(1)),
      write(5500, 1, 'gradeLatency', sim(8)),
      sample(6000, { watts: 300, cadenceRpm: 90 }),
      sample(7000, { watts: 305, cadenceRpm: 90 }),
    ];

    const report = analyseProbeTrace(events);

    expect(report.powerResponseRising).toBeNull();
  });
});

describe('analyseProbeTrace — grade spikes', () => {
  const spikeTrace = [
    write(0, 0, 'warmup', sim(1)),
    ...samples(1000, 5, () => ({ speedKph: 40, watts: 250 })),
    write(5500, 1, 'gradeSpike', sim(14)),
    sample(6000, { speedKph: 39.5, watts: 250 }),
    sample(7000, { speedKph: 36, watts: 250 }),
    sample(8000, { speedKph: 33, watts: 250 }),
    sample(9000, { speedKph: 31.5, watts: 250 }),
    sample(10000, { speedKph: 31, watts: 250 }),
    sample(11000, { speedKph: 30.8, watts: 250 }),
    rating(14000, 1, 'decisive'),
    write(14500, 2, 'gradeSpike', sim(1)),
  ];

  it('measures how much speed the spike shed and how hard it bit', () => {
    const [result, ...rest] = analyseProbeTrace(spikeTrace).spikes;

    expect(rest).toHaveLength(0);
    expect(result!.seq).toBe(1);
    expect(result!.gradePct).toBe(14);
    expect(result!.rating).toBe('decisive');
    expect(result!.speedAtSpikeKph).toBe(40);
    expect(result!.speedLostKph).toBeCloseTo(9.2, 5);
    expect(result!.peakDecelKphPerS).toBeCloseTo(3.5, 5);
  });

  it('leaves the rating null when the rider did not give one', () => {
    const withoutRating = spikeTrace.filter((e) => e.kind !== 'rating');

    const [result] = analyseProbeTrace(withoutRating).spikes;

    expect(result!.rating).toBeNull();
  });

  it('still lists a spike whose speed the trainer never reported', () => {
    const noSpeed = [
      write(0, 0, 'warmup', sim(1)),
      ...samples(1000, 5, () => ({ watts: 250 })),
      write(5500, 1, 'gradeSpike', sim(14)),
      ...samples(6000, 4, () => ({ watts: 320 })),
    ];

    const [result] = analyseProbeTrace(noSpeed).spikes;

    expect(result).toMatchObject({
      seq: 1,
      speedAtSpikeKph: null,
      speedLostKph: null,
      peakDecelKphPerS: null,
    });
  });
});

describe('analyseProbeTrace — cw', () => {
  function cwTrace(lowCwWatts: number) {
    return [
      write(0, 0, 'warmup', sim(1)),
      write(1000, 1, 'cwProbe', sim(2, 0.4)),
      sample(2000, { watts: 999, cadenceRpm: 90, speedKph: 40 }),
      sample(5000, { watts: 250, cadenceRpm: 90, speedKph: 40 }),
      sample(6000, { watts: 254, cadenceRpm: 90, speedKph: 40 }),
      write(13000, 2, 'cwProbe', sim(2, 0.26)),
      felt(13500, 2),
      sample(14000, { watts: 999, cadenceRpm: 90, speedKph: 42 }),
      sample(17000, { watts: lowCwWatts - 2, cadenceRpm: 91, speedKph: 42 }),
      sample(18000, { watts: lowCwWatts + 2, cadenceRpm: 91, speedKph: 42 }),
      write(25000, 3, 'cwProbe', sim(2, 0.4)),
    ];
  }

  it('compares watts either side of the cw step, discarding the settling samples', () => {
    const report = analyseProbeTrace(cwTrace(212));

    expect(report.cw).toEqual({
      highCw: 0.4,
      lowCw: 0.26,
      meanWattsHighCw: 252,
      meanWattsLowCw: 212,
      meanCadenceHighCw: 90,
      meanCadenceLowCw: 91,
      meanSpeedHighCwKph: 40,
      meanSpeedLowCwKph: 42,
      deltaWatts: 40,
      honoured: true,
      steps: 3,
      perceivedSteps: 1,
    });
  });

  it('calls cw unhonoured when the step moves watts less than the noise floor', () => {
    const report = analyseProbeTrace(cwTrace(250));

    expect(report.cw?.deltaWatts).toBe(2);
    expect(report.cw?.honoured).toBe(false);
  });

  it('calls cw unhonoured when less drag somehow cost more watts', () => {
    const report = analyseProbeTrace(cwTrace(300));

    expect(report.cw?.honoured).toBe(false);
  });

  it('reports null when the cw probe never ran', () => {
    const report = analyseProbeTrace([write(0, 0, 'warmup', sim(1))]);

    expect(report.cw).toBeNull();
  });
});

describe('analyseProbeTrace — write rate', () => {
  it('groups round trips and rejections by the rung that produced them', () => {
    const events = [
      write(0, 1, 'writeRate', sim(1.5), 250),
      ack(30, 1, 30),
      write(250, 2, 'writeRate', sim(1), 250),
      writeError(290, 2, 40, 'Procedure Already In Progress'),
      write(500, 3, 'writeRate', sim(1.5), 250),
      ack(560, 3, 60),
      write(750, 4, 'writeRate', sim(1), 125),
      ack(800, 4, 50),
    ];

    const report = analyseProbeTrace(events);

    expect(report.writeRate).toEqual([
      {
        intervalMs: 250,
        writes: 3,
        errors: 1,
        errorMessages: ['Procedure Already In Progress'],
        medianRoundTripMs: 45,
        maxRoundTripMs: 60,
      },
      {
        intervalMs: 125,
        writes: 1,
        errors: 0,
        errorMessages: [],
        medianRoundTripMs: 50,
        maxRoundTripMs: 50,
      },
    ]);
  });

  it('flags writes that came back neither acknowledged nor rejected', () => {
    const events = [
      write(0, 1, 'writeRate', sim(1.5), 60),
      ack(30, 1, 30),
      write(60, 2, 'writeRate', sim(1), 60),
      write(120, 3, 'writeRate', sim(1.5), 60),
      writeError(150, 3, 30, 'Operation Failed'),
    ];

    const report = analyseProbeTrace(events);

    expect(report.lostWriteSeqs).toEqual([2]);
    expect(report.writeRate[0]?.medianRoundTripMs).toBe(30);
  });
});

describe('analyseProbeTrace — phase isolation', () => {
  it('does not let a write-rate rung toggle into the grade onset figures', () => {
    const events = [
      write(0, 0, 'warmup', sim(1)),
      ...samples(1000, 5, () => ({ watts: 200, cadenceRpm: 90 })),
      write(5500, 1, 'writeRate', sim(1.5), 250),
      felt(5600, 1),
      sample(6000, { watts: 400, cadenceRpm: 90 }),
      sample(7000, { watts: 410, cadenceRpm: 90 }),
    ];

    const report = analyseProbeTrace(events);

    expect(report.feltLatencyRising).toBeNull();
    expect(report.powerResponseRising).toBeNull();
  });

  it('does not let the cw probe grade change into the grade onset figures', () => {
    const events = [
      write(0, 0, 'warmup', sim(1)),
      ...samples(1000, 5, () => ({ watts: 200, cadenceRpm: 90 })),
      write(5500, 1, 'cwProbe', sim(2, 0.4)),
      felt(5600, 1),
    ];

    expect(analyseProbeTrace(events).feltLatencyRising).toBeNull();
  });

  it('stops hunting for the power response once the next write lands', () => {
    const events = [
      write(0, 0, 'warmup', sim(1)),
      ...samples(1000, 5, () => ({ watts: 200, cadenceRpm: 90 })),
      write(5500, 1, 'gradeLatency', sim(8)),
      sample(6000, { watts: 200, cadenceRpm: 90 }),
      write(6500, 2, 'gradeLatency', sim(1)),
      sample(7000, { watts: 400, cadenceRpm: 90 }),
      sample(8000, { watts: 410, cadenceRpm: 90 }),
    ];

    expect(analyseProbeTrace(events).powerResponseRising).toBeNull();
  });
});

describe('analyseProbeTrace — alternation', () => {
  it('counts rejected and lost writes in the rapid spike-release phase', () => {
    const events = [
      write(0, 0, 'warmup', sim(1)),
      ...samples(1000, 5, () => ({ watts: 200, cadenceRpm: 90 })),
      write(5500, 1, 'alternation', sim(14)),
      ack(5530, 1, 30),
      sample(6000, { watts: 400, cadenceRpm: 90 }),
      sample(7000, { watts: 410, cadenceRpm: 90 }),
      write(8500, 2, 'alternation', sim(1)),
      writeError(8540, 2, 40, 'Procedure Already In Progress'),
      write(11500, 3, 'alternation', sim(14)),
    ];

    const report = analyseProbeTrace(events);

    expect(report.alternation).toEqual({
      spikes: 2,
      rejected: 1,
      lost: 1,
      powerResponse: {
        count: 1,
        medianMs: 500,
        minMs: 500,
        maxMs: 500,
        spreadMs: 0,
      },
    });
  });

  it('reports null when the alternation phase never ran', () => {
    expect(analyseProbeTrace([write(0, 0, 'warmup', sim(1))]).alternation)
      .toBeNull();
  });
});

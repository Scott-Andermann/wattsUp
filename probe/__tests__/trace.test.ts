import {
  CADENCE_MATCH_RPM,
  CW_NOISE_WATTS,
  analyseProbeTrace,
} from '@/probe/analysis';
import { formatProbeReport, parseTraceJsonl, toTraceJsonl } from '@/probe/trace';
import {
  ack,
  felt,
  rating,
  sample,
  samples,
  sim,
  write,
} from '@/probe/testing/helpers';

describe('probe trace serialisation', () => {
  const events = [
    write(0, 0, 'warmup', sim(1)),
    ack(30, 0, 30),
    sample(1000, { watts: 200, cadenceRpm: 90, speedKph: 38 }),
    write(2000, 1, 'gradeLatency', sim(8)),
    felt(2400, 1),
  ];

  it('writes one line per event and reads them back unchanged', () => {
    const jsonl = toTraceJsonl(events);

    expect(jsonl.trim().split('\n')).toHaveLength(events.length);
    expect(parseTraceJsonl(jsonl)).toEqual(events);
  });

  it('recovers a trace whose last line was cut off mid-write', () => {
    const truncated = `${toTraceJsonl(events).trim()}\n{"t":3000,"kind":"sam`;

    expect(parseTraceJsonl(truncated)).toEqual(events);
  });

  it('ignores blank lines', () => {
    expect(parseTraceJsonl('\n\n')).toEqual([]);
  });
});

describe('formatProbeReport', () => {
  it('leads with the two answers the ticket needs and names an unmeasured one', () => {
    const events = [
      write(0, 0, 'warmup', sim(1)),
      ...samples(1000, 5, () => ({ watts: 200, cadenceRpm: 90, speedKph: 40 })),
      write(5500, 1, 'gradeSpike', sim(14)),
      felt(6100, 1),
      sample(6000, { watts: 320, cadenceRpm: 90, speedKph: 36 }),
      sample(7000, { watts: 330, cadenceRpm: 90, speedKph: 33 }),
      rating(9000, 1, 'decisive'),
    ];

    const text = formatProbeReport(analyseProbeTrace(events));

    expect(text).toContain('600 ms');
    expect(text).toContain('decisive');
    expect(text).toContain('not measured');
  });

  it('reports the alternation phase and how perceptible the cw step was', () => {
    const events = [
      write(0, 0, 'warmup', sim(1)),
      write(1000, 1, 'cwProbe', sim(2, 0.4)),
      sample(5000, { watts: 250, cadenceRpm: 90, speedKph: 41 }),
      write(13000, 2, 'cwProbe', sim(2, 0.26)),
      felt(13400, 2),
      sample(17000, { watts: 210, cadenceRpm: 90, speedKph: 41 }),
      write(25000, 3, 'alternation', sim(14)),
      ack(25030, 3, 30),
    ];

    const text = formatProbeReport(analyseProbeTrace(events));

    expect(text).toContain('HONOURED');
    expect(text).toContain('41 km/h');
    expect(text).toContain('felt 1/2');
    expect(text).toContain('Alternation');
  });

  it('names the thresholds the figures were judged against', () => {
    const text = formatProbeReport(analyseProbeTrace([]));

    expect(text).toContain(`${CW_NOISE_WATTS} W`);
    expect(text).toContain(`${CADENCE_MATCH_RPM} rpm`);
  });
});

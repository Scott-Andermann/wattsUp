import { analyseProbeTrace } from '@/probe/analysis';
import { formatProbeReport, parseTraceJsonl, toTraceJsonl } from '@/probe/trace';
import {
  ack,
  felt,
  sample,
  sim,
  write,
} from '@/probe/testing/helpers';

describe('probe trace serialisation', () => {
  const events = [
    write(0, 0, 'warmup', sim(0)),
    ack(30, 0, 30),
    sample(1000, { watts: 200, cadenceRpm: 90, speedKph: 38 }),
    write(2000, 1, 'release', sim(0)),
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
  const sample = {
    cells: [
      {
        deltaPct: 0.5,
        direction: 'plus' as const,
        on: { felt: 2, maybe: 0, nothing: 0, unrated: 0 },
        off: { felt: 1, maybe: 1, nothing: 0, unrated: 0 },
        medianFeltLatencyOnMs: 1800,
        medianFeltLatencyOffMs: 2100,
      },
    ],
    sham: {
      trials: 3,
      falsePositives: 0,
      rate: 0,
      voidsSubjective: false,
    },
    recommendedDeadBandPct: 0.5,
    recommendedNote:
      'Lowest clear on-leg rung is 0.5%; write when |Δg| ≥ 0.5%.',
    lostWriteSeqs: [],
  };

  it('leads with the recommended dead-band and lists cells', () => {
    const text = formatProbeReport(sample);

    expect(text).toMatch(/dead-band/i);
    expect(text).toMatch(/0\.5%/);
    expect(text).toMatch(/sham/i);
    expect(text).toMatch(/\+0\.5%/);
  });

  it('says what was not measured rather than staying silent', () => {
    const text = formatProbeReport(analyseProbeTrace([]));

    expect(text).toContain('not measured');
  });

  it('says so when no write was lost', () => {
    expect(formatProbeReport(sample)).toContain('Lost writes: none');
  });

  it('names the writes that were lost', () => {
    expect(formatProbeReport({ ...sample, lostWriteSeqs: [3, 7] })).toContain(
      'Lost writes: 3, 7',
    );
  });
});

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
  it('leads with the #24 perceptibility header and stub note', () => {
    const text = formatProbeReport(analyseProbeTrace([]));

    expect(text.toLowerCase()).toMatch(/#24|perceptibility/);
    expect(text).toContain('not measured');
  });
});

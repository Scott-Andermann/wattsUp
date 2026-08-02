import { formatProbeReport, parseTraceJsonl, toTraceJsonl } from '@/probe/trace';
import { ack, sim, write } from '@/probe/testing/helpers';
import type { ProbeEvent } from '@/probe/types';

describe('toTraceJsonl / parseTraceJsonl', () => {
  it('round trips every event', () => {
    const events: ProbeEvent[] = [
      { t: 0, kind: 'run', startedAtIso: '2026-08-02T00:00:00.000Z', trainerName: 'KICKR CORE', riderMassKg: 75 },
      write(10, 0, 'warmup', sim(0)),
      ack(130, 0, 120),
    ];

    expect(parseTraceJsonl(toTraceJsonl(events))).toEqual(events);
  });

  it('drops a torn final line and keeps everything before it', () => {
    const good = toTraceJsonl([write(10, 0, 'warmup', sim(0))]);

    expect(parseTraceJsonl(good + '{"t":20,"kind":"wri')).toHaveLength(1);
  });
});

describe('formatProbeReport', () => {
  it('says so when no write was lost', () => {
    expect(
      formatProbeReport({
        coastDown: null,
        pedalledCw: null,
        lostWriteSeqs: [],
      }),
    ).toContain('Lost writes: none');
  });

  it('names the writes that were lost', () => {
    expect(
      formatProbeReport({
        coastDown: null,
        pedalledCw: null,
        lostWriteSeqs: [3, 7],
      }),
    ).toContain('Lost writes: 3, 7');
  });
});

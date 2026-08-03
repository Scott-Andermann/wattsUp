import { analyseProbeTrace } from '@/probe/analysis';
import { ack, write, writeError } from '@/probe/testing/helpers';
import { sim } from '@/probe/testing/helpers';

describe('analyseProbeTrace — floor stub', () => {
  it('returns an empty report with a not-measured note', () => {
    const report = analyseProbeTrace([
      write(0, 0, 'warmup', sim(0)),
      ack(30, 0, 30),
    ]);

    expect(report.cells).toEqual([]);
    expect(report.sham).toEqual({
      trials: 0,
      falsePositives: 0,
      rate: null,
      voidsSubjective: false,
    });
    expect(report.recommendedDeadBandPct).toBeNull();
    expect(report.recommendedNote).toBe('not measured');
    expect(report.lostWriteSeqs).toEqual([]);
  });

  it('flags writes that came back neither acknowledged nor rejected', () => {
    const events = [
      write(0, 1, 'warmup', sim(0)),
      ack(30, 1, 30),
      write(60, 2, 'warmup', sim(0)),
      write(120, 3, 'release', sim(0)),
      writeError(150, 3, 30, 'Operation Failed'),
    ];

    expect(analyseProbeTrace(events).lostWriteSeqs).toEqual([2]);
  });
});

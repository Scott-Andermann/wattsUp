import { analyseProbeTrace } from '@/probe/analysis';
import { ack, sim, write, writeError } from '@/probe/testing/helpers';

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

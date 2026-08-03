import { analyseProbeTrace } from '@/probe/analysis';
import { ack, felt, rating, write, writeError } from '@/probe/testing/helpers';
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

describe('analyseProbeTrace — grade step cells', () => {
  it('counts on-leg ratings per delta and direction', () => {
    const trialPlus = {
      kind: 'grade' as const,
      deltaPct: 0.5,
      direction: 'plus' as const,
      leg: 'on' as const,
    };
    const events = [
      write(0, 0, 'warmup', sim(0)),
      write(1000, 1, 'gradeStep', sim(0.5), trialPlus),
      felt(1500, 1),
      rating(2000, 1, 'felt'),
      write(9000, 2, 'gradeStep', sim(0), {
        kind: 'grade',
        deltaPct: 0.5,
        direction: 'plus',
        leg: 'off',
      }),
      rating(9500, 2, 'maybe'),
    ];

    const cell = analyseProbeTrace(events).cells.find(
      (c) => c.deltaPct === 0.5 && c.direction === 'plus',
    )!;
    expect(cell.on).toEqual({ felt: 1, maybe: 0, nothing: 0, unrated: 0 });
    expect(cell.off).toEqual({ felt: 0, maybe: 1, nothing: 0, unrated: 0 });
    expect(cell.medianFeltLatencyOnMs).toBe(500);
  });
});

describe('analyseProbeTrace — sham', () => {
  it('voids subjective when more than half the shams are felt or maybe', () => {
    const sham = { kind: 'sham' as const };
    const events = [
      write(0, 1, 'sham', sim(0, 0.26), sham),
      rating(500, 1, 'felt'),
      write(8000, 2, 'sham', sim(0, 0.26), sham),
      rating(8500, 2, 'maybe'),
      write(16000, 3, 'sham', sim(0, 0.26), sham),
      rating(16500, 3, 'nothing'),
    ];
    const report = analyseProbeTrace(events);
    expect(report.sham).toEqual({
      trials: 3,
      falsePositives: 2,
      rate: 2 / 3,
      voidsSubjective: true,
    });
    expect(report.recommendedDeadBandPct).toBeNull();
    expect(report.recommendedNote.toLowerCase()).toMatch(/void/);
  });
});

describe('analyseProbeTrace — dead-band recommendation', () => {
  it('recommends the lowest clear on-leg delta when sham is clean', () => {
    const sham = { kind: 'sham' as const };
    const on = (
      deltaPct: number,
      direction: 'plus' | 'minus',
    ): {
      kind: 'grade';
      deltaPct: number;
      direction: 'plus' | 'minus';
      leg: 'on';
    } => ({ kind: 'grade', deltaPct, direction, leg: 'on' });

    const events = [
      write(0, 0, 'warmup', sim(0)),
      // 0.5 plus on — clear (2 felt)
      write(1000, 1, 'gradeStep', sim(0.5), on(0.5, 'plus')),
      rating(1100, 1, 'felt'),
      write(2000, 2, 'gradeStep', sim(0.5), on(0.5, 'plus')),
      rating(2100, 2, 'felt'),
      // 0.5 minus on — clear
      write(3000, 3, 'gradeStep', sim(-0.5), on(0.5, 'minus')),
      rating(3100, 3, 'felt'),
      write(4000, 4, 'gradeStep', sim(-0.5), on(0.5, 'minus')),
      rating(4100, 4, 'felt'),
      write(5000, 5, 'sham', sim(0, 0.26), sham),
      rating(5100, 5, 'nothing'),
      write(6000, 6, 'sham', sim(0, 0.26), sham),
      rating(6100, 6, 'nothing'),
      write(7000, 7, 'sham', sim(0, 0.26), sham),
      rating(7100, 7, 'nothing'),
    ];

    const report = analyseProbeTrace(events);
    expect(report.sham.voidsSubjective).toBe(false);
    expect(report.recommendedDeadBandPct).toBe(0.5);
    expect(report.recommendedNote).toMatch(/0\.5/);
  });

  it('recommends delta when only one direction is clear on-leg', () => {
    const on = (
      deltaPct: number,
      direction: 'plus' | 'minus',
    ): {
      kind: 'grade';
      deltaPct: number;
      direction: 'plus' | 'minus';
      leg: 'on';
    } => ({ kind: 'grade', deltaPct, direction, leg: 'on' });

    const events = [
      write(0, 0, 'warmup', sim(0)),
      write(1000, 1, 'gradeStep', sim(0.5), on(0.5, 'plus')),
      rating(1100, 1, 'felt'),
      write(2000, 2, 'gradeStep', sim(0.5), on(0.5, 'plus')),
      rating(2100, 2, 'felt'),
      write(3000, 3, 'gradeStep', sim(-0.5), on(0.5, 'minus')),
      rating(3100, 3, 'maybe'),
      write(4000, 4, 'gradeStep', sim(-0.5), on(0.5, 'minus')),
      rating(4100, 4, 'maybe'),
    ];

    expect(analyseProbeTrace(events).recommendedDeadBandPct).toBe(0.5);
  });
});

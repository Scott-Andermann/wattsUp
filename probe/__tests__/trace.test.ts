import { CONTROL_MIN_RATIO, CW_MIN_RATIO } from '@/probe/analysis';
import { formatProbeReport, parseTraceJsonl, toTraceJsonl } from '@/probe/trace';
import { ack, sim, write } from '@/probe/testing/helpers';
import type { ProbeEvent, ProbeReport } from '@/probe/types';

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

const EMPTY: ProbeReport = {
  coastDown: null,
  pedalledCw: null,
  lostWriteSeqs: [],
};

const HONOURED: ProbeReport = {
  ...EMPTY,
  coastDown: {
    band: { fromKph: 38.4, toKph: 22.1 },
    coasts: [
      {
        condition: 'openCw',
        gradePct: 0,
        cw: 0.4,
        fromMs: 11_000,
        toMs: 32_000,
        peakSpeedKph: 40.2,
        troughSpeedKph: 21.8,
        bandSecs: 11.4,
        decayPerM: 0.0061,
        fitResidual: 4e-7,
      },
      {
        condition: 'draftCw',
        gradePct: 0,
        cw: 0.26,
        fromMs: 71_000,
        toMs: 104_000,
        peakSpeedKph: 39.8,
        troughSpeedKph: 21.4,
        bandSecs: 17.2,
        decayPerM: 0.004,
        fitResidual: 5e-7,
      },
    ],
    meanBandSecs: { openCw: 11.4, draftCw: 17.2, gradeControl: 4.1 },
    meanDecayPerM: { openCw: 0.0061, draftCw: 0.004, gradeControl: 0.019 },
    bins: [
      {
        speedKph: 40,
        byCondition: { openCw: 1.2, draftCw: 0.78, gradeControl: 4.4 },
      },
      {
        speedKph: 20,
        byCondition: { openCw: 0.3, draftCw: 0.2, gradeControl: null },
      },
    ],
    decayRatio: 1.525,
    commandedRatio: 1.538,
    controlRatio: 3.11,
    verdict: 'honoured',
  },
};

describe('formatProbeReport', () => {
  it('leads with the verdict', () => {
    expect(formatProbeReport(HONOURED).split('\n')[0]).toContain('HONOURED');
  });

  it('says a void verdict is not a negative answer, so nobody resolves the design on it', () => {
    const text = formatProbeReport({
      ...HONOURED,
      coastDown: { ...HONOURED.coastDown!, verdict: 'void', controlRatio: 1.02 },
    });

    expect(text).toContain('VOID');
    expect(text.toLowerCase()).toContain('not a negative answer');
  });

  it('prints the decay ratio against the commanded ratio, which is the load-bearing comparison', () => {
    const text = formatProbeReport(HONOURED);

    expect(text).toContain('1.525');
    expect(text).toContain('1.538');
  });

  it('prints the band and each coast that crossed it', () => {
    const text = formatProbeReport(HONOURED);

    expect(text).toContain('38.4');
    expect(text).toContain('11.4');
    expect(text).toContain('17.2');
  });

  it('prints the per-speed deceleration table', () => {
    const text = formatProbeReport(HONOURED);

    expect(text).toContain('40 km/h');
    expect(text).toContain('20 km/h');
  });

  it('reports the fit residual, because it says whether speed is model-derived', () => {
    expect(formatProbeReport(HONOURED).toLowerCase()).toContain('residual');
  });

  it('names the thresholds it judged against, so a later run is comparable', () => {
    const text = formatProbeReport(HONOURED);

    expect(text).toContain(String(CONTROL_MIN_RATIO));
    expect(text).toContain(String(CW_MIN_RATIO));
  });

  it('says what was not measured rather than staying silent', () => {
    const text = formatProbeReport(EMPTY);

    expect(text).toContain('not measured');
  });

  it('says so when no write was lost', () => {
    expect(formatProbeReport(EMPTY)).toContain('Lost writes: none');
  });

  it('names the writes that were lost', () => {
    expect(formatProbeReport({ ...EMPTY, lostWriteSeqs: [3, 7] })).toContain(
      'Lost writes: 3, 7',
    );
  });
});

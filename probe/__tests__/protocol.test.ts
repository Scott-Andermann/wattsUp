import {
  DEFAULT_PROBE_CONFIG,
  buildProbeProtocol,
  probeDurationMs,
} from '@/probe/protocol';
import type { ProbePhaseId, ProbeStep } from '@/probe/types';

function stepsIn(steps: ProbeStep[], phase: ProbePhaseId): ProbeStep[] {
  return steps.filter((s) => s.phase === phase);
}

describe('buildProbeProtocol', () => {
  it('schedules every step in non-decreasing time order', () => {
    const steps = buildProbeProtocol();

    const times = steps.map((s) => s.atMs);
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  it('runs the six measurement phases in order, then releases', () => {
    const steps = buildProbeProtocol();

    const order: ProbePhaseId[] = [];
    for (const step of steps) {
      if (order[order.length - 1] !== step.phase) order.push(step.phase);
    }

    expect(order).toEqual([
      'warmup',
      'gradeLatency',
      'gradeSpike',
      'cwProbe',
      'alternation',
      'writeRate',
      'release',
    ]);
  });

  it('ends flat, with the trainer handed back a baseline cw', () => {
    const steps = buildProbeProtocol();

    const last = steps[steps.length - 1]!;
    expect(last.phase).toBe('release');
    expect(last.params.gradePct).toBe(0);
    expect(last.params.cw).toBe(DEFAULT_PROBE_CONFIG.baselineCw);
  });

  it('alternates the grade latency phase between baseline and step grade', () => {
    const { baselineGradePct, stepGradePct } = DEFAULT_PROBE_CONFIG;

    const grades = stepsIn(buildProbeProtocol(), 'gradeLatency').map(
      (s) => s.params.gradePct,
    );

    expect(grades.length).toBeGreaterThanOrEqual(8);
    expect(grades[0]).toBe(stepGradePct);
    grades.forEach((grade, i) => {
      expect(grade).toBe(i % 2 === 0 ? stepGradePct : baselineGradePct);
    });
  });

  it('asks the rider to time every grade latency transition', () => {
    const steps = stepsIn(buildProbeProtocol(), 'gradeLatency');

    expect(steps.every((s) => s.ask === 'felt')).toBe(true);
  });

  it('asks for a deceleration rating on each spike but not on its release', () => {
    const { spikeGradePct } = DEFAULT_PROBE_CONFIG;

    const steps = stepsIn(buildProbeProtocol(), 'gradeSpike');

    const spikes = steps.filter((s) => s.params.gradePct === spikeGradePct);
    expect(spikes).toHaveLength(DEFAULT_PROBE_CONFIG.spikeRepeats);
    expect(spikes.every((s) => s.ask === 'feltAndRate')).toBe(true);
    expect(
      steps
        .filter((s) => s.params.gradePct !== spikeGradePct)
        .every((s) => s.ask === undefined),
    ).toBe(true);
  });

  it('holds grade constant across the cw probe so only cw moves', () => {
    const steps = stepsIn(buildProbeProtocol(), 'cwProbe');
    const { baselineCw, draftCw } = DEFAULT_PROBE_CONFIG;

    const grades = new Set(steps.map((s) => s.params.gradePct));
    expect(grades.size).toBe(1);

    const cws = steps.map((s) => s.params.cw);
    expect(new Set(cws)).toEqual(new Set([baselineCw, draftCw]));
    cws.forEach((cw, i) => {
      expect(cw).toBe(i % 2 === 0 ? baselineCw : draftCw);
    });
  });

  it('spaces write rate rungs at the configured intervals', () => {
    const steps = stepsIn(buildProbeProtocol(), 'writeRate');

    for (const intervalMs of DEFAULT_PROBE_CONFIG.writeRateRungsMs) {
      const rung = steps.filter((s) => s.rungMs === intervalMs);
      expect(rung).toHaveLength(DEFAULT_PROBE_CONFIG.writesPerRung);
      for (let i = 1; i < rung.length; i++) {
        expect(rung[i]!.atMs - rung[i - 1]!.atMs).toBe(intervalMs);
      }
    }
  });

  it('never repeats a payload back to back, so a dropped write cannot hide behind duplicate suppression', () => {
    const steps = buildProbeProtocol();

    for (let i = 1; i < steps.length; i++) {
      expect(steps[i]!.params).not.toEqual(steps[i - 1]!.params);
    }
  });

  it('never schedules two writes at the same instant', () => {
    const times = buildProbeProtocol().map((s) => s.atMs);

    expect(new Set(times).size).toBe(times.length);
  });

  it('settles after the last spike release before the cw probe starts', () => {
    const steps = buildProbeProtocol();

    const lastSpike = stepsIn(steps, 'gradeSpike').at(-1)!;
    const firstCw = stepsIn(steps, 'cwProbe')[0]!;
    expect(firstCw.atMs - lastSpike.atMs).toBe(
      DEFAULT_PROBE_CONFIG.spikeSettleMs,
    );
  });

  it('gives every step a cue for the rider', () => {
    expect(buildProbeProtocol().every((s) => s.cue.length > 0)).toBe(true);
  });

  it('reports a duration that outlasts the final step', () => {
    const steps = buildProbeProtocol();

    expect(probeDurationMs()).toBeGreaterThan(steps[steps.length - 1]!.atMs);
  });
});

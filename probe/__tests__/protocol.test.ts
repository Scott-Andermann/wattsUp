import {
  DEFAULT_PROBE_CONFIG,
  buildProbeProtocol,
  probeDurationMs,
} from '@/probe/protocol';

describe('buildProbeProtocol', () => {
  it('schedules every step in non-decreasing time order', () => {
    const times = buildProbeProtocol().map((s) => s.atMs);

    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  it('warms up, then releases', () => {
    const phases = buildProbeProtocol().map((s) => s.phase);

    expect(phases).toEqual(['warmup', 'release']);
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

  it('gives every step a cue for the rider', () => {
    expect(buildProbeProtocol().every((s) => s.cue.length > 0)).toBe(true);
  });

  it('reports a duration that outlasts the final step', () => {
    const steps = buildProbeProtocol();

    expect(probeDurationMs()).toBe(
      steps[steps.length - 1]!.atMs + DEFAULT_PROBE_CONFIG.tailMs,
    );
  });
});

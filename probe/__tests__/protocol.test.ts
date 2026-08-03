import {
  DEFAULT_PROBE_CONFIG,
  buildProbeProtocol,
  probeDurationMs,
} from '@/probe/protocol';
import { setSimulationParameters } from '@/services/ble/ftmsControl';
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

  it('runs warmup then release', () => {
    const steps = buildProbeProtocol();

    const order: ProbePhaseId[] = [];
    for (const step of steps) {
      if (order[order.length - 1] !== step.phase) order.push(step.phase);
    }

    expect(order).toEqual(['warmup', 'release']);
  });

  it('ends flat, with the trainer handed back a baseline cw', () => {
    const steps = buildProbeProtocol();

    const last = steps[steps.length - 1]!;
    expect(last.phase).toBe('release');
    expect(last.params.gradePct).toBe(0);
    expect(last.params.cw).toBe(DEFAULT_PROBE_CONFIG.baselineCw);
  });

  it('never repeats a payload back to back, so a dropped write cannot hide behind duplicate suppression', () => {
    const steps = buildProbeProtocol();
    const payloads = steps.map((s) => setSimulationParameters(s.params));

    for (let i = 1; i < payloads.length; i++) {
      expect(payloads[i]).not.toEqual(payloads[i - 1]);
    }
  });

  it('reports a duration that outlasts the final step', () => {
    const steps = buildProbeProtocol();

    expect(probeDurationMs()).toBeGreaterThan(steps[steps.length - 1]!.atMs);
  });

  it('gives every step a cue for the rider', () => {
    expect(buildProbeProtocol().every((s) => s.cue.length > 0)).toBe(true);
  });

  it('holds warmup at baseline grade and cw', () => {
    const [warmup] = stepsIn(buildProbeProtocol(), 'warmup');

    expect(warmup!.params.gradePct).toBe(DEFAULT_PROBE_CONFIG.baselineGradePct);
    expect(warmup!.params.cw).toBe(DEFAULT_PROBE_CONFIG.baselineCw);
  });
});

import {
  DEFAULT_PROBE_CONFIG,
  buildProbeProtocol,
  probeDurationMs,
} from '@/probe/protocol';
import type { ProbePhaseId, ProbeStep } from '@/probe/types';

function stepsIn(steps: ProbeStep[], phase: ProbePhaseId): ProbeStep[] {
  return steps.filter((s) => s.phase === phase);
}

function payloadKey(step: ProbeStep): string {
  const p = step.params;
  return `${p.gradePct}|${p.cw}|${p.crr}|${p.windSpeedMps}`;
}

describe('buildProbeProtocol', () => {
  it('schedules every step in non-decreasing time order', () => {
    const times = buildProbeProtocol().map((s) => s.atMs);
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  it('runs warmup, three grade blocks with shams between, then release', () => {
    const order: ProbePhaseId[] = [];
    for (const step of buildProbeProtocol()) {
      if (order[order.length - 1] !== step.phase) order.push(step.phase);
    }
    expect(order).toEqual([
      'warmup',
      'gradeStep',
      'sham',
      'gradeStep',
      'sham',
      'gradeStep',
      'sham',
      'release',
    ]);
  });

  it('uses ascending delta blocks 0.5, 0.75, 1.0', () => {
    const deltas = stepsIn(buildProbeProtocol(), 'gradeStep').flatMap((s) => {
      const trial = s.trial;
      if (trial?.kind === 'grade' && trial.leg === 'on') {
        return [trial.deltaPct];
      }
      return [];
    });
    // 2 plus + 2 minus ons per block × 3 blocks
    expect(deltas).toEqual([
      0.5, 0.5, 0.5, 0.5, 0.75, 0.75, 0.75, 0.75, 1.0, 1.0, 1.0, 1.0,
    ]);
  });

  it('alternates plus/minus pairs within a block, starting with plus', () => {
    const firstBlockOns = stepsIn(buildProbeProtocol(), 'gradeStep').flatMap(
      (s) => {
        const trial = s.trial;
        if (
          trial?.kind === 'grade' &&
          trial.leg === 'on' &&
          trial.deltaPct === 0.5
        ) {
          return [trial.direction];
        }
        return [];
      },
    );
    expect(firstBlockOns).toEqual(['plus', 'minus', 'plus', 'minus']);
  });

  it('asks feltAndRate on every gradeStep and sham write', () => {
    const measured = buildProbeProtocol().filter(
      (s) => s.phase === 'gradeStep' || s.phase === 'sham',
    );
    expect(measured.length).toBeGreaterThan(0);
    expect(measured.every((s) => s.ask === 'feltAndRate')).toBe(true);
  });

  it('writes three sham trials at grade 0 with shamCw', () => {
    const shams = stepsIn(buildProbeProtocol(), 'sham');
    expect(shams).toHaveLength(3);
    expect(shams.every((s) => s.params.gradePct === 0)).toBe(true);
    expect(shams.every((s) => s.trial?.kind === 'sham')).toBe(true);
    expect(
      shams.every((s) => s.params.cw === DEFAULT_PROBE_CONFIG.shamCw),
    ).toBe(true);
  });

  it('never repeats a byte-identical payload back-to-back', () => {
    const steps = buildProbeProtocol();
    for (let i = 1; i < steps.length; i++) {
      expect(payloadKey(steps[i]!)).not.toBe(payloadKey(steps[i - 1]!));
    }
  });

  it('ends flat at baseline cw', () => {
    const last = buildProbeProtocol().at(-1)!;
    expect(last.phase).toBe('release');
    expect(last.params.gradePct).toBe(0);
    expect(last.params.cw).toBe(DEFAULT_PROBE_CONFIG.baselineCw);
  });

  it('fits under a 12 minute ceiling including tail', () => {
    expect(probeDurationMs()).toBeLessThanOrEqual(12 * 60_000);
  });
});

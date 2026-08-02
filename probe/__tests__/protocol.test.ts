import {
  DEFAULT_PROBE_CONFIG,
  buildProbeProtocol,
  probeDurationMs,
} from '@/probe/protocol';
import type { CoastCondition, ProbePhaseId, ProbeStep } from '@/probe/types';

function stepsIn(steps: ProbeStep[], phase: ProbePhaseId): ProbeStep[] {
  return steps.filter((s) => s.phase === phase);
}

/** The steps that put a condition in force — not the spin-ups, not the stop cues. */
function conditionWrites(steps: ProbeStep[]): ProbeStep[] {
  return steps.filter((s) => s.condition !== undefined && s.params !== null);
}

describe('buildProbeProtocol', () => {
  it('schedules every step in non-decreasing time order', () => {
    const times = buildProbeProtocol().map((s) => s.atMs);

    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  it('runs warmup, the coasts, the pedalled fallback, then releases', () => {
    const order: ProbePhaseId[] = [];
    for (const step of buildProbeProtocol()) {
      if (order[order.length - 1] !== step.phase) order.push(step.phase);
    }

    expect(order).toEqual(['warmup', 'coastDown', 'pedalledCw', 'release']);
  });

  it('runs the coast conditions in the configured counterbalanced order', () => {
    const conditions = conditionWrites(buildProbeProtocol()).map(
      (s) => s.condition,
    );

    expect(conditions).toEqual(DEFAULT_PROBE_CONFIG.coastOrder);
  });

  it('counterbalances the coast order as a palindrome, so a linear drift cancels', () => {
    const { coastOrder } = DEFAULT_PROBE_CONFIG;

    expect(coastOrder).toEqual([...coastOrder].reverse());
  });

  it('rides each coast condition the same number of times', () => {
    const counts = new Map<CoastCondition, number>();
    for (const c of DEFAULT_PROBE_CONFIG.coastOrder) {
      counts.set(c, (counts.get(c) ?? 0) + 1);
    }

    expect([...counts.values()]).toEqual([2, 2, 2]);
  });

  it('writes the sheltered cw on the draft legs and the open cw on the others', () => {
    const { openCw, draftCw, flatGradePct, controlGradePct } =
      DEFAULT_PROBE_CONFIG;

    for (const step of conditionWrites(buildProbeProtocol())) {
      if (step.condition === 'draftCw') {
        expect(step.params).toEqual(
          expect.objectContaining({ cw: draftCw, gradePct: flatGradePct }),
        );
      } else if (step.condition === 'openCw') {
        expect(step.params).toEqual(
          expect.objectContaining({ cw: openCw, gradePct: flatGradePct }),
        );
      } else {
        expect(step.params).toEqual(
          expect.objectContaining({ cw: openCw, gradePct: controlGradePct }),
        );
      }
    }
  });

  it('separates the cw legs by cw alone, so grade cannot explain a difference', () => {
    const flat = conditionWrites(buildProbeProtocol()).filter(
      (s) => s.condition !== 'gradeControl',
    );

    expect(new Set(flat.map((s) => s.params!.gradePct)).size).toBe(1);
  });

  it('separates the control leg by grade alone, so cw cannot explain a difference', () => {
    const { openCw } = DEFAULT_PROBE_CONFIG;
    const control = conditionWrites(buildProbeProtocol()).filter(
      (s) => s.condition === 'gradeControl',
    );

    expect(control.every((s) => s.params!.cw === openCw)).toBe(true);
  });

  it('enters every coast from the same spin-up resistance', () => {
    const { spinUpCw, flatGradePct } = DEFAULT_PROBE_CONFIG;
    const spinUps = stepsIn(buildProbeProtocol(), 'coastDown').filter(
      (s) => s.condition === undefined,
    );

    expect(spinUps).toHaveLength(DEFAULT_PROBE_CONFIG.coastOrder.length);
    expect(
      spinUps.every(
        (s) => s.params!.cw === spinUpCw && s.params!.gradePct === flatGradePct,
      ),
    ).toBe(true);
  });

  it('cues the stop without a write, so the condition stays in force through the coast', () => {
    const stops = stepsIn(buildProbeProtocol(), 'coastDown').filter(
      (s) => s.params === null,
    );

    expect(stops).toHaveLength(DEFAULT_PROBE_CONFIG.coastOrder.length);
    expect(stops.map((s) => s.condition)).toEqual(
      DEFAULT_PROBE_CONFIG.coastOrder,
    );
  });

  it('lets the condition write land before the rider is told to stop', () => {
    const { armMs } = DEFAULT_PROBE_CONFIG;
    const coast = stepsIn(buildProbeProtocol(), 'coastDown');

    for (let i = 1; i < coast.length; i++) {
      if (coast[i]!.params === null) {
        expect(coast[i]!.atMs - coast[i - 1]!.atMs).toBe(armMs);
      }
    }
  });

  it('gives the slow draft coast longer to decay than the control coast', () => {
    const { coastMs, controlCoastMs } = DEFAULT_PROBE_CONFIG;
    const steps = buildProbeProtocol();

    steps.forEach((step, i) => {
      if (step.phase !== 'coastDown' || step.params !== null) return;
      expect(steps[i + 1]!.atMs - step.atMs).toBe(
        step.condition === 'gradeControl' ? controlCoastMs : coastMs,
      );
    });
    expect(controlCoastMs).toBeLessThan(coastMs);
  });

  it('holds the pedalled fallback symmetrically about its centre', () => {
    const { pedalledHoldMs, openCw, draftCw } = DEFAULT_PROBE_CONFIG;
    const steps = buildProbeProtocol();
    const pedalled = stepsIn(steps, 'pedalledCw').filter(
      (s) => s.ask === 'felt',
    );

    // open, draft (double length), open — a palindrome in time as well as in cw.
    expect(pedalled.map((s) => s.params!.cw)).toEqual([openCw, draftCw, openCw]);
    const spans = pedalled.map(
      (s, i) =>
        (pedalled[i + 1]?.atMs ??
          steps[steps.length - 1]!.atMs) - s.atMs,
    );
    expect(spans).toEqual([
      pedalledHoldMs,
      pedalledHoldMs * 2,
      pedalledHoldMs,
    ]);
  });

  it('asks the rider whether every pedalled cw step was perceptible', () => {
    const asked = stepsIn(buildProbeProtocol(), 'pedalledCw').filter(
      (s) => s.ask === 'felt',
    );

    expect(asked).toHaveLength(3);
  });

  it('ends on a cue-only release, leaving the flatten to the session teardown', () => {
    const last = buildProbeProtocol().at(-1)!;

    expect(last.phase).toBe('release');
    expect(last.params).toBeNull();
  });

  it('never repeats a payload back to back, so a dropped write cannot hide behind duplicate suppression', () => {
    const written = buildProbeProtocol().filter((s) => s.params !== null);

    for (let i = 1; i < written.length; i++) {
      expect(written[i]!.params).not.toEqual(written[i - 1]!.params);
    }
  });

  it('never writes a cw a trainer would reject or read as invalid', () => {
    for (const step of buildProbeProtocol()) {
      if (step.params === null) continue;
      expect(step.params.cw).toBeGreaterThan(0);
      expect(step.params.cw).toBeLessThanOrEqual(1.86);
    }
  });

  it('never schedules two steps at the same instant', () => {
    const times = buildProbeProtocol().map((s) => s.atMs);

    expect(new Set(times).size).toBe(times.length);
  });

  it('gives every step a cue for the rider', () => {
    expect(buildProbeProtocol().every((s) => s.cue.length > 0)).toBe(true);
  });

  it('runs for about ten minutes', () => {
    expect(probeDurationMs()).toBeGreaterThan(9 * 60_000);
    expect(probeDurationMs()).toBeLessThan(11 * 60_000);
  });
});

# Draft-Grade Perceptibility Probe Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Retarget the throwaway `probe/` harness to measure perceptibility of ±0.5 / ±0.75 / ±1.0 % grade steps at ~40 km/h (with sham catches), per [issue #24](https://github.com/Scott-Andermann/wattsUp/issues/24).

**Architecture:** Keep `probe/` self-contained and deletable. Pure half (`protocol.ts` builds the blocked ladder, `analysis.ts` turns a trace into a ladder report, `trace.ts` formats the pasteable summary) is tested; BLE half (`ProbeSession.ts`, `useProbeSession.ts`) is not. Do not build a second harness — replace the #6 script in place.

**Tech Stack:** TypeScript, React Native / Expo, `react-native-ble-plx`, Jest.

**Spec:** `docs/superpowers/specs/2026-08-02-draft-grade-perceptibility-probe-design.md` — read it first.

## Global Constraints

- **`probe/` is throwaway.** Nothing here may be imported by `app/` (except `app/dev/ftmsProbe.tsx`), `game/`, `hooks/`, `services/`, or `components/`. Do not move any of it into the layer table.
- **`probe/` may import from `services/ble/` and `game/coursePhysics`** for the payload encoder and sim constants. Do not modify either for this ticket.
- **Never mutate `game/`, `services/` (except no changes), `hooks/`, or `components/`.** Hybrid draft implementation is out of scope.
- **Test files:** `probe/__tests__/<module>.test.ts` (dot, matching existing probe convention).
- **Every written control-point payload must differ from the one immediately before it.** Keep a test for this.
- **`cw` values written must never be `0xFF` (2.55) and never exceed 1.86.**
- Commands: `npx jest probe/__tests__/<file>.test.ts`, then `npm test` and `npm run typecheck` before claiming a task done.
- **Do not claim the rig works from a green test run.** Only a ride proves it. Say so in README and commit messages.

---

### Task 1: Retarget types and strip to warmup / release floor

Replace #6 phase/report/rating types with #24 shapes, leave a compiling protocol that only warms up and releases, and make tests/UI compile against the new rating union. Build the ladder onto this floor in later tasks.

**Files:**
- Modify: `probe/types.ts`
- Modify: `probe/protocol.ts`
- Modify: `probe/analysis.ts`
- Modify: `probe/trace.ts`
- Modify: `probe/ProbeSession.ts`
- Modify: `probe/useProbeSession.ts`
- Modify: `probe/testing/helpers.ts`
- Modify: `app/dev/ftmsProbe.tsx`
- Test: `probe/__tests__/protocol.test.ts`, `probe/__tests__/analysis.test.ts`, `probe/__tests__/trace.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `ProbePhaseId = 'warmup' | 'gradeStep' | 'sham' | 'release'`; `PerceptibilityRating`; `StepTrial`; `ProbeAsk = 'feltAndRate'` only (or keep `'felt'` unused — prefer single `'feltAndRate'`); stub `ProbeReport` with empty `cells` / sham fields / `lostWriteSeqs`.

- [ ] **Step 1: Replace `probe/types.ts`**

Update the file header to cite #24. Replace phase, ask, rating, step, event, and report types:

```ts
export type ProbePhaseId = 'warmup' | 'gradeStep' | 'sham' | 'release';

/** FELT IT on onset, then rate perceptibility. */
export type ProbeAsk = 'feltAndRate';

export type PerceptibilityRating = 'felt' | 'maybe' | 'nothing';

/**
 * Tags a measured write so analysis does not infer cells from grade alone
 * (returns to baseline are grade 0; shams are also grade 0).
 */
export type StepTrial =
  | {
      kind: 'grade';
      deltaPct: number;
      direction: 'plus' | 'minus';
      /** Away from baseline, or return to 0. */
      leg: 'on' | 'off';
    }
  | { kind: 'sham' };

export interface ProbeStep {
  atMs: number;
  phase: ProbePhaseId;
  params: SimulationParameters;
  cue: string;
  ask?: ProbeAsk;
  trial?: StepTrial;
}

export type ProbeEvent =
  | {
      t: number;
      kind: 'run';
      startedAtIso: string;
      trainerName: string;
      riderMassKg: number;
    }
  | { t: number; kind: 'phase'; phase: ProbePhaseId }
  | {
      t: number;
      kind: 'write';
      seq: number;
      phase: ProbePhaseId;
      params: SimulationParameters;
      payload: number[];
      trial?: StepTrial;
    }
  | { t: number; kind: 'writeAck'; seq: number; roundTripMs: number }
  | {
      t: number;
      kind: 'writeError';
      seq: number;
      roundTripMs: number;
      message: string;
    }
  | { t: number; kind: 'indication'; payload: number[] }
  | { t: number; kind: 'status'; payload: number[] }
  | {
      t: number;
      kind: 'sample';
      watts?: number;
      cadenceRpm?: number;
      speedKph?: number;
    }
  | { t: number; kind: 'felt'; seq: number }
  | { t: number; kind: 'rating'; seq: number; value: PerceptibilityRating }
  | { t: number; kind: 'note'; text: string };

export interface LatencyStats {
  count: number;
  medianMs: number;
  minMs: number;
  maxMs: number;
  spreadMs: number;
}

export interface GradeStepCell {
  deltaPct: number;
  direction: 'plus' | 'minus';
  /** Ratings on the `on` leg (step onto ±Δg). */
  on: { felt: number; maybe: number; nothing: number; unrated: number };
  /** Ratings on the return to baseline. */
  off: { felt: number; maybe: number; nothing: number; unrated: number };
  /** Write → FELT IT for `on` legs rated `felt`. */
  medianFeltLatencyOnMs: number | null;
  medianFeltLatencyOffMs: number | null;
}

export interface ShamSummary {
  trials: number;
  /** Rated `felt` or `maybe`. */
  falsePositives: number;
  /** falsePositives / trials, or null if trials === 0. */
  rate: number | null;
  /** True when rate !== null && rate > 0.5 — subjective ladder is void. */
  voidsSubjective: boolean;
}

export interface ProbeReport {
  cells: GradeStepCell[];
  sham: ShamSummary;
  /**
   * Recommended hybrid dead-band in grade %, or null when nothing clear /
   * subjective void.
   */
  recommendedDeadBandPct: number | null;
  recommendedNote: string;
  lostWriteSeqs: number[];
}
```

Keep `import type { SimulationParameters } from '@/services/ble/ftmsControl'`.

- [ ] **Step 2: Stub protocol to warmup + release**

Replace `probe/protocol.ts` body (keep the header note about differing payloads; retarget at #24):

```ts
import { SIM_CRR, SIM_CW_KG_PER_M } from '@/game/coursePhysics';

import type { ProbeStep } from './types';

export interface ProbeConfig {
  baselineGradePct: number;
  baselineCw: number;
  shamCw: number;
  crr: number;
  deltaPcts: number[];
  pairsPerDirection: number;
  holdMs: number;
  warmupMs: number;
  tailMs: number;
}

export const DEFAULT_PROBE_CONFIG: ProbeConfig = {
  baselineGradePct: 0,
  baselineCw: SIM_CW_KG_PER_M,
  shamCw: 0.26,
  crr: SIM_CRR,
  deltaPcts: [0.5, 0.75, 1.0],
  pairsPerDirection: 2,
  holdMs: 8_000,
  warmupMs: 90_000,
  tailMs: 5_000,
};

export function buildProbeProtocol(
  config: ProbeConfig = DEFAULT_PROBE_CONFIG,
): ProbeStep[] {
  const sim = (gradePct: number, cw: number) => ({
    windSpeedMps: 0,
    gradePct,
    crr: config.crr,
    cw,
  });

  return [
    {
      atMs: 0,
      phase: 'warmup',
      params: sim(config.baselineGradePct, config.baselineCw),
      cue: 'Spin up to ~40 km/h in a gear you can hold. Nothing measured yet.',
    },
    {
      atMs: config.warmupMs,
      phase: 'release',
      params: sim(0, config.baselineCw),
      cue: 'Done. Spin down.',
    },
  ];
}

export function probeDurationMs(
  config: ProbeConfig = DEFAULT_PROBE_CONFIG,
): number {
  const steps = buildProbeProtocol(config);
  return steps[steps.length - 1]!.atMs + config.tailMs;
}
```

- [ ] **Step 3: Stub analysis + summary**

`analyseProbeTrace` returns empty cells, zero sham, note `"not measured"`, and lost writes from unpaired write seqs (reuse existing lost-write collection if present; otherwise return `lostWriteSeqs: []` for now).

`formatProbeReport` prints a short `#24 perceptibility` header and the stub note.

- [ ] **Step 4: Update helpers, session, UI**

- `helpers.ts`: `SpikeRating` → `PerceptibilityRating`; drop `rungMs` from `write()`; fifth argument is optional `trial?: StepTrial`:

```ts
export function write(
  t: number,
  seq: number,
  phase: ProbePhaseId,
  params: SimulationParameters,
  trial?: StepTrial,
): ProbeEvent {
  return {
    t,
    kind: 'write',
    seq,
    phase,
    params,
    payload: setSimulationParameters(params),
    ...(trial === undefined ? {} : { trial }),
  };
}
```

- `ProbeSession.ts`: `rate(value: PerceptibilityRating)`; when recording a write, copy `step.trial` onto the write event; set `awaitingRating` only when `step.ask === 'feltAndRate'` (remove `gradeSpike` linger).
- `ftmsProbe.tsx`: `RATINGS: PerceptibilityRating[] = ['felt', 'maybe', 'nothing']`; retitle to issue #24 / draft-grade perceptibility; idle copy about ~40 km/h and sub-percent steps (not spikes).

- [ ] **Step 5: Rewrite tests to the floor**

`protocol.test.ts`: non-decreasing times; order `warmup` then `release`; last step flat at baseline cw; consecutive payloads differ.

`analysis.test.ts` / `trace.test.ts`: minimal — empty report / summary contains `#24` or `perceptibility`; keep JSONL round-trip tests that do not depend on old phases.

- [ ] **Step 6: Verify**

Run:

```bash
npx jest probe/__tests__/protocol.test.ts probe/__tests__/analysis.test.ts probe/__tests__/trace.test.ts
npm run typecheck
```

Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add probe/ app/dev/ftmsProbe.tsx
git commit -m "$(cat <<'EOF'
refactor(probe): retarget types for draft-grade perceptibility (#24)

Strip the #6 measurement surface to a warmup/release floor so the
blocked ladder can land without carrying spike/cw/write-rate types.
EOF
)"
```

---

### Task 2: Blocked-ladder protocol

**Files:**
- Modify: `probe/protocol.ts`
- Test: `probe/__tests__/protocol.test.ts`

**Interfaces:**
- Consumes: `ProbeConfig`, `StepTrial`, `ProbeAsk` from Task 1.
- Produces: `buildProbeProtocol` emitting `warmup` → three `gradeStep` blocks (0.5, 0.75, 1.0) each with 2× plus and 2× minus on/off pairs (directions alternating, starting with `plus`) → one `sham` after each block → `release`.

- [ ] **Step 1: Write the failing protocol tests**

Replace `probe/__tests__/protocol.test.ts` with (adapt imports as needed):

```ts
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
    const deltas = stepsIn(buildProbeProtocol(), 'gradeStep')
      .filter((s) => s.trial?.kind === 'grade' && s.trial.leg === 'on')
      .map((s) => (s.trial!.kind === 'grade' ? s.trial.deltaPct : -1));
    // 2 plus + 2 minus ons per block × 3 blocks
    expect(deltas).toEqual([
      0.5, 0.5, 0.5, 0.5, 0.75, 0.75, 0.75, 0.75, 1.0, 1.0, 1.0, 1.0,
    ]);
  });

  it('alternates plus/minus pairs within a block, starting with plus', () => {
    const firstBlockOns = stepsIn(buildProbeProtocol(), 'gradeStep')
      .filter(
        (s) =>
          s.trial?.kind === 'grade' &&
          s.trial.leg === 'on' &&
          s.trial.deltaPct === 0.5,
      )
      .map((s) => (s.trial!.kind === 'grade' ? s.trial.direction : null));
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
```

- [ ] **Step 2: Run tests — expect FAIL**

```bash
npx jest probe/__tests__/protocol.test.ts
```

Expected: FAIL (order still warmup/release only).

- [ ] **Step 3: Implement the ladder in `buildProbeProtocol`**

```ts
export function buildProbeProtocol(
  config: ProbeConfig = DEFAULT_PROBE_CONFIG,
): ProbeStep[] {
  const steps: ProbeStep[] = [];
  let t = 0;

  const sim = (gradePct: number, cw: number) => ({
    windSpeedMps: 0,
    gradePct,
    crr: config.crr,
    cw,
  });

  steps.push({
    atMs: t,
    phase: 'warmup',
    params: sim(config.baselineGradePct, config.baselineCw),
    cue: 'Spin up to ~40 km/h in a gear you can hold. Nothing measured yet.',
  });
  t += config.warmupMs;

  for (const deltaPct of config.deltaPcts) {
    // pairsPerDirection times: plus on/off, then minus on/off, repeated.
    for (let i = 0; i < config.pairsPerDirection; i++) {
      for (const direction of ['plus', 'minus'] as const) {
        const signed = direction === 'plus' ? deltaPct : -deltaPct;
        steps.push({
          atMs: t,
          phase: 'gradeStep',
          params: sim(signed, config.baselineCw),
          cue: `Grade ${signed > 0 ? '+' : ''}${signed}% — tap FELT IT, then rate.`,
          ask: 'feltAndRate',
          trial: { kind: 'grade', deltaPct, direction, leg: 'on' },
        });
        t += config.holdMs;

        steps.push({
          atMs: t,
          phase: 'gradeStep',
          params: sim(config.baselineGradePct, config.baselineCw),
          cue: `Back to ${config.baselineGradePct}% — tap FELT IT, then rate.`,
          ask: 'feltAndRate',
          trial: { kind: 'grade', deltaPct, direction, leg: 'off' },
        });
        t += config.holdMs;
      }
    }

    const shamCw = config.shamCw;
    // Off-leg always leaves grade 0 + baselineCw, so shamCw always differs.
    steps.push({
      atMs: t,
      phase: 'sham',
      params: sim(0, shamCw),
      cue: 'Hold steady — tap FELT IT if anything changes, then rate.',
      ask: 'feltAndRate',
      trial: { kind: 'sham' },
    });
    t += config.holdMs;
  }

  steps.push({
    atMs: t,
    phase: 'release',
    params: sim(0, config.baselineCw),
    cue: 'Done. Spin down.',
  });

  return steps;
}
```

After the last sham (`cw` 0.26 @ grade 0), release at `baselineCw` always differs. No flip logic.

- [ ] **Step 4: Run tests — expect PASS**

```bash
npx jest probe/__tests__/protocol.test.ts
```

- [ ] **Step 5: Commit**

```bash
git add probe/protocol.ts probe/__tests__/protocol.test.ts
git commit -m "$(cat <<'EOF'
feat(probe): blocked ladder protocol for grade perceptibility (#24)

Ascending 0.5/0.75/1.0% ±Δg pairs with sham catches after each block.
EOF
)"
```

---

### Task 3: Ladder analysis

**Files:**
- Modify: `probe/analysis.ts`
- Test: `probe/__tests__/analysis.test.ts`
- Modify: `probe/testing/helpers.ts` (if `write` needs `trial`)

**Interfaces:**
- Consumes: write events with `trial`, `felt`, `rating`.
- Produces: filled `ProbeReport` (`cells`, `sham`, `recommendedDeadBandPct`, `recommendedNote`, `lostWriteSeqs`).

- [ ] **Step 1: Write failing analysis tests**

```ts
import { analyseProbeTrace } from '@/probe/analysis';
import { felt, rating, write } from '@/probe/testing/helpers';
import { sim } from '@/probe/testing/helpers';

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
});

- [ ] **Step 2: Run — expect FAIL**

```bash
npx jest probe/__tests__/analysis.test.ts
```

- [ ] **Step 3: Implement `analyseProbeTrace`**

- Index writes by seq; attach ratings and felt taps by seq.
- For each grade trial write, bucket into `cells[deltaPct][direction].on|off`.
- Sham writes → `ShamSummary`.
- `lostWriteSeqs`: writes with neither ack nor error (same idea as #6).
- `recommendDeadBand(cells, sham)` pure helper in the same file.

Drop all #6 latency/spike/cw/write-rate logic and constants that only served those phases. Keep a small median helper for felt latencies.

- [ ] **Step 4: Run — expect PASS**

```bash
npx jest probe/__tests__/analysis.test.ts
```

- [ ] **Step 5: Commit**

```bash
git add probe/analysis.ts probe/__tests__/analysis.test.ts probe/testing/helpers.ts
git commit -m "$(cat <<'EOF'
feat(probe): analyse grade-step perceptibility ladder (#24)

Per-(Δg, direction) ratings, sham false-positive void, dead-band note.
EOF
)"
```

---

### Task 4: Pasteable summary

**Files:**
- Modify: `probe/trace.ts`
- Test: `probe/__tests__/trace.test.ts`

**Interfaces:**
- Consumes: `ProbeReport` from Task 3.
- Produces: `formatProbeReport(report): string` suitable for Share / issue paste.

- [ ] **Step 1: Failing test**

```ts
import { formatProbeReport } from '@/probe/trace';
import type { ProbeReport } from '@/probe/types';

const sample: ProbeReport = {
  cells: [
    {
      deltaPct: 0.5,
      direction: 'plus',
      on: { felt: 2, maybe: 0, nothing: 0, unrated: 0 },
      off: { felt: 1, maybe: 1, nothing: 0, unrated: 0 },
      medianFeltLatencyOnMs: 1800,
      medianFeltLatencyOffMs: 2100,
    },
  ],
  sham: {
    trials: 3,
    falsePositives: 0,
    rate: 0,
    voidsSubjective: false,
  },
  recommendedDeadBandPct: 0.5,
  recommendedNote: 'Lowest clear on-leg rung is 0.5%; write when |Δg| ≥ 0.5%.',
  lostWriteSeqs: [],
};

it('leads with the recommended dead-band and lists cells', () => {
  const text = formatProbeReport(sample);
  expect(text).toMatch(/dead-band/i);
  expect(text).toMatch(/0\.5%/);
  expect(text).toMatch(/sham/i);
  expect(text).toMatch(/\+0\.5%/);
});
```

- [ ] **Step 2: Run — expect FAIL**

```bash
npx jest probe/__tests__/trace.test.ts
```

- [ ] **Step 3: Rewrite `formatProbeReport`**

Lead with recommended dead-band / note, then sham line, then one line per cell (`±Δg on/off counts`, median felt latencies), then lost writes. Keep `toTraceJsonl` / `parseTraceJsonl` unchanged in behaviour.

- [ ] **Step 4: Run — expect PASS** + keep existing JSONL tests green.

- [ ] **Step 5: Commit**

```bash
git add probe/trace.ts probe/__tests__/trace.test.ts
git commit -m "$(cat <<'EOF'
feat(probe): perceptibility summary for issue paste (#24)
EOF
)"
```

---

### Task 5: Session write tagging + UI copy

**Files:**
- Modify: `probe/ProbeSession.ts` (ensure `trial` copied onto write events — finish if Task 1 left a gap)
- Modify: `app/dev/ftmsProbe.tsx`
- Modify: `probe/README.md`

**Interfaces:**
- Consumes: protocol + analysis + format from prior tasks.
- Produces: rideable #24 screen; README matches the new ride.

- [ ] **Step 1: Session**

In `performStep`, include `trial: step.trial` on the write event when present. Confirm `awaitingRating` has no `gradeSpike` special case. No new unit tests (BLE I/O).

- [ ] **Step 2: UI**

- Kicker/title: Dev · issue #24 / Draft-grade perceptibility.
- Idle blurb: ~6–8 minutes, hold ~40 km/h, rate felt/maybe/nothing; mention shams exist but do **not** explain how to spot them.
- Rating buttons: `felt` / `maybe` / `nothing`.

- [ ] **Step 3: README**

Rewrite `probe/README.md` for #24: adapt existing harness, blocked ladder, sham rule, delete-after-recording pointing at `docs/research/draft-grade-perceptibility.md`, green tests ≠ proven.

- [ ] **Step 4: Verify**

```bash
npm test -- --testPathPattern=probe
npm run typecheck
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add probe/ProbeSession.ts app/dev/ftmsProbe.tsx probe/README.md
git commit -m "$(cat <<'EOF'
docs(probe): wire #24 perceptibility UI and README
EOF
)"
```

---

### Task 6: Research stub + cross-link

**Files:**
- Create: `docs/research/draft-grade-perceptibility.md`
- Modify: `docs/research/software-simulated-draft.md` (open question bullet)

**Interfaces:**
- Produces: empty measured section ready to fill after the ride; link from #22 doc.

- [ ] **Step 1: Write stub**

```markdown
# Draft-grade perceptibility (KICKR CORE)

Research for [issue #24](https://github.com/Scott-Andermann/wattsUp/issues/24). Complements
[`software-simulated-draft.md`](./software-simulated-draft.md) and
[`ftms-trainer-response.md`](./ftms-trainer-response.md).

Confidence labels match the sibling docs.

## Status

**Not yet ridden.** Protocol and analysis live in `probe/` per
`docs/superpowers/specs/2026-08-02-draft-grade-perceptibility-probe-design.md`.

## Settle (to fill after the ride)

- Perceptibility of ±0.5 / ±0.75 / ±1.0 % at ~40 km/h while pedalling.
- Recommended hybrid dead-band (grade % and/or watts).
- Onset usable on ~1.7 s timescale vs mush.
- Sham false-positive rate / whether subjective ladder is void.

## Summary — practical implications

_Pending measurement._
```

- [ ] **Step 2: Update open question in `software-simulated-draft.md`**

Point the perceptibility bullet at #24 and `draft-grade-perceptibility.md` (still **Unknown** until ridden).

- [ ] **Step 3: Commit**

```bash
git add docs/research/draft-grade-perceptibility.md docs/research/software-simulated-draft.md
git commit -m "$(cat <<'EOF'
docs(research): stub draft-grade perceptibility write-up (#24)
EOF
)"
```

---

### Task 7: Full gate (no claim of hardware success)

- [ ] **Step 1: Run**

```bash
npm test
npm run typecheck
npm run lint
```

Expected: all green.

- [ ] **Step 2: Manual checklist (human, not agent)**

1. Dev build on device with paired KICKR CORE (not Simulator, not simulated trainer).
2. Settings → FTMS probe → start; complete the ladder.
3. Paste summary onto #24; fill `docs/research/draft-grade-perceptibility.md`; close #24.

Do **not** mark the implementation plan “hardware verified” from CI alone.

---

## Spec coverage (self-review)

| Spec requirement | Task |
|---|---|
| Adapt existing `probe/`, no second harness | 1–5 |
| Replace whole protocol with blocked ladder | 2 |
| Baseline 0 %, ±0.5/0.75/1.0, both directions | 2 |
| FELT IT + felt/maybe/nothing | 1, 5 |
| Sham via cw nudge, blind UI | 2, 5 |
| Analysis cells + sham void + dead-band | 3 |
| Pasteable summary | 4 |
| Research deliverable path | 6 |
| No hybrid draft implementation | Global constraints |
| Green tests ≠ proven | Global + Task 7 |

## Placeholder / consistency fixes applied while writing

- Sham cw: always `shamCw` (0.26) after a baseline@0 off-leg — payload uniqueness holds without flipping.
- Dead-band lock: `recommendedDeadBandPct` = lowest clear **on-leg** Δg when sham does not void; else null with note.
- Clear on-leg: `felt > maybe + nothing`.
- `StepTrial` on writes so returns/shams stay attributable.

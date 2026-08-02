# `cw` Coast-Down Probe Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the throwaway FTMS probe around a coast-down measurement that determines whether the trainer honours `cw`, per [issue #18](https://github.com/Scott-Andermann/wattsUp/issues/18).

**Architecture:** `probe/` stays a self-contained, deletable directory outside the layer table. The pure half (`protocol.ts` builds a time-ordered script, `analysis.ts` turns a trace into a report, `trace.ts` persists and formats it) is tested; the BLE half (`ProbeSession.ts`, `useProbeSession.ts`) is not, because hardware cannot be usefully faked. The measurement replaces a rider-in-the-loop watts comparison with a coasting flywheel, whose decay curve is compared between `cw` values and against a grade positive control.

**Tech Stack:** TypeScript, React Native / Expo, `react-native-ble-plx`, `expo-file-system`, Jest.

**Spec:** `docs/superpowers/specs/2026-08-02-cw-coast-down-probe-design.md` — read it first. The reasoning behind every threshold and ordering decision below is there.

## Global Constraints

- **`probe/` is throwaway.** Nothing here may be imported by `app/` (except `app/dev/ftmsProbe.tsx`), `game/`, `hooks/`, `services/` or `components/`. Do not move any of it into the layer table. It is deleted once #18 is ridden and recorded.
- **`probe/` may import from `services/ble/` and `game/coursePhysics`** — it already does, for the payload encoder and the sim constants. Do not modify either.
- **Never mutate `game/`, `services/`, `hooks/` or `components/`.** #21 covers the drag-convention question found while specifying this; it is explicitly out of scope.
- **Test file convention in `probe/` is `probe/__tests__/<module>.test.ts`** — a dot, not the hyphen `game/` uses. Follow the local convention.
- **Every written control-point payload must differ from the one immediately before it.** A payload identical to its predecessor may be suppressed by the client or the trainer, and a suppressed write is indistinguishable from a dropped one in the trace. There is a test for this; it must keep passing.
- **`cw` values written must never be `0xFF` (2.55) and never exceed 1.86.** ANT+ FE-C reads 0xFF as "invalid, use default".
- Commands: `npm test`, `npm run typecheck`, `npm run lint`. A single file: `npx jest probe/__tests__/protocol.test.ts`.
- **Do not claim any of this works from a green test run.** The rig is proven only by a ride. Say so in commit messages and in the README.

---

### Task 1: Reduce the probe to warmup and release

Strip the grade half of #6 out of every file at once, leaving a rig that compiles, has green tests, and does nothing but warm up and stop. Everything else is built onto this floor. Doing it as one deletion keeps `npm run typecheck` green at every commit — `ProbePhaseId` is load-bearing across all five modules, so a partial deletion does not compile.

The deleted numbers are already recorded in `docs/research/ftms-trainer-response.md` and issue #6 is closed.

**Files:**
- Modify: `probe/types.ts`
- Modify: `probe/protocol.ts`
- Modify: `probe/analysis.ts`
- Modify: `probe/trace.ts`
- Modify: `probe/ProbeSession.ts`
- Modify: `probe/testing/helpers.ts`
- Modify: `app/dev/ftmsProbe.tsx`
- Test: `probe/__tests__/protocol.test.ts`, `probe/__tests__/analysis.test.ts`, `probe/__tests__/trace.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `ProbePhaseId = 'warmup' | 'release'`, a `ProbeConfig` with only `crr`/`openCw`/`flatGradePct`/`warmupMs`/`tailMs`, `ProbeReport` with only `lostWriteSeqs`.

- [ ] **Step 1: Cut the phase list and the result types**

In `probe/types.ts`, update the file header to cite #18 rather than #6, then replace the phase and result types. Delete `ProbeAsk`, `SpikeRating`, `LatencyStats`, `SpikeResult`, `CwResult`, `AlternationResult`, `WriteRateRung`, and the `felt` / `rating` members of `ProbeEvent`. Also drop `ask` and `rungMs` from `ProbeStep`, and `rungMs` from the `write` event.

```ts
export type ProbePhaseId = 'warmup' | 'release';

/** One scheduled control-point write, `atMs` after the run started. */
export interface ProbeStep {
  atMs: number;
  phase: ProbePhaseId;
  params: SimulationParameters;
  /** Shown to the rider while this step is in force. */
  cue: string;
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
    }
  | { t: number; kind: 'writeAck'; seq: number; roundTripMs: number }
  | {
      t: number;
      kind: 'writeError';
      seq: number;
      roundTripMs: number;
      message: string;
    }
  /** Raw control-point indication (0x2AD9) — response code per FTMS §4.16.4. */
  | { t: number; kind: 'indication'; payload: number[] }
  /** Raw Fitness Machine Status notification (0x2ADA). */
  | { t: number; kind: 'status'; payload: number[] }
  | {
      t: number;
      kind: 'sample';
      watts?: number;
      cadenceRpm?: number;
      speedKph?: number;
    }
  | { t: number; kind: 'note'; text: string };

export interface ProbeReport {
  /** Writes that got neither an ack nor an error. */
  lostWriteSeqs: number[];
}
```

- [ ] **Step 2: Reduce the protocol to two steps**

Replace the whole body of `probe/protocol.ts` below the imports. Keep the file header's explanation of why every payload differs from its predecessor; retarget it at #18.

```ts
export interface ProbeConfig {
  crr: number;
  openCw: number;
  flatGradePct: number;
  warmupMs: number;
  /** Trailing time after the last write, so it lands before teardown. */
  tailMs: number;
}

export const DEFAULT_PROBE_CONFIG: ProbeConfig = {
  crr: SIM_CRR,
  openCw: SIM_CW_KG_PER_M,
  flatGradePct: 0,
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
      params: sim(config.flatGradePct, config.openCw),
      cue: 'Warm up. Nothing is measured yet.',
    },
    {
      atMs: config.warmupMs,
      phase: 'release',
      params: sim(config.flatGradePct, config.openCw + 0.01),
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

The `+ 0.01` on the release payload is a placeholder that only exists so this intermediate state does not violate the no-duplicate-payload rule. Task 2 deletes it by making `release` a cue-only step.

- [ ] **Step 3: Reduce the analyser to lost writes**

Replace the whole of `probe/analysis.ts` with the file below. Every exported constant and helper that served the deleted phases goes with them.

```ts
/**
 * Turns a probe trace into the numbers issue #18 asks for. Pure — a list of
 * events in, a report out — so the figures that decide whether drafting by
 * `cw` is viable can be re-derived from a saved trace at any time.
 */

import type { ProbeEvent, ProbeReport } from './types';

export function analyseProbeTrace(events: ProbeEvent[]): ProbeReport {
  const ordered = [...events].sort((a, b) => a.t - b.t);
  return { lostWriteSeqs: lostWrites(ordered) };
}

function lostWrites(ordered: ProbeEvent[]): number[] {
  const answered = new Set<number>();
  for (const event of ordered) {
    if (event.kind === 'writeAck' || event.kind === 'writeError') {
      answered.add(event.seq);
    }
  }
  return ordered
    .filter(
      (e): e is Extract<ProbeEvent, { kind: 'write' }> =>
        e.kind === 'write' && !answered.has(e.seq),
    )
    .map((e) => e.seq);
}
```

- [ ] **Step 4: Reduce the report format**

In `probe/trace.ts`, keep `toTraceJsonl` and `parseTraceJsonl` exactly as they are. Replace `formatProbeReport` and delete `formatRung`, `latency`, `num` and `cadenceMatched`, along with the now-dead imports from `./analysis`.

```ts
export function formatProbeReport(report: ProbeReport): string {
  return [
    'FTMS cw probe — measured',
    '',
    `Lost writes: ${
      report.lostWriteSeqs.length === 0
        ? 'none'
        : report.lostWriteSeqs.join(', ')
    }`,
  ].join('\n');
}
```

- [ ] **Step 5: Strip the session and the screen**

In `probe/ProbeSession.ts`: delete `felt()`, `rate()`, the `askSeq` and `ratingSeq` fields, the `awaitingFelt` / `awaitingRating` fields of `ProbeSessionState` and `INITIAL_STATE`, the `step.ask` handling in `performStep`, and the `SpikeRating` import. In `finish()`, replace `DEFAULT_PROBE_CONFIG.baselineCw` with `DEFAULT_PROBE_CONFIG.openCw`. Leave everything else alone.

In `probe/useProbeSession.ts`: delete the `felt` and `rate` members of the returned object and the `SpikeRating` import.

In `app/dev/ftmsProbe.tsx`: delete the `RATINGS` constant, the FELT IT `Pressable`, the ratings `View`, the `felt` / `rate` destructuring, the `SpikeRating` import, and the `felt`, `feltText`, `ratings`, `rating`, `ratingText` styles. Change the `kicker` text from `Dev · issue #6` to `Dev · issue #18`. Replace the pre-run blurb that mentions grade spikes:

```tsx
<Text style={styles.muted}>
  {`About ${Math.round(probeDurationMs() / 60000)} minutes on the bike.`}
</Text>
```

`DEFAULT_PROBE_CONFIG` is no longer used by the screen — drop it from the import.

- [ ] **Step 6: Strip the test helpers**

In `probe/testing/helpers.ts`: delete `felt` and `rating`, drop the `rungMs` parameter from `write`, change `sim`'s default from `DEFAULT_PROBE_CONFIG.baselineCw` to `DEFAULT_PROBE_CONFIG.openCw`, and drop `SpikeRating` from the type import.

```ts
export function write(
  t: number,
  seq: number,
  phase: ProbePhaseId,
  params: SimulationParameters,
): ProbeEvent {
  return {
    t,
    kind: 'write',
    seq,
    phase,
    params,
    payload: setSimulationParameters(params),
  };
}
```

- [ ] **Step 7: Cut the tests down to what survives**

Replace `probe/__tests__/protocol.test.ts` entirely:

```ts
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
```

Replace `probe/__tests__/analysis.test.ts` entirely:

```ts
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
```

Replace `probe/__tests__/trace.test.ts` entirely:

```ts
import { formatProbeReport, parseTraceJsonl, toTraceJsonl } from '@/probe/trace';
import { ack, sim, write } from '@/probe/testing/helpers';
import type { ProbeEvent } from '@/probe/types';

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

describe('formatProbeReport', () => {
  it('says so when no write was lost', () => {
    expect(formatProbeReport({ lostWriteSeqs: [] })).toContain(
      'Lost writes: none',
    );
  });

  it('names the writes that were lost', () => {
    expect(formatProbeReport({ lostWriteSeqs: [3, 7] })).toContain(
      'Lost writes: 3, 7',
    );
  });
});
```

- [ ] **Step 8: Verify**

Run: `npm test && npm run typecheck && npm run lint`
Expected: all pass. If `typecheck` reports an unused import or a dangling reference to a deleted type, that is a file Step 5 or 6 missed — fix it rather than re-adding the type.

- [ ] **Step 9: Commit**

```bash
git add probe app/dev/ftmsProbe.tsx
git commit -m "$(cat <<'EOF'
refactor: strip the probe back to warmup and release

The grade half of #6 is measured and recorded in
docs/research/ftms-trainer-response.md, and #6 is closed. Deleting it in
one commit rather than piecemeal because ProbePhaseId is load-bearing
across all five modules and a partial deletion does not compile.

What goes: gradeLatency, gradeSpike, alternation and writeRate, with
their analysis, their report sections, the rider's FELT IT and rating
taps, and everything in types.ts that only they read.

What stays: the trace format, lost-write detection, and the rule that no
two consecutive payloads may be identical. #18's coast-down builds on
this floor.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 2: Script the coast-down protocol

Build the ride: warmup, six counterbalanced coasts, a pedalled fallback, a spin-down cue. This task is pure scheduling — no analysis, no BLE.

Three details carry the design and must survive review:

1. **Every coast is entered from the same place.** A `spinUpCw` of 0.33 is in force during every spin-up, so all six legs start from identical resistance, and no two consecutive writes carry the same payload even when the same condition runs twice in a row.
2. **The stop cue is a step with no write.** The condition's parameters are already in force and must stay in force through the coast; re-writing them would break the no-duplicate rule for nothing. Hence `params: SimulationParameters | null`.
3. **`release` writes nothing either.** `ProbeSession.finish()` already flattens the trainer and calls `stopControl`, and it does that on an abort too — which a scripted release step would not. Deleting the write makes the rig strictly safer, not less safe.

**Files:**
- Modify: `probe/types.ts`
- Modify: `probe/protocol.ts`
- Modify: `probe/testing/helpers.ts`
- Test: `probe/__tests__/protocol.test.ts`

**Interfaces:**
- Consumes: `ProbeStep`, `ProbePhaseId`, `ProbeConfig`, `buildProbeProtocol`, `probeDurationMs` from Task 1.
- Produces:
  - `CoastCondition = 'openCw' | 'draftCw' | 'gradeControl'`
  - `ProbeAsk = 'felt'`
  - `ProbeStep` gains `params: SimulationParameters | null`, `ask?: ProbeAsk`, `condition?: CoastCondition`
  - `ProbeEvent` gains `{ t, kind: 'cue', text }` and `{ t, kind: 'felt', seq }`; the `write` variant gains `condition?: CoastCondition`
  - `ProbePhaseId = 'warmup' | 'coastDown' | 'pedalledCw' | 'release'`
  - `DEFAULT_PROBE_CONFIG` fields: `crr`, `openCw`, `draftCw`, `spinUpCw`, `flatGradePct`, `controlGradePct`, `targetSpeedKph`, `warmupMs`, `spinUpMs`, `armMs`, `coastMs`, `controlCoastMs`, `coastOrder`, `pedalledLeadInMs`, `pedalledHoldMs`, `tailMs`

- [ ] **Step 1: Write the failing tests**

Replace `probe/__tests__/protocol.test.ts`:

```ts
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
```

- [ ] **Step 2: Run the tests and watch them fail**

Run: `npx jest probe/__tests__/protocol.test.ts`
Expected: FAIL — TypeScript errors on `CoastCondition` and `step.condition`, which do not exist yet.

- [ ] **Step 3: Widen the types**

In `probe/types.ts`:

```ts
export type ProbePhaseId = 'warmup' | 'coastDown' | 'pedalledCw' | 'release';

/**
 * Which leg of the coast-down a step belongs to. `gradeControl` is the positive
 * control: a trainer that sheds resistance while freewheeling produces exactly
 * the flat curve a trainer that ignores `cw` produces, so without a condition
 * known to bite, a null result cannot be read.
 */
export type CoastCondition = 'openCw' | 'draftCw' | 'gradeControl';

/** What the rider is asked to do at a step, beyond pedalling. */
export type ProbeAsk =
  /** Tap FELT IT if the resistance changes. */
  'felt';

export interface ProbeStep {
  atMs: number;
  phase: ProbePhaseId;
  /**
   * Null for a cue-only step. The stop cue must not re-write the condition
   * already in force: an identical consecutive payload can be suppressed, and a
   * suppressed write is indistinguishable from a dropped one in the trace.
   */
  params: SimulationParameters | null;
  /** Shown to the rider while this step is in force. */
  cue: string;
  ask?: ProbeAsk;
  /** Set on the coast legs. Absent on the spin-ups between them. */
  condition?: CoastCondition;
}
```

Add `condition?: CoastCondition` to the `write` member of `ProbeEvent`, and add two members:

```ts
  /** A cue with no write behind it, so the trace says when the rider was told. */
  | { t: number; kind: 'cue'; text: string }
  /** Rider tap, attributed to the write it was a response to. */
  | { t: number; kind: 'felt'; seq: number }
```

- [ ] **Step 4: Write the protocol**

Replace `probe/protocol.ts` below the imports. Retarget the file header at #18 and keep its explanation of the no-duplicate-payload rule.

```ts
export interface ProbeConfig {
  crr: number;
  /** Open air. Our `SIM_CW_KG_PER_M`, and what the racing design writes unsheltered. */
  openCw: number;
  /** Sheltered. What the racing design would write in a draft. */
  draftCw: number;
  /**
   * In force through every spin-up. Distinct from all three conditions so no
   * two consecutive writes carry the same payload even when a condition runs
   * twice in a row, and identical across legs so every coast is entered from
   * the same resistance.
   */
  spinUpCw: number;
  flatGradePct: number;
  /**
   * The positive control. At crit speed this is worth hundreds of watts of
   * retarding power — large enough that a live actuator cannot hide behind it.
   */
  controlGradePct: number;
  targetSpeedKph: number;

  warmupMs: number;
  spinUpMs: number;
  /** Between the condition write and the stop cue, so the write has landed. */
  armMs: number;
  coastMs: number;
  /** The control leg decays far faster and needs less room. */
  controlCoastMs: number;
  /**
   * A palindrome. Flywheel and brake temperature rise through the session and
   * the rider tires on the spin-ups; alternating ABABAB would land that entire
   * drift on the open-versus-draft difference, which is the measurement.
   */
  coastOrder: CoastCondition[];

  pedalledLeadInMs: number;
  pedalledHoldMs: number;

  /** Trailing time after the last step, so the release lands before teardown. */
  tailMs: number;
}

export const DEFAULT_PROBE_CONFIG: ProbeConfig = {
  crr: SIM_CRR,
  openCw: SIM_CW_KG_PER_M,
  draftCw: 0.26,
  spinUpCw: 0.33,
  flatGradePct: 0,
  controlGradePct: 6,
  targetSpeedKph: 40,

  warmupMs: 90_000,
  spinUpMs: 22_000,
  armMs: 5_000,
  coastMs: 40_000,
  controlCoastMs: 20_000,
  coastOrder: [
    'openCw',
    'draftCw',
    'gradeControl',
    'gradeControl',
    'draftCw',
    'openCw',
  ],

  pedalledLeadInMs: 20_000,
  pedalledHoldMs: 25_000,

  tailMs: 5_000,
};

/**
 * open, draft, draft, open. The two draft holds carry identical parameters, so
 * they are written once and ridden as a single double-length hold rather than
 * as a repeated payload — which keeps the palindrome without breaking the
 * no-duplicate rule.
 */
const PEDALLED_LEGS: { cw: 'open' | 'draft'; holds: number }[] = [
  { cw: 'open', holds: 1 },
  { cw: 'draft', holds: 2 },
  { cw: 'open', holds: 1 },
];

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

  const conditionParams = (condition: CoastCondition) =>
    condition === 'gradeControl'
      ? sim(config.controlGradePct, config.openCw)
      : sim(
          config.flatGradePct,
          condition === 'openCw' ? config.openCw : config.draftCw,
        );

  // 1. Warm up. Nothing is measured; the rider has six hard spin-ups coming.
  steps.push({
    atMs: t,
    phase: 'warmup',
    params: sim(config.flatGradePct, config.openCw),
    cue: 'Warm up. Nothing is measured yet — six hard spin-ups are coming.',
  });
  t += config.warmupMs;

  // 2. The coasts. Each leg: spin up against a fixed resistance, arm the
  //    condition, then stop pedalling and let the flywheel report the answer.
  for (const condition of config.coastOrder) {
    steps.push({
      atMs: t,
      phase: 'coastDown',
      params: sim(config.flatGradePct, config.spinUpCw),
      cue: `Spin up to ${config.targetSpeedKph} km/h.`,
    });
    t += config.spinUpMs;

    steps.push({
      atMs: t,
      phase: 'coastDown',
      params: conditionParams(condition),
      condition,
      cue: `Hold ${config.targetSpeedKph} km/h — stop when told.`,
    });
    t += config.armMs;

    steps.push({
      atMs: t,
      phase: 'coastDown',
      params: null,
      condition,
      cue: 'STOP PEDALLING. Sit still and let it coast.',
    });
    t +=
      condition === 'gradeControl' ? config.controlCoastMs : config.coastMs;
  }

  // 3. The fallback, for a trainer that freewheels resistance-free. Weaker,
  //    because the rider is back in the loop — but it carries the one question
  //    a coast cannot answer, which is whether the step is perceptible.
  steps.push({
    atMs: t,
    phase: 'pedalledCw',
    params: sim(config.flatGradePct, config.spinUpCw),
    cue: `Back up to ${config.targetSpeedKph} km/h and hold it there.`,
  });
  t += config.pedalledLeadInMs;

  for (const leg of PEDALLED_LEGS) {
    const cw = leg.cw === 'open' ? config.openCw : config.draftCw;
    steps.push({
      atMs: t,
      phase: 'pedalledCw',
      params: sim(config.flatGradePct, cw),
      ask: 'felt',
      cue:
        leg.cw === 'open'
          ? `Open air (cw ${cw.toFixed(2)}). Hold ${config.targetSpeedKph} km/h by speed, not cadence.`
          : `Shelter (cw ${cw.toFixed(2)}) — tap FELT IT if anything changes.`,
    });
    t += leg.holds * config.pedalledHoldMs;
  }

  // 4. Cue the spin-down and write nothing. `ProbeSession.finish()` flattens
  //    the trainer and releases control, and it does that on an abort too —
  //    which a scripted release step would not.
  steps.push({
    atMs: t,
    phase: 'release',
    params: null,
    cue: 'Done. Spin down.',
  });

  return steps;
}
```

Leave `probeDurationMs` as it is.

- [ ] **Step 5: Update the test helper for nullable params**

In `probe/testing/helpers.ts`, add a `condition` argument to `write` and add a `cue` factory:

```ts
export function write(
  t: number,
  seq: number,
  phase: ProbePhaseId,
  params: SimulationParameters,
  condition?: CoastCondition,
): ProbeEvent {
  return {
    t,
    kind: 'write',
    seq,
    phase,
    params,
    payload: setSimulationParameters(params),
    ...(condition === undefined ? {} : { condition }),
  };
}

export function cue(t: number, text: string): ProbeEvent {
  return { t, kind: 'cue', text };
}

export function felt(t: number, seq: number): ProbeEvent {
  return { t, kind: 'felt', seq };
}
```

Import `CoastCondition` alongside the existing type imports.

- [ ] **Step 6: Run the tests**

Run: `npx jest probe/__tests__/protocol.test.ts && npm run typecheck`
Expected: protocol tests PASS. `typecheck` will fail in `ProbeSession.ts` because `step.params` is now nullable — Task 5 fixes that. If you want a green typecheck before committing, do Task 5 first; otherwise commit and carry on, noting the known break.

- [ ] **Step 7: Commit**

```bash
git add probe/types.ts probe/protocol.ts probe/testing/helpers.ts probe/__tests__/protocol.test.ts
git commit -m "$(cat <<'EOF'
feat: script the cw coast-down protocol

Warmup, six coasts, a pedalled fallback, a spin-down cue. Roughly ten
minutes.

Coasts run open/draft/control/control/draft/open — a palindrome, so
rising flywheel temperature and rider fatigue cancel instead of landing
entirely on the open-versus-draft difference the way ABAB would. The
pedalled fallback is symmetric in time for the same reason, with its two
draft holds merged into one write rather than repeated.

The control leg is grade at 6%. Without it a flat result cannot be read:
a trainer that sheds resistance while freewheeling produces exactly the
curve a trainer that ignores cw produces.

Two steps now write nothing. The stop cue must not re-issue the
condition already in force, and the release does not need to write at
all — ProbeSession.finish() flattens the trainer and releases control,
including on an abort, which a scripted step would not.

ProbeSession does not compile against nullable params yet.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 3: Detect coasts and time the common speed band

The first half of the analyser: find where the rider actually stopped pedalling, and time each coast through one speed band shared by all of them.

The band is derived from the data, not from the config, so a leg where the rider only reached 34 km/h narrows the band instead of voiding the run.

**Files:**
- Modify: `probe/types.ts`
- Modify: `probe/analysis.ts`
- Modify: `probe/testing/helpers.ts`
- Test: `probe/__tests__/analysis.test.ts`

**Interfaces:**
- Consumes: `CoastCondition`, `ProbeEvent`, `ProbeReport` from Task 2.
- Produces:
  - `CoastRun { condition, gradePct, cw, fromMs, toMs, peakSpeedKph, troughSpeedKph, bandSecs: number | null, decayPerM: number | null, fitResidual: number | null }`
  - `SpeedBand { fromKph, toKph }`
  - `CoastDownResult` (partial this task: `band`, `coasts`, `meanBandSecs`)
  - `ProbeReport.coastDown: CoastDownResult | null`
  - exported constant `MIN_COAST_SAMPLES = 5`
  - test helper `coastSamples(fromMs, startKph, decayPerM, count, stepMs?)`

- [ ] **Step 1: Add the physical sample factory to the test helpers**

A coast under pure drag obeys `1/v = 1/v₀ + (k/m)·t` with `v` in m/s. Generating test data from that exact relation lets later tasks assert that the fit recovers the constant it was given.

```ts
/**
 * A coast: samples of a pure drag decay, `1/v = 1/v0 + decayPerM·t`, with the
 * rider stopped. `decayPerM` is the retarding coefficient per unit effective
 * mass, in 1/m — the quantity the analyser fits and compares between legs.
 */
export function coastSamples(
  fromMs: number,
  startKph: number,
  decayPerM: number,
  count: number,
  stepMs = 1000,
): ProbeEvent[] {
  const v0 = startKph / 3.6;
  return Array.from({ length: count }, (_, i) => {
    const secs = (i * stepMs) / 1000;
    const v = 1 / (1 / v0 + decayPerM * secs);
    return sample(fromMs + i * stepMs, {
      watts: 0,
      cadenceRpm: 0,
      speedKph: v * 3.6,
    });
  });
}
```

- [ ] **Step 2: Write the failing tests**

Replace the imports at the top of `probe/__tests__/analysis.test.ts` with the block below — Tasks 4 and 5 append to the same file and need all of it:

```ts
import {
  BIN_HALF_WIDTH_KPH,
  CONTROL_MIN_RATIO,
  CW_MIN_RATIO,
  MIN_COAST_SAMPLES,
  SPEED_BINS_KPH,
  analyseProbeTrace,
} from '@/probe/analysis';
import {
  ack,
  coastSamples,
  cue,
  felt,
  sample,
  samples,
  sim,
  write,
  writeError,
} from '@/probe/testing/helpers';
import type { CoastCondition, ProbeEvent } from '@/probe/types';
import type { SimulationParameters } from '@/services/ble/ftmsControl';
```

`BIN_HALF_WIDTH_KPH`, `CONTROL_MIN_RATIO`, `CW_MIN_RATIO`, `SPEED_BINS_KPH`, `sample` and `felt` are unused until Tasks 4 and 5 — add them as those tasks need them rather than leaving lint failures now.

Then append: 

```ts
/** A whole leg: spin-up write, condition write, stop cue, then the coast. */
function leg(
  fromMs: number,
  seq: number,
  condition: CoastCondition,
  params: SimulationParameters,
  startKph: number,
  decayPerM: number,
  count = 20,
): ProbeEvent[] {
  return [
    write(fromMs, seq, 'coastDown', sim(0, 0.33)),
    ...samples(fromMs, 5, () => ({ watts: 200, cadenceRpm: 90, speedKph: startKph })),
    write(fromMs + 5_000, seq + 1, 'coastDown', params, condition),
    cue(fromMs + 10_000, 'STOP PEDALLING'),
    ...coastSamples(fromMs + 11_000, startKph, decayPerM, count),
  ];
}

describe('coast detection', () => {
  it('finds one coast per condition leg and reads its parameters off the write', () => {
    const events = [
      ...leg(0, 0, 'openCw', sim(0, 0.4), 40, 0.006),
      ...leg(60_000, 2, 'draftCw', sim(0, 0.26), 40, 0.004),
    ];

    const coasts = analyseProbeTrace(events).coastDown!.coasts;

    expect(coasts).toHaveLength(2);
    expect(coasts.map((c) => c.condition)).toEqual(['openCw', 'draftCw']);
    expect(coasts.map((c) => c.cw)).toEqual([0.4, 0.26]);
    expect(coasts.every((c) => c.gradePct === 0)).toBe(true);
  });

  it('ignores the spin-up, keeping only the samples where the rider had stopped', () => {
    const events = leg(0, 0, 'openCw', sim(0, 0.4), 40, 0.006);

    const coast = analyseProbeTrace(events).coastDown!.coasts[0]!;

    expect(coast.fromMs).toBe(11_000);
    expect(coast.peakSpeedKph).toBeCloseTo(40, 5);
    expect(coast.troughSpeedKph).toBeLessThan(40);
  });

  it('discards a leg where the rider never really stopped', () => {
    const events = [
      write(0, 0, 'coastDown', sim(0, 0.4), 'openCw'),
      ...samples(1000, 20, () => ({ watts: 180, cadenceRpm: 85, speedKph: 38 })),
    ];

    expect(analyseProbeTrace(events).coastDown!.coasts).toEqual([]);
  });

  it('discards a coast too short to fit', () => {
    const events = [
      write(0, 0, 'coastDown', sim(0, 0.4), 'openCw'),
      ...coastSamples(1000, 40, 0.006, MIN_COAST_SAMPLES - 1),
    ];

    expect(analyseProbeTrace(events).coastDown!.coasts).toEqual([]);
  });

  it('reports no coast-down result at all when the phase never ran', () => {
    const report = analyseProbeTrace([write(0, 0, 'warmup', sim(0, 0.4))]);

    expect(report.coastDown).toBeNull();
  });
});

describe('the common speed band', () => {
  it('spans the lowest peak and the highest trough, so every coast is compared over the same range', () => {
    const events = [
      ...leg(0, 0, 'openCw', sim(0, 0.4), 40, 0.006, 20),
      ...leg(60_000, 2, 'draftCw', sim(0, 0.26), 36, 0.004, 12),
    ];

    const band = analyseProbeTrace(events).coastDown!.band!;

    expect(band.fromKph).toBeCloseTo(36, 5);
    expect(band.toKph).toBeGreaterThan(0);
    expect(band.toKph).toBeLessThan(band.fromKph);
  });

  it('times a faster-decaying coast through the band as quicker', () => {
    const events = [
      ...leg(0, 0, 'openCw', sim(0, 0.4), 40, 0.006, 30),
      ...leg(60_000, 2, 'draftCw', sim(0, 0.26), 40, 0.004, 30),
    ];

    const { coasts } = analyseProbeTrace(events).coastDown!;

    expect(coasts[0]!.bandSecs).toBeLessThan(coasts[1]!.bandSecs!);
  });

  it('averages the band time over the repeats of a condition', () => {
    const events = [
      ...leg(0, 0, 'openCw', sim(0, 0.4), 40, 0.006, 30),
      ...leg(60_000, 2, 'openCw', sim(0, 0.4), 40, 0.006, 30),
      ...leg(120_000, 4, 'draftCw', sim(0, 0.26), 40, 0.004, 30),
    ];

    const { coasts, meanBandSecs } = analyseProbeTrace(events).coastDown!;

    expect(meanBandSecs.openCw).toBeCloseTo(coasts[0]!.bandSecs!, 5);
    expect(meanBandSecs.gradeControl).toBeNull();
  });

  it('reports no band when the coasts never overlapped in speed', () => {
    const events = [
      ...leg(0, 0, 'openCw', sim(0, 0.4), 40, 0.006, 6),
      ...leg(60_000, 2, 'draftCw', sim(0, 0.26), 20, 0.004, 6),
    ];

    const { band, coasts } = analyseProbeTrace(events).coastDown!;

    expect(band).toBeNull();
    expect(coasts.every((c) => c.bandSecs === null)).toBe(true);
  });
});
```

- [ ] **Step 3: Run the tests and watch them fail**

Run: `npx jest probe/__tests__/analysis.test.ts`
Expected: FAIL — `coastDown` is not a property of `ProbeReport`.

- [ ] **Step 4: Add the result types**

In `probe/types.ts`:

```ts
export interface SpeedBand {
  fromKph: number;
  toKph: number;
}

/** One coast: the flywheel decaying with the rider stopped. */
export interface CoastRun {
  condition: CoastCondition;
  gradePct: number;
  cw: number;
  fromMs: number;
  toMs: number;
  peakSpeedKph: number;
  troughSpeedKph: number;
  /** Seconds through the common band. Null when this coast never covered it. */
  bandSecs: number | null;
  /**
   * Fitted `k/m` from `1/v = 1/v₀ + (k/m)·t`, in 1/m. The comparison that
   * needs no effective mass — which matters because FTMS gives no way to set
   * or read the one the trainer assumes.
   */
  decayPerM: number | null;
  /**
   * RMS residual of that fit, in s/m. Near zero means the speed readout is an
   * analytic curve, i.e. model-derived rather than flywheel-derived.
   */
  fitResidual: number | null;
}

export interface CoastDownResult {
  band: SpeedBand | null;
  coasts: CoastRun[];
  meanBandSecs: Record<CoastCondition, number | null>;
}

export interface ProbeReport {
  coastDown: CoastDownResult | null;
  /** Writes that got neither an ack nor an error. */
  lostWriteSeqs: number[];
}
```

- [ ] **Step 5: Implement coast detection and band timing**

In `probe/analysis.ts`:

```ts
/** Below this a coast has too few points for a decay fit to mean anything. */
export const MIN_COAST_SAMPLES = 5;

const COAST_CONDITIONS: CoastCondition[] = [
  'openCw',
  'draftCw',
  'gradeControl',
];

interface SampleRecord {
  t: number;
  watts?: number;
  cadenceRpm?: number;
  speedKph?: number;
}

interface WriteRecord {
  seq: number;
  t: number;
  phase: ProbePhaseId;
  gradePct: number;
  cw: number;
  condition?: CoastCondition;
  /** When the next write superseded this one, or null if it was the last. */
  nextT: number | null;
}

export function analyseProbeTrace(events: ProbeEvent[]): ProbeReport {
  const ordered = [...events].sort((a, b) => a.t - b.t);
  const writes = collectWrites(ordered);
  const samples = ordered.filter(
    (e): e is Extract<ProbeEvent, { kind: 'sample' }> => e.kind === 'sample',
  );

  return {
    coastDown: coastDownResult(writes, samples),
    lostWriteSeqs: lostWrites(ordered),
  };
}

function collectWrites(ordered: ProbeEvent[]): WriteRecord[] {
  const writes: WriteRecord[] = [];
  for (const event of ordered) {
    if (event.kind !== 'write') continue;
    const last = writes[writes.length - 1];
    if (last) last.nextT = event.t;
    writes.push({
      seq: event.seq,
      t: event.t,
      phase: event.phase,
      gradePct: event.params.gradePct,
      cw: event.params.cw,
      ...(event.condition === undefined ? {} : { condition: event.condition }),
      nextT: null,
    });
  }
  return writes;
}

/**
 * Coasting is the absence of the rider: no cadence and no power. A trainer that
 * omits either field while freewheeling reads as absent rather than as some
 * value, so both are treated as zero when missing.
 */
function isCoasting(s: SampleRecord): boolean {
  return (
    (s.cadenceRpm ?? 0) === 0 &&
    (s.watts ?? 0) === 0 &&
    s.speedKph !== undefined
  );
}

/**
 * The decaying stretch of one leg. Taken as the longest coasting run, then
 * trimmed to run from its fastest sample to its slowest — a sample or two of
 * noise at either end would otherwise set the peak and trough, which are what
 * the common band is built from.
 */
function coastSeries(
  samples: SampleRecord[],
  fromT: number,
  toT: number,
): SampleRecord[] {
  const window = samples.filter((s) => s.t >= fromT && s.t < toT);

  let best: SampleRecord[] = [];
  let run: SampleRecord[] = [];
  for (const s of window) {
    if (isCoasting(s)) {
      run.push(s);
      if (run.length > best.length) best = run;
    } else {
      run = [];
    }
  }
  if (best.length < MIN_COAST_SAMPLES) return [];

  const speeds = best.map((s) => s.speedKph!);
  const peakAt = speeds.indexOf(Math.max(...speeds));
  const rest = speeds.slice(peakAt);
  const troughAt = peakAt + rest.indexOf(Math.min(...rest));

  const trimmed = best.slice(peakAt, troughAt + 1);
  return trimmed.length < MIN_COAST_SAMPLES ? [] : trimmed;
}

/**
 * The time a coast crossed a speed, interpolated between the samples that
 * bracket it. Indoor Bike Data arrives at ~1 Hz, which is coarse against a
 * band crossing of a few seconds.
 */
function crossingMs(series: SampleRecord[], speedKph: number): number | null {
  for (let i = 1; i < series.length; i++) {
    const a = series[i - 1]!;
    const b = series[i]!;
    if (a.speedKph! >= speedKph && b.speedKph! <= speedKph) {
      const span = a.speedKph! - b.speedKph!;
      if (span === 0) return a.t;
      return a.t + ((a.speedKph! - speedKph) / span) * (b.t - a.t);
    }
  }
  return null;
}

function coastDownResult(
  writes: WriteRecord[],
  samples: SampleRecord[],
): CoastDownResult | null {
  const legs = writes.filter((w) => w.condition !== undefined);
  if (legs.length === 0) return null;

  const found = legs
    .map((leg) => ({
      leg,
      series: coastSeries(samples, leg.t, leg.nextT ?? Infinity),
    }))
    .filter((c) => c.series.length > 0);

  const band = commonBand(found.map((c) => c.series));

  const coasts: CoastRun[] = found.map(({ leg, series }) => ({
    condition: leg.condition!,
    gradePct: leg.gradePct,
    cw: leg.cw,
    fromMs: series[0]!.t,
    toMs: series[series.length - 1]!.t,
    peakSpeedKph: series[0]!.speedKph!,
    troughSpeedKph: series[series.length - 1]!.speedKph!,
    bandSecs: bandSecsOf(series, band),
    decayPerM: null,
    fitResidual: null,
  }));

  return {
    band,
    coasts,
    meanBandSecs: byCondition(coasts, (c) => c.bandSecs),
  };
}

function commonBand(seriesList: SampleRecord[][]): SpeedBand | null {
  if (seriesList.length === 0) return null;
  const fromKph = Math.min(...seriesList.map((s) => s[0]!.speedKph!));
  const toKph = Math.max(
    ...seriesList.map((s) => s[s.length - 1]!.speedKph!),
  );
  return fromKph > toKph ? { fromKph, toKph } : null;
}

function bandSecsOf(
  series: SampleRecord[],
  band: SpeedBand | null,
): number | null {
  if (band === null) return null;
  const enter = crossingMs(series, band.fromKph);
  const leave = crossingMs(series, band.toKph);
  if (enter === null || leave === null) return null;
  return (leave - enter) / 1000;
}

function byCondition(
  coasts: CoastRun[],
  pick: (c: CoastRun) => number | null,
): Record<CoastCondition, number | null> {
  const out = {} as Record<CoastCondition, number | null>;
  for (const condition of COAST_CONDITIONS) {
    out[condition] = meanOf(
      coasts.filter((c) => c.condition === condition).map(pick),
    );
  }
  return out;
}

function meanOf(values: (number | null | undefined)[]): number | null {
  const present = values.filter((v): v is number => v !== null && v !== undefined);
  if (present.length === 0) return null;
  return present.reduce((sum, v) => sum + v, 0) / present.length;
}
```

Keep `lostWrites` from Task 1 unchanged. Add the imports the new code needs: `CoastCondition`, `CoastDownResult`, `CoastRun`, `ProbePhaseId`, `SpeedBand`.

- [ ] **Step 6: Run the tests**

Run: `npx jest probe/__tests__/analysis.test.ts`
Expected: PASS. If `trace.test.ts` now fails to compile, that is expected — `ProbeReport` gained a field and Task 6 rewrites the formatter. Add `coastDown: null` to the literals in `trace.test.ts` to keep it green for now.

- [ ] **Step 7: Commit**

```bash
git add probe/types.ts probe/analysis.ts probe/testing/helpers.ts probe/__tests__
git commit -m "$(cat <<'EOF'
feat: detect coasts and time the common speed band

A coast is the absence of the rider — no cadence, no power — found in the
trace rather than assumed from the schedule, so the rider does not have
to stop pedalling on cue with any precision. The run is trimmed from its
fastest sample to its slowest so a sample of noise at either end cannot
set the peak and trough.

The band is derived from the data: its ceiling is the lowest peak any
coast reached, its floor the highest trough. A weak spin-up narrows the
band instead of voiding the run, and every condition is still compared
over an identical speed range. Crossings are interpolated, because 1 Hz
Indoor Bike Data is coarse against a crossing of a few seconds.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 4: Fit the decay, compare the legs, and reach a verdict

The strongest figure in the report. Fitting `1/v = 1/v₀ + (k/m)·t` gives `k/m` per coast, and the ratio between two legs cancels the effective mass — which FTMS never lets us set or read.

The verdict table from the spec:

| Control leg bit? | `cw` legs differ? | Verdict |
|---|---|---|
| yes | yes | `honoured` |
| yes | no | `notHonoured` |
| no | — | `void` |

**Files:**
- Modify: `probe/types.ts`
- Modify: `probe/analysis.ts`
- Test: `probe/__tests__/analysis.test.ts`

**Interfaces:**
- Consumes: `CoastRun`, `CoastDownResult` from Task 3.
- Produces:
  - `CwVerdict = 'honoured' | 'notHonoured' | 'void'`
  - `CoastDownResult` gains `meanDecayPerM: Record<CoastCondition, number | null>`, `decayRatio: number | null`, `commandedRatio: number | null`, `controlRatio: number | null`, `verdict: CwVerdict`
  - `CoastRun.decayPerM` and `CoastRun.fitResidual` are populated
  - exported constants `CONTROL_MIN_RATIO = 1.25`, `CW_MIN_RATIO = 1.15`

- [ ] **Step 1: Write the failing tests**

Append to `probe/__tests__/analysis.test.ts`. `leg` and `coastSamples` are as in Task 3.

```ts
describe('the decay fit', () => {
  it('recovers the decay constant the coast was generated from', () => {
    const events = leg(0, 0, 'openCw', sim(0, 0.4), 40, 0.006, 30);

    const coast = analyseProbeTrace(events).coastDown!.coasts[0]!;

    expect(coast.decayPerM).toBeCloseTo(0.006, 6);
  });

  it('reports a near-zero residual for an analytic decay, which is what a model-derived speed looks like', () => {
    const events = leg(0, 0, 'openCw', sim(0, 0.4), 40, 0.006, 30);

    const coast = analyseProbeTrace(events).coastDown!.coasts[0]!;

    expect(coast.fitResidual).toBeLessThan(1e-6);
  });

  it('reports a larger residual for a noisy decay, which is what a flywheel-derived speed looks like', () => {
    const clean = leg(0, 0, 'openCw', sim(0, 0.4), 40, 0.006, 30);
    const noisy = clean.map((e, i) =>
      e.kind === 'sample' && e.speedKph !== undefined
        ? { ...e, speedKph: e.speedKph + (i % 2 === 0 ? 0.5 : -0.5) }
        : e,
    );

    const cleanCoast = analyseProbeTrace(clean).coastDown!.coasts[0]!;
    const noisyCoast = analyseProbeTrace(noisy).coastDown!.coasts[0]!;

    expect(noisyCoast.fitResidual!).toBeGreaterThan(cleanCoast.fitResidual! * 10);
  });
});

describe('the verdict', () => {
  const honouredTrace = () => [
    ...leg(0, 0, 'openCw', sim(0, 0.4), 40, 0.006, 30),
    ...leg(100_000, 2, 'draftCw', sim(0, 0.26), 40, 0.0039, 30),
    ...leg(200_000, 4, 'gradeControl', sim(6, 0.4), 40, 0.02, 30),
  ];

  it('reads a cw difference alongside a live control leg as honoured', () => {
    const result = analyseProbeTrace(honouredTrace()).coastDown!;

    expect(result.verdict).toBe('honoured');
    expect(result.decayRatio).toBeCloseTo(0.006 / 0.0039, 3);
    expect(result.commandedRatio).toBeCloseTo(0.4 / 0.26, 6);
    expect(result.controlRatio!).toBeGreaterThan(1);
  });

  it('reads a live control leg with no cw difference as not honoured', () => {
    const result = analyseProbeTrace([
      ...leg(0, 0, 'openCw', sim(0, 0.4), 40, 0.006, 30),
      ...leg(100_000, 2, 'draftCw', sim(0, 0.26), 40, 0.006, 30),
      ...leg(200_000, 4, 'gradeControl', sim(6, 0.4), 40, 0.02, 30),
    ]).coastDown!;

    expect(result.verdict).toBe('notHonoured');
    expect(result.decayRatio).toBeCloseTo(1, 3);
  });

  it('reads a dead control leg as void, not as a negative answer about cw', () => {
    const result = analyseProbeTrace([
      ...leg(0, 0, 'openCw', sim(0, 0.4), 40, 0.006, 30),
      ...leg(100_000, 2, 'draftCw', sim(0, 0.26), 40, 0.006, 30),
      ...leg(200_000, 4, 'gradeControl', sim(6, 0.4), 40, 0.006, 30),
    ]).coastDown!;

    expect(result.verdict).toBe('void');
  });

  it('is void when the control leg was never ridden, because nothing disambiguates a null', () => {
    const result = analyseProbeTrace([
      ...leg(0, 0, 'openCw', sim(0, 0.4), 40, 0.006, 30),
      ...leg(100_000, 2, 'draftCw', sim(0, 0.26), 40, 0.0039, 30),
    ]).coastDown!;

    expect(result.controlRatio).toBeNull();
    expect(result.verdict).toBe('void');
  });

  it('is void when a cw leg produced no usable coast', () => {
    const result = analyseProbeTrace([
      ...leg(0, 0, 'openCw', sim(0, 0.4), 40, 0.006, 30),
      ...leg(200_000, 2, 'gradeControl', sim(6, 0.4), 40, 0.02, 30),
    ]).coastDown!;

    expect(result.decayRatio).toBeNull();
    expect(result.verdict).toBe('void');
  });
});
```

- [ ] **Step 2: Run the tests and watch them fail**

Run: `npx jest probe/__tests__/analysis.test.ts -t verdict`
Expected: FAIL — `verdict` is not a property of `CoastDownResult`.

- [ ] **Step 3: Extend the result type**

In `probe/types.ts`:

```ts
/**
 * `void` is not a negative answer. It means the coast-down could not read the
 * trainer at all — the control leg did not bite, or a leg produced no usable
 * coast — and the pedalled fallback is what has to be believed instead.
 */
export type CwVerdict = 'honoured' | 'notHonoured' | 'void';

export interface CoastDownResult {
  band: SpeedBand | null;
  coasts: CoastRun[];
  meanBandSecs: Record<CoastCondition, number | null>;
  meanDecayPerM: Record<CoastCondition, number | null>;
  /** open ÷ draft. Equals `commandedRatio` if the trainer used the cw we sent. */
  decayRatio: number | null;
  /** What `decayRatio` would be under a pure cubic drag law, i.e. openCw ÷ draftCw. */
  commandedRatio: number | null;
  /** control ÷ open. Comfortably above 1 means the actuator is live while freewheeling. */
  controlRatio: number | null;
  verdict: CwVerdict;
}
```

- [ ] **Step 4: Implement the fit, the ratios and the verdict**

In `probe/analysis.ts`:

```ts
/**
 * Below this the grade control leg did not bend the decay curve, so the
 * trainer is not rendering simulation resistance while the flywheel freewheels
 * — and a flat cw result says nothing about cw. Grade at the configured
 * control percentage is worth several hundred watts of retarding power at crit
 * speed, so a live actuator clears this by a wide margin.
 */
export const CONTROL_MIN_RATIO = 1.25;
/**
 * A pure cubic drag law would put the decay ratio at the commanded 0.40/0.26 =
 * 1.54. Rolling resistance and bearing friction are shared by both legs and
 * pull the ratio toward 1, so the floor sits well under the commanded value.
 */
export const CW_MIN_RATIO = 1.15;
```

Add the fit, and populate `decayPerM` / `fitResidual` in `coastDownResult` by replacing the two `null`s with `...decayFit(series)`:

```ts
/**
 * Least-squares slope of `1/v` against `t`, with v in m/s and t in seconds.
 * A pure drag decay `m·v·dv/dt = −k·v³` integrates to `1/v = 1/v₀ + (k/m)·t`,
 * so the slope is the retarding coefficient per unit effective mass. The mass
 * never has to be known — which is the point, because FTMS carries no mass
 * field and the trainer never tells us the one it assumes.
 */
function decayFit(series: SampleRecord[]): {
  decayPerM: number | null;
  fitResidual: number | null;
} {
  const points = series
    .filter((s) => (s.speedKph ?? 0) > 0)
    .map((s) => ({ x: (s.t - series[0]!.t) / 1000, y: 3.6 / s.speedKph! }));
  if (points.length < MIN_COAST_SAMPLES) {
    return { decayPerM: null, fitResidual: null };
  }

  const n = points.length;
  const meanX = points.reduce((sum, p) => sum + p.x, 0) / n;
  const meanY = points.reduce((sum, p) => sum + p.y, 0) / n;
  const sxx = points.reduce((sum, p) => sum + (p.x - meanX) ** 2, 0);
  if (sxx === 0) return { decayPerM: null, fitResidual: null };

  const sxy = points.reduce(
    (sum, p) => sum + (p.x - meanX) * (p.y - meanY),
    0,
  );
  const slope = sxy / sxx;
  const intercept = meanY - slope * meanX;
  const residual = Math.sqrt(
    points.reduce((sum, p) => sum + (p.y - (slope * p.x + intercept)) ** 2, 0) /
      n,
  );

  return { decayPerM: slope, fitResidual: residual };
}
```

Note `3.6 / speedKph` is `1 / v` with `v` in m/s.

Then extend `coastDownResult`'s return:

```ts
  const meanDecayPerM = byCondition(coasts, (c) => c.decayPerM);
  const decayRatio = ratio(meanDecayPerM.openCw, meanDecayPerM.draftCw);
  const controlRatio = ratio(meanDecayPerM.gradeControl, meanDecayPerM.openCw);
  const commanded = commandedRatio(coasts);

  return {
    band,
    coasts,
    meanBandSecs: byCondition(coasts, (c) => c.bandSecs),
    meanDecayPerM,
    decayRatio,
    commandedRatio: commanded,
    controlRatio,
    verdict: verdictOf(controlRatio, decayRatio),
  };
```

with:

```ts
function ratio(a: number | null, b: number | null): number | null {
  if (a === null || b === null || b === 0) return null;
  return a / b;
}

/** What `decayRatio` should be if the trainer used exactly the cw we sent. */
function commandedRatio(coasts: CoastRun[]): number | null {
  const open = coasts.find((c) => c.condition === 'openCw')?.cw ?? null;
  const draft = coasts.find((c) => c.condition === 'draftCw')?.cw ?? null;
  return ratio(open, draft);
}

function verdictOf(
  controlRatio: number | null,
  decayRatio: number | null,
): CwVerdict {
  if (controlRatio === null || controlRatio < CONTROL_MIN_RATIO) return 'void';
  if (decayRatio === null) return 'void';
  return decayRatio >= CW_MIN_RATIO ? 'honoured' : 'notHonoured';
}
```

- [ ] **Step 5: Run the tests**

Run: `npx jest probe/__tests__/analysis.test.ts`
Expected: PASS, including the Task 3 tests.

- [ ] **Step 6: Commit**

```bash
git add probe/types.ts probe/analysis.ts probe/__tests__/analysis.test.ts
git commit -m "$(cat <<'EOF'
feat: fit the coast decay and reach a cw verdict

A pure drag decay integrates to 1/v = 1/v0 + (k/m)t, so a least-squares
slope of 1/v against t gives the retarding coefficient per unit effective
mass. Comparing two legs cancels the mass entirely, which matters because
FTMS carries no mass field and the trainer never reports the one it
assumes. That ratio is the strongest figure in the report.

The verdict is three-valued on purpose. A dead control leg reads as void,
never as a negative answer about cw: a trainer that sheds resistance
while freewheeling produces exactly the flat curve a trainer that ignores
cw produces, and reporting that as NOT HONOURED would resolve decision 7
on a measurement that never happened.

The fit residual comes along for free and carries the fourth question in
#18 — an analytic decay means the speed readout is model-derived, a noisy
one means flywheel-derived.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 5: Deceleration per speed bin, and the pedalled fallback result

The last two figures. The speed bins answer #18's crit-speed-versus-climbing-speed bullet from the same coasts — a coast sweeps the whole range on its way down. The pedalled result is the fallback's watts comparison plus the perceptibility taps.

**Files:**
- Modify: `probe/types.ts`
- Modify: `probe/analysis.ts`
- Test: `probe/__tests__/analysis.test.ts`

**Interfaces:**
- Consumes: everything from Tasks 3 and 4.
- Produces:
  - `SpeedBinDecel { speedKph, byCondition: Record<CoastCondition, number | null> }`
  - `CoastDownResult` gains `bins: SpeedBinDecel[]`
  - `PedalledCwResult { highCw, lowCw, meanWattsHighCw, meanWattsLowCw, meanSpeedHighCwKph, meanSpeedLowCwKph, deltaWatts, steps, perceivedSteps }`
  - `ProbeReport` gains `pedalledCw: PedalledCwResult | null`
  - exported constants `SPEED_BINS_KPH = [40, 35, 30, 25, 20]`, `BIN_HALF_WIDTH_KPH = 2.5`, `PEDALLED_SETTLE_MS = 5000`

- [ ] **Step 1: Write the failing tests**

Append to `probe/__tests__/analysis.test.ts`:

```ts
describe('deceleration per speed bin', () => {
  it('reports a bin for each standard speed', () => {
    const events = leg(0, 0, 'openCw', sim(0, 0.4), 40, 0.006, 40);

    const bins = analyseProbeTrace(events).coastDown!.bins;

    expect(bins.map((b) => b.speedKph)).toEqual(SPEED_BINS_KPH);
  });

  it('shows drag collapsing as the flywheel slows, which is why shelter vanishes on a ramp', () => {
    const events = leg(0, 0, 'openCw', sim(0, 0.4), 42, 0.006, 60);

    const bins = analyseProbeTrace(events).coastDown!.bins;
    const fast = bins.find((b) => b.speedKph === 40)!.byCondition.openCw!;
    const slow = bins.find((b) => b.speedKph === 20)!.byCondition.openCw!;

    expect(fast).toBeGreaterThan(slow * 2);
  });

  it('separates the conditions inside each bin', () => {
    const events = [
      ...leg(0, 0, 'openCw', sim(0, 0.4), 42, 0.006, 60),
      ...leg(200_000, 2, 'draftCw', sim(0, 0.26), 42, 0.0039, 60),
    ];

    const bin = analyseProbeTrace(events).coastDown!.bins.find(
      (b) => b.speedKph === 40,
    )!;

    expect(bin.byCondition.openCw!).toBeGreaterThan(bin.byCondition.draftCw!);
    expect(bin.byCondition.gradeControl).toBeNull();
  });

  it('reports null for a bin no coast reached', () => {
    const events = leg(0, 0, 'openCw', sim(0, 0.4), 40, 0.006, 8);

    const bin = analyseProbeTrace(events).coastDown!.bins.find(
      (b) => b.speedKph === 20,
    )!;

    expect(bin.byCondition.openCw).toBeNull();
  });
});

describe('the pedalled fallback', () => {
  function pedalled(
    fromMs: number,
    seq: number,
    cw: number,
    watts: number,
  ): ProbeEvent[] {
    return [
      write(fromMs, seq, 'pedalledCw', sim(0, cw)),
      ...samples(fromMs, 25, () => ({
        watts,
        cadenceRpm: 95,
        speedKph: 40,
      })),
    ];
  }

  it('compares watts between the open and sheltered holds', () => {
    const result = analyseProbeTrace([
      ...pedalled(0, 0, 0.4, 300),
      ...pedalled(25_000, 1, 0.26, 210),
      ...pedalled(75_000, 2, 0.4, 300),
    ]).pedalledCw!;

    expect(result.highCw).toBe(0.4);
    expect(result.lowCw).toBe(0.26);
    expect(result.deltaWatts).toBeCloseTo(90, 5);
    expect(result.meanSpeedHighCwKph).toBeCloseTo(40, 5);
  });

  it('discards the samples still settling after each write', () => {
    const result = analyseProbeTrace([
      write(0, 0, 'pedalledCw', sim(0, 0.4)),
      ...samples(0, 5, () => ({ watts: 999, cadenceRpm: 95, speedKph: 40 })),
      ...samples(5000, 20, () => ({ watts: 300, cadenceRpm: 95, speedKph: 40 })),
      write(25_000, 1, 'pedalledCw', sim(0, 0.26)),
      ...samples(25_000, 5, () => ({ watts: 999, cadenceRpm: 95, speedKph: 40 })),
      ...samples(30_000, 20, () => ({ watts: 210, cadenceRpm: 95, speedKph: 40 })),
    ]).pedalledCw!;

    expect(result.meanWattsHighCw).toBeCloseTo(300, 5);
    expect(result.meanWattsLowCw).toBeCloseTo(210, 5);
  });

  it('counts how many steps the rider actually felt', () => {
    const result = analyseProbeTrace([
      ...pedalled(0, 0, 0.4, 300),
      ...pedalled(25_000, 1, 0.26, 210),
      felt(27_000, 1),
      ...pedalled(75_000, 2, 0.4, 300),
    ]).pedalledCw!;

    expect(result.steps).toBe(3);
    expect(result.perceivedSteps).toBe(1);
  });

  it('reports no fallback result when the phase never ran', () => {
    expect(analyseProbeTrace([write(0, 0, 'warmup', sim(0, 0.4))]).pedalledCw)
      .toBeNull();
  });
});
```

- [ ] **Step 2: Run the tests and watch them fail**

Run: `npx jest probe/__tests__/analysis.test.ts -t 'speed bin'`
Expected: FAIL — `bins` is not a property of `CoastDownResult`.

- [ ] **Step 3: Add the types**

In `probe/types.ts`, add `bins: SpeedBinDecel[]` to `CoastDownResult`, `pedalledCw: PedalledCwResult | null` to `ProbeReport`, and:

```ts
/**
 * Mean deceleration in a speed band, per condition. Drag is cubic, so this is
 * where the design finding lives: how much of the sheltering effect is left by
 * the time the rider is on a ramp rather than in a crit.
 */
export interface SpeedBinDecel {
  /** Bin centre, km/h. */
  speedKph: number;
  /** km/h per second. Null where no coast of that condition crossed the bin. */
  byCondition: Record<CoastCondition, number | null>;
}

/**
 * The pedalled fallback, for a trainer that freewheels resistance-free. The
 * rider is back in the loop and drift is a real confound — this is the weaker
 * instrument, and the only one that can answer whether the step is felt.
 */
export interface PedalledCwResult {
  highCw: number;
  lowCw: number;
  meanWattsHighCw: number | null;
  meanWattsLowCw: number | null;
  meanSpeedHighCwKph: number | null;
  meanSpeedLowCwKph: number | null;
  /** highCw watts − lowCw watts. Positive means less `cw` cost less power. */
  deltaWatts: number | null;
  steps: number;
  /** Steps the rider tapped for. Perceptibility, which watts cannot answer. */
  perceivedSteps: number;
}
```

- [ ] **Step 4: Implement the bins and the fallback**

In `probe/analysis.ts`:

```ts
/** Bin centres for the per-speed deceleration table. */
export const SPEED_BINS_KPH = [40, 35, 30, 25, 20];
export const BIN_HALF_WIDTH_KPH = 2.5;
/** Samples this soon after a pedalled write are still settling and are dropped. */
export const PEDALLED_SETTLE_MS = 5000;

/**
 * Mean deceleration per speed bin. A coast sweeps the whole speed range on its
 * way down, so one ride answers the question at crit speed and at climbing
 * speed at once.
 */
function speedBins(
  found: { leg: WriteRecord; series: SampleRecord[] }[],
): SpeedBinDecel[] {
  return SPEED_BINS_KPH.map((speedKph) => {
    const byCondition = {} as Record<CoastCondition, number | null>;
    for (const condition of COAST_CONDITIONS) {
      const rates: number[] = [];
      for (const { leg, series } of found) {
        if (leg.condition !== condition) continue;
        for (let i = 1; i < series.length; i++) {
          const a = series[i - 1]!;
          const b = series[i]!;
          const midKph = (a.speedKph! + b.speedKph!) / 2;
          if (Math.abs(midKph - speedKph) > BIN_HALF_WIDTH_KPH) continue;
          const dtSec = (b.t - a.t) / 1000;
          if (dtSec <= 0) continue;
          rates.push((a.speedKph! - b.speedKph!) / dtSec);
        }
      }
      byCondition[condition] = meanOf(rates);
    }
    return { speedKph, byCondition };
  });
}

/**
 * The fallback's watts comparison. Grade is pinned across the phase, so a watt
 * difference at matched speed is attributable to the drag term — and the rider
 * taps answer the separate question of whether the step is perceptible, which
 * watts cannot.
 */
function pedalledCwResult(
  writes: WriteRecord[],
  samples: SampleRecord[],
  ordered: ProbeEvent[],
): PedalledCwResult | null {
  const holds = writes.filter((w) => w.phase === 'pedalledCw');
  if (holds.length === 0) return null;

  const cws = holds.map((w) => w.cw);
  const highCw = Math.max(...cws);
  const lowCw = Math.min(...cws);

  const settled = (cw: number): SampleRecord[] =>
    holds
      .filter((w) => w.cw === cw)
      .flatMap((w) =>
        samples.filter(
          (s) =>
            s.t >= w.t + PEDALLED_SETTLE_MS && s.t < (w.nextT ?? Infinity),
        ),
      );

  const high = settled(highCw);
  const low = settled(lowCw);
  const meanWattsHighCw = meanOf(high.map((s) => s.watts));
  const meanWattsLowCw = meanOf(low.map((s) => s.watts));
  const seqs = new Set(holds.map((w) => w.seq));

  return {
    highCw,
    lowCw,
    meanWattsHighCw,
    meanWattsLowCw,
    meanSpeedHighCwKph: meanOf(high.map((s) => s.speedKph)),
    meanSpeedLowCwKph: meanOf(low.map((s) => s.speedKph)),
    deltaWatts:
      meanWattsHighCw === null || meanWattsLowCw === null
        ? null
        : meanWattsHighCw - meanWattsLowCw,
    steps: holds.length,
    perceivedSteps: ordered.filter(
      (e) => e.kind === 'felt' && seqs.has(e.seq),
    ).length,
  };
}
```

Add `bins: speedBins(found)` to the `coastDownResult` return, and `pedalledCw: pedalledCwResult(writes, samples, ordered)` to the `analyseProbeTrace` return.

- [ ] **Step 5: Run the tests**

Run: `npm test -- probe && npm run typecheck`
Expected: `analysis.test.ts` and `protocol.test.ts` PASS. `trace.test.ts` will fail to compile on the `ProbeReport` literals — add `pedalledCw: null` to them; Task 6 replaces the file.

- [ ] **Step 6: Commit**

```bash
git add probe/types.ts probe/analysis.ts probe/__tests__
git commit -m "$(cat <<'EOF'
feat: bin coast deceleration by speed, and read the pedalled fallback

A coast sweeps 40 km/h down to walking pace on its way, so binning
deceleration by speed answers #18's crit-versus-climbing bullet from the
same six coasts rather than from a second ride. Drag is cubic, so this is
where the design finding lands: how much sheltering is left by the time
the rider is on a ramp, whatever the trainer does.

The pedalled fallback keeps the watts comparison the void run attempted,
now gated on speed rather than cadence, and carries the perceptibility
taps — the one question a coasting flywheel cannot answer.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 6: Rewrite the pasteable report

The summary is what gets transcribed onto #18 and into `docs/research/ftms-trainer-response.md`. It has to lead with the verdict, show the working underneath it, and state what it was judged against — a recorded summary that does not name its thresholds cannot be compared with a later run.

**Files:**
- Modify: `probe/trace.ts`
- Test: `probe/__tests__/trace.test.ts`

**Interfaces:**
- Consumes: `ProbeReport`, `CoastDownResult`, `PedalledCwResult`, and the constants from Tasks 3–5.
- Produces: `formatProbeReport(report: ProbeReport): string`.

- [ ] **Step 1: Write the failing tests**

Replace the `formatProbeReport` describe block in `probe/__tests__/trace.test.ts`, and add to its imports:

```ts
import { CONTROL_MIN_RATIO, CW_MIN_RATIO } from '@/probe/analysis';
import type { ProbeReport } from '@/probe/types';
```

```ts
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
```

- [ ] **Step 2: Run the tests and watch them fail**

Run: `npx jest probe/__tests__/trace.test.ts`
Expected: FAIL — the formatter still prints only the lost-write line.

- [ ] **Step 3: Write the formatter**

Replace `formatProbeReport` in `probe/trace.ts`, importing `BIN_HALF_WIDTH_KPH`, `CONTROL_MIN_RATIO`, `CW_MIN_RATIO`, `MIN_COAST_SAMPLES` and `PEDALLED_SETTLE_MS` from `./analysis`, and `CoastDownResult`, `CwVerdict`, `PedalledCwResult` from `./types`.

```ts
const VERDICT_LINE: Record<CwVerdict, string> = {
  honoured: 'cw is HONOURED — the trainer acts on the field we send',
  notHonoured:
    'cw is NOT HONOURED — the control leg bit, the cw legs did not',
  void: 'VOID — the coast-down could not read this trainer at all',
};

export function formatProbeReport(report: ProbeReport): string {
  const lines: string[] = [];

  const verdict = report.coastDown?.verdict ?? null;
  lines.push(
    `FTMS cw probe — ${verdict === null ? 'NOT MEASURED' : VERDICT_LINE[verdict]}`,
    '',
  );
  if (verdict === 'void') {
    lines.push(
      // The void run on #6 was nearly read as a negative. Say it in the output.
      'A void result is NOT a negative answer about cw. The trainer sheds',
      'resistance while freewheeling, so the cw legs and a dead actuator look',
      'identical. Believe the pedalled fallback below, or re-ride pedalled.',
      '',
    );
  }

  lines.push(...coastSection(report.coastDown));
  lines.push('');
  lines.push(...pedalledSection(report.pedalledCw));
  lines.push(
    '',
    `Lost writes: ${
      report.lostWriteSeqs.length === 0
        ? 'none'
        : report.lostWriteSeqs.join(', ')
    }`,
    '',
    // A recorded summary has to say what it was judged against, or the numbers
    // cannot be compared with a later run under different thresholds.
    `Judged at: control ratio ≥ ${CONTROL_MIN_RATIO} · cw decay ratio ≥ ${CW_MIN_RATIO} · coast ≥ ${MIN_COAST_SAMPLES} samples · bins ±${BIN_HALF_WIDTH_KPH} km/h · pedalled settle ${PEDALLED_SETTLE_MS / 1000}s`,
  );

  return lines.join('\n');
}

function coastSection(result: CoastDownResult | null): string[] {
  if (result === null) return ['Coast-down', '  not measured'];

  const lines = ['Coast-down'];
  lines.push(
    result.band === null
      ? '  no common speed band — the coasts never overlapped'
      : `  band ${result.band.fromKph.toFixed(1)} → ${result.band.toKph.toFixed(1)} km/h`,
  );

  // The mass-free comparison, and the one the verdict turns on.
  lines.push(
    `  decay ratio open/draft ${num(result.decayRatio, 3)} against a commanded ${num(result.commandedRatio, 3)}`,
    `  control ratio grade/open ${num(result.controlRatio, 2)}`,
  );

  for (const coast of result.coasts) {
    lines.push(
      `  ${coast.condition.padEnd(12)} cw ${coast.cw.toFixed(2)} grade ${coast.gradePct}%  ` +
        `${coast.peakSpeedKph.toFixed(1)}→${coast.troughSpeedKph.toFixed(1)} km/h  ` +
        `band ${num(coast.bandSecs, 1)} s  decay ${num(coast.decayPerM, 5)}  residual ${num(coast.fitResidual, 7)}`,
    );
  }

  lines.push('  deceleration km/h/s by speed (open / draft / control)');
  for (const bin of result.bins) {
    lines.push(
      `    ${String(bin.speedKph).padStart(2)} km/h  ` +
        `${num(bin.byCondition.openCw, 2)} / ${num(bin.byCondition.draftCw, 2)} / ${num(bin.byCondition.gradeControl, 2)}`,
    );
  }

  return lines;
}

function pedalledSection(result: PedalledCwResult | null): string[] {
  if (result === null) return ['Pedalled fallback', '  not measured'];

  return [
    'Pedalled fallback (rider in the loop — the weaker instrument)',
    `  cw ${result.highCw.toFixed(2)} → ${result.lowCw.toFixed(2)}: ${num(result.deltaWatts, 1)} W`,
    `  watts ${num(result.meanWattsHighCw, 0)} → ${num(result.meanWattsLowCw, 0)} at speed ${num(result.meanSpeedHighCwKph, 1)} → ${num(result.meanSpeedLowCwKph, 1)} km/h`,
    `  perceptible: felt ${result.perceivedSteps}/${result.steps} steps`,
  ];
}

function num(value: number | null, places: number): string {
  return value === null ? '—' : value.toFixed(places);
}
```

- [ ] **Step 4: Run the tests**

Run: `npm test -- probe && npm run typecheck && npm run lint`
Expected: PASS. `typecheck` still fails in `ProbeSession.ts` on nullable `params` — Task 7 fixes it.

- [ ] **Step 5: Commit**

```bash
git add probe/trace.ts probe/__tests__/trace.test.ts
git commit -m "$(cat <<'EOF'
docs: rewrite the probe summary around the cw verdict

Leads with the verdict, then the decay ratio against the commanded ratio,
then every coast and the per-speed deceleration table.

A void verdict prints a paragraph saying it is not a negative answer. The
run on #6 was nearly read as one, and the summary is what gets pasted
onto the issue — the caveat has to travel with the number, not sit in a
research doc beside it.

The thresholds are printed too. A recorded summary that does not name
what it was judged against cannot be compared with a later run.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 7: Teach the session cue-only steps

`ProbeSession` currently assumes every step writes. Two now do not: the stop cue and the release. This is the task that makes `npm run typecheck` green again.

Not unit-tested — it is BLE I/O against hardware that cannot be usefully faked. Verified by typecheck, lint, and a ride.

**Files:**
- Modify: `probe/ProbeSession.ts`

**Interfaces:**
- Consumes: `ProbeStep.params: SimulationParameters | null`, `ProbeAsk`, `DEFAULT_PROBE_CONFIG.openCw` from Task 2.
- Produces: `ProbeSessionState` gains `awaitingFelt: boolean`; `ProbeSession` gains `felt(): void`.

- [ ] **Step 1: Handle a step with nothing to write**

In `performStep`, split the cue-only path off before the sequence number is claimed — a cue-only step must not consume a `seq`, or the lost-write analysis would report it as a write that never got an ack.

```ts
  private async performStep(step: ProbeStep, index: number): Promise<void> {
    if (this.state.phase !== step.phase) {
      this.record({ t: this.elapsed(), kind: 'phase', phase: step.phase });
    }

    // A cue-only step: the parameters already in force must stay in force, and
    // re-writing them would issue a payload identical to its predecessor.
    if (step.params === null) {
      this.record({ t: this.elapsed(), kind: 'cue', text: step.cue });
      this.patch({
        phase: step.phase,
        cue: step.cue,
        stepIndex: index + 1,
        awaitingFelt: false,
      });
      return;
    }

    const seq = this.seq++;
    const payload = setSimulationParameters(step.params);
    this.record({
      t: this.elapsed(),
      kind: 'write',
      seq,
      phase: step.phase,
      params: step.params,
      payload,
      ...(step.condition === undefined ? {} : { condition: step.condition }),
    });

    if (step.ask) this.askSeq = seq;
    this.patch({
      phase: step.phase,
      cue: step.cue,
      stepIndex: index + 1,
      writes: this.state.writes + 1,
      awaitingFelt: step.ask !== undefined,
    });

    const startedAt = now();
    try {
      await this.writeControlPoint(payload);
      this.record({
        t: this.elapsed(),
        kind: 'writeAck',
        seq,
        roundTripMs: Math.round(now() - startedAt),
      });
    } catch (e) {
      this.record({
        t: this.elapsed(),
        kind: 'writeError',
        seq,
        roundTripMs: Math.round(now() - startedAt),
        message: e instanceof Error ? e.message : String(e),
      });
      this.patch({ writeErrors: this.state.writeErrors + 1 });
    }
  }
```

- [ ] **Step 2: Restore the FELT IT tap for the pedalled phase**

Task 1 deleted it with the grade half; the pedalled fallback needs it back, without the rating machinery.

Add to the class:

```ts
  /** The write the rider is currently being asked to react to. */
  private askSeq: number | null = null;

  /** The rider felt the resistance change. Timed against the write in force. */
  felt(): void {
    if (this.askSeq === null || !this.state.awaitingFelt) return;
    this.record({ t: this.elapsed(), kind: 'felt', seq: this.askSeq });
    this.patch({ awaitingFelt: false });
  }
```

Add `awaitingFelt: boolean` to `ProbeSessionState` with the comment `/** The rider owes a FELT IT tap for the write in force. */`, and `awaitingFelt: false` to `INITIAL_STATE`. Reset `this.askSeq = null` in `start()` alongside `this.seq = 0`. In `finish()`, add `awaitingFelt: false` to the final `patch`.

- [ ] **Step 3: Point the teardown at the renamed config field**

`finish()` already flattens the trainer and calls `stopControl` — that is now the only thing that hands the trainer back, since `release` no longer writes. Confirm it reads:

```ts
        await this.writeControlPoint(
          setSimulationParameters({
            windSpeedMps: 0,
            gradePct: 0,
            crr: DEFAULT_PROBE_CONFIG.crr,
            cw: DEFAULT_PROBE_CONFIG.openCw,
          }),
        );
        await this.writeControlPoint(stopControl());
```

Update the class doc comment to say so: the scripted protocol never returns the trainer to flat, `finish()` does, and it runs on an abort too.

- [ ] **Step 4: Restore `felt` on the hook**

In `probe/useProbeSession.ts`, add back to the returned object:

```ts
    felt: useCallback(() => session.felt(), [session]),
```

- [ ] **Step 5: Verify**

Run: `npm test && npm run typecheck && npm run lint`
Expected: all pass, with `app/dev/ftmsProbe.tsx` the only thing left to rebuild.

- [ ] **Step 6: Commit**

```bash
git add probe/ProbeSession.ts probe/useProbeSession.ts
git commit -m "$(cat <<'EOF'
feat: let the probe session run steps that write nothing

The stop cue and the release carry no parameters. A cue-only step records
a cue event, moves the display on, and claims no sequence number — taking
one would make it look like a write that never got an ack, which is the
worst outcome the lost-write analysis reports.

Handing the trainer back is now finish()'s job alone. That is strictly
safer than the scripted release it replaces, because finish() also runs
on an abort.

The FELT IT tap comes back for the pedalled fallback, without the rating
machinery the grade spikes needed.

Not unit-tested: BLE I/O against hardware that cannot be usefully faked.
Proven by a ride, not by a green run.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 8: Get traces off the device

Traces have been written to `Paths.document/ftms-probe/` since #6 and have never been readable off the device. #18 asks that the raw payloads stay re-interpretable, and the 2026-08-02 KICKR trace is still sitting there — its speed samples carry 0.01 km/h resolution that the printed summary rounded to whole units, so it may settle the flywheel-versus-model question with no further riding.

`Share` from `react-native` is already imported by the probe screen and takes a file URL on iOS. No new dependency and no native rebuild, which matters for a rig meant to be deleted.

**Files:**
- Modify: `probe/useProbeSession.ts`

**Interfaces:**
- Consumes: `Directory`, `File`, `Paths` from `expo-file-system` (already imported).
- Produces: `listTraces(): TraceFile[]` and `type TraceFile = { name: string; uri: string }`, exported from `probe/useProbeSession.ts`.

- [ ] **Step 1: List saved traces**

Add to `probe/useProbeSession.ts`, above the hook:

```ts
export interface TraceFile {
  name: string;
  uri: string;
}

/**
 * Every trace saved on this device, newest first. Traces are named from an ISO
 * timestamp, so lexical order is chronological order.
 *
 * Exists because #18 asks that the raw payloads stay re-interpretable and, up
 * to now, nothing could read them back off the phone. The 2026-08-02 KICKR run
 * is one of these files: its speed samples carry 0.01 km/h, which the printed
 * summary rounded away.
 */
export function listTraces(): TraceFile[] {
  const directory = new Directory(Paths.document, TRACE_DIR);
  if (!directory.exists) return [];

  return directory
    .list()
    .filter((entry): entry is File => entry instanceof File)
    .filter((file) => file.name.endsWith('.jsonl'))
    .map((file) => ({ name: file.name, uri: file.uri }))
    .sort((a, b) => b.name.localeCompare(a.name));
}
```

- [ ] **Step 2: Verify**

Run: `npm run typecheck && npm run lint`
Expected: pass. If `Directory.list()` has a different shape in the installed `expo-file-system` version, check the package's types and adapt — the contract this task must deliver is `TraceFile[]`, newest first.

- [ ] **Step 3: Commit**

```bash
git add probe/useProbeSession.ts
git commit -m "$(cat <<'EOF'
feat: list the probe traces saved on the device

Traces have been written since #6 and have never been readable off the
phone. #18 asks that raw payloads stay re-interpretable, which they are
not if nothing can reach them.

Newest first, by name — traces are named from an ISO timestamp, so
lexical order is chronological.

This also reaches the 2026-08-02 KICKR run still sitting in the document
directory. Its speed samples carry 0.01 km/h; the printed summary rounded
them to whole units, and that rounding is the only reason the
flywheel-versus-model question is still open.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 9: Rebuild the probe screen

The screen has to carry a coast the rider cannot look away from — the stop cue is the one instruction that must land on time — plus the FELT IT tap for the pedalled phase, and the trace list.

Not unit-tested, in keeping with the rest of the rig's BLE half.

**Files:**
- Modify: `app/dev/ftmsProbe.tsx`
- Modify: `app/(tabs)/settings.tsx:48-60`
- Modify: `probe/ProbeSession.ts` (adds `coasting` to `ProbeSessionState`)

**Interfaces:**
- Consumes: `useProbeSession` (with `felt`), `listTraces`, `TraceFile`, `probeDurationMs`, `DEFAULT_PROBE_CONFIG`.
- Produces: nothing consumed elsewhere.

- [ ] **Step 1: Retarget the header and the pre-run blurb**

In `app/dev/ftmsProbe.tsx`, update the file doc comment to cite #18 and the coast-down, change `kicker` to `Dev · issue #18`, and replace the pre-run text so the rider knows what they are in for before they start:

```tsx
<Text style={styles.muted}>
  {`About ${Math.round(probeDurationMs() / 60000)} minutes. ${DEFAULT_PROBE_CONFIG.coastOrder.length} hard spin-ups to ${DEFAULT_PROBE_CONFIG.targetSpeedKph} km/h, each followed by a full stop — sit still and let it coast until told otherwise. Fixed gear throughout.`}
</Text>
```

- [ ] **Step 2: Make the stop cue unmissable**

The cue text is the whole instrument during a coast. Replace the running block's cue with a version that goes full-bleed and inverts when a coast is in force:

```tsx
{state.status === 'running' ? (
  <View style={styles.run}>
    <Text style={styles.phase}>
      {`${state.phase}  ·  ${state.stepIndex}/${state.stepCount}  ·  ${clock(elapsedMs)}`}
    </Text>

    <View style={[styles.cueCard, state.coasting && styles.cueCardActive]}>
      <Text style={[styles.cue, state.coasting && styles.cueActive]}>
        {state.cue}
      </Text>
    </View>

    <Pressable
      onPress={felt}
      disabled={!state.awaitingFelt}
      accessibilityRole="button"
      accessibilityLabel="Felt it"
      style={[styles.felt, !state.awaitingFelt && styles.disabled]}
    >
      <Text style={styles.feltText}>FELT IT</Text>
    </Pressable>

    <Text style={styles.muted}>
      {`${state.writes} writes · ${state.writeErrors} rejected`}
    </Text>

    <Pressable
      onPress={abort}
      accessibilityRole="button"
      accessibilityLabel="Stop probe"
      style={styles.secondary}
    >
      <Text style={styles.secondaryText}>Stop and save</Text>
    </Pressable>
  </View>
) : null}
```

`state.coasting` does not exist yet. Add it to `ProbeSessionState` in `probe/ProbeSession.ts` with the comment `/** A coast is in force: the rider must stay still. */`, default `false` in `INITIAL_STATE`, and set it in `performStep`'s cue-only branch as `coasting: step.phase === 'coastDown'` — and to `false` in the writing branch and in `finish()`.

Add the styles:

```ts
  cueCard: {
    backgroundColor: HUD.surface,
    borderRadius: 18,
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  cueCardActive: { backgroundColor: HUD.accent },
  cueActive: { color: HUD.ink, fontSize: 34, lineHeight: 42 },
```

and restore the `felt` / `feltText` styles Task 1 deleted:

```ts
  felt: {
    alignItems: 'center',
    backgroundColor: HUD.accent,
    borderRadius: 18,
    justifyContent: 'center',
    paddingVertical: 32,
  },
  feltText: {
    color: HUD.ink,
    fontFamily: HUD_MONO,
    fontSize: 24,
    letterSpacing: 3,
  },
```

- [ ] **Step 3: Add the trace list and file sharing**

Add to the imports:

```tsx
import { listTraces, useProbeSession, type TraceFile } from '@/probe/useProbeSession';
```

Add state and a load, refreshed whenever a run finishes so the new trace appears:

```tsx
const [traces, setTraces] = useState<TraceFile[]>([]);

useEffect(() => {
  if (state.status === 'idle' || state.status === 'finished') {
    setTraces(listTraces());
  }
}, [state.status]);
```

Add the list to the idle block, below the Start button:

```tsx
{traces.length > 0 ? (
  <View style={styles.field}>
    <Text style={styles.label}>Saved traces</Text>
    {traces.map((trace) => (
      <Pressable
        key={trace.uri}
        onPress={() => Share.share({ url: trace.uri })}
        accessibilityRole="button"
        accessibilityLabel={`Share ${trace.name}`}
        style={styles.secondary}
      >
        <Text style={styles.secondaryText}>{trace.name}</Text>
      </Pressable>
    ))}
  </View>
) : null}
```

And on the finished block, share the raw trace alongside the summary:

```tsx
<Pressable
  onPress={() => Share.share({ url: result.path })}
  accessibilityRole="button"
  accessibilityLabel="Share raw trace"
  style={styles.secondary}
>
  <Text style={styles.secondaryText}>Share raw trace</Text>
</Pressable>
```

`save()` already returns `file.uri`, which is a `file://` URL, so it can go straight into `Share.share({ url })`.

- [ ] **Step 4: Retarget the settings link**

In `app/(tabs)/settings.tsx:48-60`, the `__DEV__` block still says "FTMS response probe". Change the label and the accessibility label only — leave the `Pressable`, the route and the styles exactly as they are.

```tsx
          {__DEV__ ? (
            <Pressable
              onPress={() => router.push('/dev/ftmsProbe')}
              accessibilityRole="button"
              accessibilityLabel="FTMS cw probe"
              style={({ pressed }) => [
                styles.profilePill,
                pressed && styles.profilePillPressed,
              ]}
            >
              <Text style={styles.profilePillText}>FTMS cw probe</Text>
            </Pressable>
          ) : null}
```

- [ ] **Step 5: Verify**

Run: `npm test && npm run typecheck && npm run lint`
Expected: all pass.

Then verify on hardware, because nothing above proves the rig works:

```bash
npx expo run:ios
```

Never Expo Go. Bluetooth LE does not exist on the iOS Simulator, so this needs a device with the trainer paired. Walk the screen: the trace list appears and shares a file, the start blurb reads correctly, the cue card inverts on a coast, and FELT IT enables only during the pedalled phase.

- [ ] **Step 6: Commit**

```bash
git add app/dev/ftmsProbe.tsx app/\(tabs\)/settings.tsx probe/ProbeSession.ts
git commit -m "$(cat <<'EOF'
feat: rebuild the probe screen around the coast

The stop cue is the one instruction that has to land on time, so it takes
the whole screen and inverts while a coast is in force. Everything else
on the running view is secondary to it.

The idle screen lists saved traces and shares them as files, which is how
the raw payloads #18 asks for finally leave the device — including the
2026-08-02 KICKR run.

FELT IT returns for the pedalled fallback only.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 10: Rewrite the README

`probe/README.md` still describes the #6 rig — the phase table, the rating scale, the `cw` HONOURED/NOT HONOURED watts comparison. Everything in it is now wrong. It is also where the rider learns how to ride the thing, and a coast-down asks something a rider will not guess.

**Files:**
- Modify: `probe/README.md`

**Interfaces:**
- Consumes: everything. Produces: nothing.

- [ ] **Step 1: Replace the file**

```markdown
# `probe/` — throwaway `cw` coast-down harness

Exists to answer [issue #18](https://github.com/Scott-Andermann/wattsUp/issues/18): does a real
trainer compute a drag term from the `cw` we send? Decision 7 of the racing map — drafting by
`cw` modulation — does not survive a negative answer.

Supersedes the `cwProbe` phase built for [#6](https://github.com/Scott-Andermann/wattsUp/issues/6),
which was ridden on 2026-08-02 and came back **void**: an ~18 W effect measured against a rider
whose own output drifted 39 W across the comparison. See
`docs/research/ftms-trainer-response.md`, and the design in
`docs/superpowers/specs/2026-08-02-cw-coast-down-probe-design.md`.

**This is scaffolding, not a layer.** Delete `probe/`, `app/dev/ftmsProbe.tsx` and the
`__DEV__` link in `app/(tabs)/settings.tsx` once the numbers are recorded.

## The measurement

Spin the flywheel to 40 km/h, stop pedalling, and compare the decay curve at `cw` 0.40 against
`cw` 0.26. A coasting flywheel has no effort drift, no gear and no torque — the confound that
voided the first attempt is not present at all. The two legs separate by several seconds
through a 40 → 25 km/h band.

A third condition coasts at **grade 6 %** as a positive control. Without it a flat result is
unreadable: a trainer that sheds resistance while freewheeling produces exactly the curve a
trainer that ignores `cw` produces.

| Control leg bit? | `cw` legs differ? | Verdict |
|---|---|---|
| yes | yes | `cw` is HONOURED |
| yes | no | `cw` is NOT HONOURED |
| no | — | VOID — believe the pedalled fallback, not this |

Legs run **open, draft, control, control, draft, open**. Flywheel temperature rises and the
rider tires through the session; alternating ABABAB would land all of that drift on the
open-versus-draft difference, which is the measurement.

## Why it sits outside the layer table

`CLAUDE.md` would put the pure protocol under `game/`, the BLE driver under `services/` and the
hook under `hooks/`. Spread that way it stops being deletable, and a measurement rig that
outlives its measurement is worse than no rig.

It also deliberately does **not** go through `TrainerDevice` or `SensorRegistry`. Those pin `cw`
to `SIM_CW_KG_PER_M` and swallow the control-point round trip — the two things being measured.
`ProbeSession` opens its own GATT connection and writes opcode `0x11` itself.

## Riding it

Requires a real trainer. Bluetooth LE does not exist on the iOS Simulator, and the simulated
trainer is the wrong instrument — it would tell you about our own code, which is not the
question.

1. Pair the trainer in Settings → Devices at least once, so `loadLastDevice` has an id.
2. Settings → **FTMS cw probe** (`__DEV__` only).
3. Enter rider mass. It is recorded, not written — FTMS simulation mode has no mass field — but
   the trace is not comparable between riders without it.
4. Start, and ride about ten minutes.
5. **Hold one gear for the whole run.** Changing gear changes the flywheel speed the trainer is
   working against and makes the spin-ups incomparable.
6. On each spin-up, get to **40 km/h** and hold it. The band is derived from the slowest coast,
   so one weak spin-up narrows the comparison for every other leg.
7. When the screen inverts and says **STOP PEDALLING**, stop completely and sit still. Do not
   backpedal, do not soft-pedal, do not touch the brakes. The analyser finds the coast by
   looking for zero cadence and zero power, so a single pedal stroke truncates it.
8. In the pedalled phase at the end, hold **40 km/h by speed, not by cadence**, and tap FELT IT
   if you notice the resistance change.
9. Share the summary onto the issue, and share the raw trace off the device too.

`SensorRegistry` is disconnected on start — a trainer accepts one central at a time.

## Reading the output

- **Decay ratio against commanded ratio** is the load-bearing figure. Fitting `1/v = 1/v₀ +
  (k/m)·t` gives the retarding coefficient per unit effective mass, and the ratio between two
  legs cancels the mass — which matters because FTMS carries no mass field and the trainer never
  reports the one it assumes. A commanded 0.40/0.26 is 1.54; rolling resistance and bearing
  friction are shared by both legs and pull the measured ratio toward 1.
- **VOID is not a negative answer.** It means the coast-down could not read this trainer.
  Decision 7 must not be resolved on it.
- **Fit residual** says whether the reported speed is model-derived or flywheel-derived. An
  analytic decay fits with a residual near zero; a real flywheel carries mechanical noise.
- **Deceleration by speed bin** is where the design finding lives, independent of the trainer.
  Drag is cubic, so shelter that is worth having at crit speed may be worth nothing on a ramp.
- **The pedalled fallback is the weaker instrument** and is labelled so in the output. The rider
  is back in the loop. It exists for the VOID case, and it carries the one question a coasting
  flywheel cannot answer — whether the step is *perceptible*.

## What is tested and what is not

| File | Tested |
|---|---|
| `protocol.ts` | yes — phase order, counterbalancing, coast windows, no back-to-back duplicate payloads |
| `analysis.ts` | yes — coast detection, band timing, decay fit, verdict, bins, over synthetic traces |
| `trace.ts` | yes — JSONL round trip, torn-tail recovery, summary formatting |
| `ProbeSession.ts` | **no** — it is BLE I/O against hardware that cannot be faked usefully |
| `useProbeSession.ts` | **no** — thin glue over the above |

Do not report a probe change as working off a green test run. The rig is only proven by a ride.

## Known gaps

- **One trainer.** Everything measured so far is a belt-driven KICKR CORE. The research doc is
  explicit that none of it transfers to a motor-braked unit. Run a second if one is reachable
  and say so in the results if not.
- **The drag convention** — [#21](https://github.com/Scott-Andermann/wattsUp/issues/21). Our own
  `advanceVirtualSpeed` and the research docs disagree by a factor of two on absolute drag watts.
  It does not affect this measurement, which is built on ratios, but it does affect any draft
  curve tuned off the result.
```

- [ ] **Step 2: Verify the whole rig once more**

Run: `npm test && npm run typecheck && npm run lint`
Expected: all pass.

- [ ] **Step 3: Commit**

```bash
git add probe/README.md
git commit -m "$(cat <<'EOF'
docs: rewrite the probe README for the coast-down

The old file described #6's phase table, its rating scale and its watts
comparison. All of it is gone.

Most of the new file is riding instructions, because a coast-down asks
for things a rider will not guess: hold one gear the whole run, reach 40
on every spin-up because the band is set by the slowest one, and stop
completely rather than soft-pedalling, since the coast is found by
looking for zero cadence and zero power.

It also says in three places that VOID is not a negative answer, which is
the failure the last run came within one reading of.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
)"
```

---

## After the plan

The rig is not the deliverable — the answer is. Once this is merged:

1. **Ride it.** Ten minutes, one gear, six full stops.
2. Share the summary onto [#18](https://github.com/Scott-Andermann/wattsUp/issues/18) and the raw trace off the device.
3. Re-read the recovered 2026-08-02 trace for the flywheel-versus-model question, which may already be answerable from its 0.01 km/h speed samples.
4. Record the numbers in `docs/research/ftms-trainer-response.md`, replacing the "`cw` result is void" section.
5. Resolve or refute decision 7, then **delete `probe/`, `app/dev/ftmsProbe.tsx` and the `__DEV__` settings link.** A measurement rig that outlives its measurement is worse than no rig.

# Ride Sample Recorder Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Record per-tick watts/cadence/speed/hr and cumulative distance during every ride, and persist them to Firestore so rides can later be exported to Strava and charted.

**Architecture:** A pure recorder module buffers samples in memory, driven by the same `useRideClock` callback that already dispatches to the ride reducers. At ride end the buffer is packed into columnar chunk documents and written in one Firestore batch, after the ride outcome is already safe. The reducers are untouched — a sample log is I/O, not game state.

**Tech Stack:** TypeScript, React Native / Expo (expo-router), `@react-native-firebase/firestore`, `@tanstack/react-query`, Jest (`jest-expo` preset) with `@testing-library/react-native`.

Design spec: `docs/superpowers/specs/2026-07-28-ride-sample-recorder-design.md`

## Global Constraints

- Test files live in a `__tests__/` directory beside the code, named `<module>-test.ts`. This is enforced by the jest config; `.test.ts` will not run.
- Imports use the `@/` path alias for anything outside the current directory (e.g. `@/game/rideClock`).
- `game/` must not import from `services/`. `game/` is the pure model layer; `services/` is I/O. Shape types are duplicated structurally rather than imported across that boundary.
- Firestore rejects `undefined` field values. A field that should be absent must be omitted from the object, not set to `undefined`.
- Verification commands, run from the repo root: `npm test`, `npm run typecheck`, `npm run lint`.
- Do not add npm dependencies. Everything in this plan uses packages already in `package.json`.
- Samples are never recorded while a ride is paused. The invariant `samples.length === state.elapsedSec` must hold.

---

### Task 1: Widen the ride tick to carry the whole sensor reading

Today `useRideClock` resolves only watts and drops cadence, speed, and heart rate. `useFreshTick` re-implements the same staleness rule for the HUD. This task lifts one rule into `game/rideClock.ts` and gives both consumers the full reading.

**Files:**
- Modify: `game/rideClock.ts`
- Modify: `hooks/useRideClock.ts`
- Modify: `hooks/useFreshTick.ts`
- Modify: `hooks/useRideSession.ts:182-186`
- Modify: `hooks/useFreeRideSession.ts:72-74`
- Test: `game/__tests__/rideClock-test.ts` (rewrite the `resolveTickWatts` block)
- Test: `hooks/__tests__/useRideClock-test.ts` (update assertions)
- Test: `hooks/__tests__/useFreshTick-test.ts` (must pass unchanged)

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces: `ResolvedTick { watts: number; cadence: number | null; speedKph: number | null; hr: number | null; fresh: boolean }` and `TimestampedSample { watts: number; cadence?: number; speedKph?: number; hr?: number; atMs: number }` and `resolveTickSample(sample: TimestampedSample | null, nowMs: number, staleMs?: number): ResolvedTick`, all exported from `game/rideClock.ts`. `useRideClock`'s callback becomes `(tick: ResolvedTick, dt: number) => void`.

- [ ] **Step 1: Write the failing tests**

Replace the entire `describe("resolveTickWatts", ...)` block in `game/__tests__/rideClock-test.ts` with the block below. Leave the `describe("resolveTickDt", ...)` block exactly as it is. Update the import at the top of the file from `resolveTickWatts` to `resolveTickSample`.

```ts
describe("resolveTickSample", () => {
  const sample = {
    watts: 240,
    cadence: 90,
    speedKph: 32.5,
    hr: 148,
    atMs: 1000,
  };

  it("passes a fresh reading through whole", () => {
    expect(resolveTickSample(sample, 1500)).toEqual({
      watts: 240,
      cadence: 90,
      speedKph: 32.5,
      hr: 148,
      fresh: true,
    });
  });

  it("holds the reading right up to the staleness boundary", () => {
    expect(resolveTickSample(sample, 1000 + SAMPLE_STALE_MS).watts).toBe(240);
    expect(resolveTickSample(sample, 1000 + SAMPLE_STALE_MS).fresh).toBe(true);
  });

  it("zeroes watts and nulls every other channel once stale", () => {
    // A held-over cadence would read as still pedalling, exactly as a held-over
    // wattage would keep the effort budget burning.
    expect(resolveTickSample(sample, 1001 + SAMPLE_STALE_MS)).toEqual({
      watts: 0,
      cadence: null,
      speedKph: null,
      hr: null,
      fresh: false,
    });
  });

  it("reads a missing sample as not pedalling", () => {
    expect(resolveTickSample(null, 5000)).toEqual({
      watts: 0,
      cadence: null,
      speedKph: null,
      hr: null,
      fresh: false,
    });
  });

  it("floors negative watts at zero", () => {
    expect(resolveTickSample({ watts: -30, atMs: 1000 }, 1500).watts).toBe(0);
  });

  it("nulls channels the trainer does not report", () => {
    // FTMS only sends cadence and speed when the machine sets the matching
    // flag, and no trainer in this app reports heart rate at all.
    expect(resolveTickSample({ watts: 200, atMs: 1000 }, 1500)).toEqual({
      watts: 200,
      cadence: null,
      speedKph: null,
      hr: null,
      fresh: true,
    });
  });
});
```

In `hooks/__tests__/useRideClock-test.ts`, update the two assertions that check the callback payload:

```ts
// in "fires once per second with the last sample's watts"
expect(onTick).toHaveBeenLastCalledWith(
  { watts: 220, cadence: null, speedKph: null, hr: null, fresh: true },
  1,
);

// in "credits zero watts once the sample has gone stale"
expect(onTick).toHaveBeenLastCalledWith(
  { watts: 0, cadence: null, speedKph: null, hr: null, fresh: false },
  1,
);
```

Then add this new test to the same file:

```ts
it("forwards cadence, speed, and heart rate from the sample", async () => {
  const onTick = jest.fn();
  const full = {
    watts: 220,
    cadence: 88,
    speedKph: 31.2,
    hr: 145,
  } as SensorTick;
  await renderHook(() => useRideClock(full, true, onTick));

  await act(async () => {
    jest.advanceTimersByTime(1000);
  });

  expect(onTick).toHaveBeenLastCalledWith(
    { watts: 220, cadence: 88, speedKph: 31.2, hr: 145, fresh: true },
    1,
  );
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx jest --watchman=false game/__tests__/rideClock-test.ts hooks/__tests__/useRideClock-test.ts`

Expected: FAIL. `rideClock-test.ts` fails at import with `resolveTickSample is not a function` (or a TS error that it is not exported); `useRideClock-test.ts` fails with received `220, 1` instead of the object.

- [ ] **Step 3: Rewrite the resolver in `game/rideClock.ts`**

Delete `resolveTickWatts` and the existing `TimestampedSample` interface. Replace both with the following. Keep the file's top doc comment, `SAMPLE_STALE_MS`, `MAX_TICK_DT_SEC`, and `resolveTickDt` exactly as they are.

```ts
/**
 * The last reading a trainer sent, stamped with when it arrived.
 *
 * Structurally compatible with `SensorTick` plus `atMs`, but declared here
 * rather than imported: `game/` is the pure model layer and must not depend on
 * `services/`.
 */
export interface TimestampedSample {
  watts: number;
  cadence?: number;
  speedKph?: number;
  hr?: number;
  atMs: number;
}

/** A reading after the staleness rule has been applied to it. */
export interface ResolvedTick {
  watts: number;
  cadence: number | null;
  speedKph: number | null;
  hr: number | null;
  /** False once the last sample aged out — the rider stopped or the link dropped. */
  fresh: boolean;
}

const STALE: ResolvedTick = {
  watts: 0,
  cadence: null,
  speedKph: null,
  hr: null,
  fresh: false,
};

/**
 * What a tick carries. A silent trainer means zero power and no cadence, not
 * the last numbers it happened to send: holding stale values would keep the
 * effort budget burning, hide a shortfall from the crack detector, and write a
 * recording that claims the rider never stopped.
 */
export function resolveTickSample(
  sample: TimestampedSample | null,
  nowMs: number,
  staleMs: number = SAMPLE_STALE_MS,
): ResolvedTick {
  if (!sample) return { ...STALE };
  if (nowMs - sample.atMs > staleMs) return { ...STALE };

  return {
    watts: Math.max(0, sample.watts),
    cadence: sample.cadence ?? null,
    speedKph: sample.speedKph ?? null,
    hr: sample.hr ?? null,
    fresh: true,
  };
}
```

- [ ] **Step 4: Update `hooks/useRideClock.ts`**

Change the import, the `sampleRef` write, the callback type, and the call site:

```ts
import {
  resolveTickDt,
  resolveTickSample,
  type ResolvedTick,
  type TimestampedSample,
} from "@/game/rideClock";
import type { SensorTick } from "@/services/sensors/types";

const TICK_INTERVAL_MS = 1000;

export function useRideClock(
  lastTick: SensorTick | null,
  active: boolean,
  onTick: (tick: ResolvedTick, dt: number) => void,
): void {
  const sampleRef = useRef<TimestampedSample | null>(null);
  useEffect(() => {
    if (!lastTick) return;
    // Copied field by field rather than spread: SensorTick also carries `dt`,
    // which is the sensor's own reporting gap and has no meaning here.
    sampleRef.current = {
      watts: lastTick.watts,
      cadence: lastTick.cadence,
      speedKph: lastTick.speedKph,
      hr: lastTick.hr,
      atMs: Date.now(),
    };
  }, [lastTick]);
```

and further down, inside the interval:

```ts
      onTickRef.current(resolveTickSample(sampleRef.current, now), dt);
```

Leave the `onTickRef` block and the doc comment unchanged.

- [ ] **Step 5: Update `hooks/useFreshTick.ts` to share the rule**

Replace the body of the function. The exported `FreshTick` shape does not change, so `app/ride.tsx:193` and `app/freeRide.tsx:80` need no edits.

```ts
import { useEffect, useRef } from "react";

import { resolveTickSample } from "@/game/rideClock";
import type { SensorTick } from "@/services/sensors/types";

export interface FreshTick {
  watts: number;
  cadence: number | undefined;
  speedKph: number | undefined;
  /** False once the last sample aged out — the rider stopped or the link dropped. */
  fresh: boolean;
}

/**
 * The last trainer reading, but only while it is recent. Trainers go quiet when
 * the rider stops pedalling, so a held-over number would read as still riding.
 *
 * Shares `resolveTickSample` with the ride clock so the HUD and the recording
 * can never disagree about whether the rider is still going.
 */
export function useFreshTick(lastTick: SensorTick | null): FreshTick {
  const lastSampleAt = useRef(0);
  useEffect(() => {
    if (lastTick) lastSampleAt.current = Date.now();
  }, [lastTick]);

  const resolved = resolveTickSample(
    lastTick
      ? {
          watts: lastTick.watts,
          cadence: lastTick.cadence,
          speedKph: lastTick.speedKph,
          hr: lastTick.hr,
          atMs: lastSampleAt.current,
        }
      : null,
    Date.now(),
  );

  return {
    watts: resolved.watts,
    cadence: resolved.cadence ?? undefined,
    speedKph: resolved.speedKph ?? undefined,
    fresh: resolved.fresh,
  };
}
```

- [ ] **Step 6: Update both session hooks' tick callbacks**

In `hooks/useRideSession.ts`, replace the `useRideClock` call at line 182 and its comment:

```ts
  // hr rides along for the recorder's benefit; the reducer still ignores it,
  // and no FTMS trainer in this app reports it today.
  useRideClock(lastTick, !ended, (tick, dt) =>
    dispatch({ type: 'tick', watts: tick.watts, hr: tick.hr ?? 0, dt }),
  );
```

In `hooks/useFreeRideSession.ts`, replace the `useRideClock` call at line 72:

```ts
  useRideClock(lastTick, !ended, (tick, dt) =>
    dispatch({ type: 'tick', watts: tick.watts, dt }),
  );
```

- [ ] **Step 7: Run the full suite and the typechecker**

Run: `npm test`
Expected: PASS, all suites. `hooks/__tests__/useFreshTick-test.ts` must pass without having been edited — if it fails, the refactor changed HUD behaviour and needs fixing rather than the test.

Run: `npm run typecheck`
Expected: no output, exit 0.

- [ ] **Step 8: Commit**

```bash
git add game/rideClock.ts hooks/useRideClock.ts hooks/useFreshTick.ts hooks/useRideSession.ts hooks/useFreeRideSession.ts game/__tests__/rideClock-test.ts hooks/__tests__/useRideClock-test.ts
git commit -m "refactor: resolve the whole sensor reading on each ride tick"
```

---

### Task 2: The recorder module

A pure buffer. No React, no Firestore, no clock of its own.

**Files:**
- Create: `game/rideRecorder.ts`
- Test: `game/__tests__/rideRecorder-test.ts`

**Interfaces:**
- Consumes: `ResolvedTick` from `game/rideClock.ts` (Task 1).
- Produces: `RideSample`, `RideRecording`, `RideRecorder`, and `createRideRecorder(startedAtMs: number): RideRecorder`, all exported from `game/rideRecorder.ts`.

- [ ] **Step 1: Write the failing test**

Create `game/__tests__/rideRecorder-test.ts`:

```ts
import type { ResolvedTick } from "@/game/rideClock";
import { createRideRecorder } from "@/game/rideRecorder";

const START = 1_700_000_000_000;

const reading = (over: Partial<ResolvedTick> = {}): ResolvedTick => ({
  watts: 200,
  cadence: 90,
  speedKph: 36,
  hr: 140,
  fresh: true,
  ...over,
});

/** Drive `seconds` of 1Hz riding from `START`, one sample per second. */
const rideFor = (
  recorder: ReturnType<typeof createRideRecorder>,
  seconds: number,
  tick: ResolvedTick = reading(),
) => {
  for (let i = 1; i <= seconds; i++) {
    recorder.record(tick, 1, START + i * 1000);
  }
};

describe("createRideRecorder", () => {
  it("records one sample per call", () => {
    const recorder = createRideRecorder(START);
    rideFor(recorder, 10);
    expect(recorder.snapshot().samples).toHaveLength(10);
  });

  it("stamps samples as offsets from the recording start", () => {
    const recorder = createRideRecorder(START);
    rideFor(recorder, 3);
    expect(recorder.snapshot().samples.map((s) => s.tMs)).toEqual([
      1000, 2000, 3000,
    ]);
  });

  it("leaves a gap in the offsets when recording skipped a stretch", () => {
    // What a pause looks like from in here: the caller simply does not call.
    const recorder = createRideRecorder(START);
    recorder.record(reading(), 1, START + 1000);
    recorder.record(reading(), 1, START + 61_000);
    expect(recorder.snapshot().samples.map((s) => s.tMs)).toEqual([1000, 61_000]);
  });

  it("integrates distance from speed", () => {
    // 36 kph is exactly 10 m/s, so 10 seconds is 100 metres.
    const recorder = createRideRecorder(START);
    rideFor(recorder, 10);
    expect(recorder.snapshot().distanceM).toBeCloseTo(100, 6);
  });

  it("carries cumulative distance on every sample", () => {
    const recorder = createRideRecorder(START);
    rideFor(recorder, 3);
    const distances = recorder.snapshot().samples.map((s) => s.distanceM);
    expect(distances[0]).toBeCloseTo(10, 6);
    expect(distances[2]).toBeCloseTo(30, 6);
  });

  it("scales distance by the tick's dt, not by sample count", () => {
    const recorder = createRideRecorder(START);
    recorder.record(reading(), 5, START + 5000);
    expect(recorder.snapshot().distanceM).toBeCloseTo(50, 6);
  });

  it("treats a trainer that reports no speed as covering no ground", () => {
    // A single NaN here would poison every later cumulative value.
    const recorder = createRideRecorder(START);
    rideFor(recorder, 10, reading({ speedKph: null }));
    const snapshot = recorder.snapshot();
    expect(snapshot.distanceM).toBe(0);
    expect(snapshot.samples.every((s) => Number.isFinite(s.distanceM))).toBe(true);
  });

  it("keeps null channels null rather than inventing zeroes", () => {
    const recorder = createRideRecorder(START);
    rideFor(recorder, 1, reading({ cadence: null, hr: null }));
    const [sample] = recorder.snapshot().samples;
    expect(sample.cadence).toBeNull();
    expect(sample.hr).toBeNull();
    expect(sample.watts).toBe(200);
  });

  it("reports the start it was given", () => {
    const recorder = createRideRecorder(START);
    rideFor(recorder, 1);
    expect(recorder.snapshot().startedAtMs).toBe(START);
  });

  it("hands out a snapshot the caller cannot write back into", () => {
    const recorder = createRideRecorder(START);
    rideFor(recorder, 2);
    const snapshot = recorder.snapshot();
    snapshot.samples.push(snapshot.samples[0]);
    expect(recorder.snapshot().samples).toHaveLength(2);
  });

  it("handles an hour of riding", () => {
    const recorder = createRideRecorder(START);
    rideFor(recorder, 3600);
    expect(recorder.snapshot().samples).toHaveLength(3600);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest --watchman=false game/__tests__/rideRecorder-test.ts`
Expected: FAIL — `Cannot find module '@/game/rideRecorder'`.

- [ ] **Step 3: Write the recorder**

Create `game/rideRecorder.ts`:

```ts
import type { ResolvedTick } from "@/game/rideClock";

/**
 * One second of a ride, as recorded.
 *
 * `null` means the sensor did not report that channel — distinct from zero,
 * which means it reported nothing happening.
 */
export interface RideSample {
  /** Offset from the recording's startedAtMs. Wall clock, so a pause is a gap. */
  tMs: number;
  watts: number;
  cadence: number | null;
  speedKph: number | null;
  hr: number | null;
  /** Cumulative metres at this sample. */
  distanceM: number;
}

export interface RideRecording {
  startedAtMs: number;
  samples: RideSample[];
  distanceM: number;
}

export interface RideRecorder {
  record(tick: ResolvedTick, dt: number, atMs: number): void;
  snapshot(): RideRecording;
}

const KPH_TO_MPS = 1000 / 3600;

/**
 * Buffers a ride's samples in memory for the persistence layer to write once
 * the ride ends.
 *
 * `atMs` is a parameter rather than a `Date.now()` call inside, so a test can
 * drive an hour of riding in a loop. The recorder has no clock and no opinion
 * about pauses: it records exactly the ticks it is handed, which is what keeps
 * `samples.length` equal to the reducer's `elapsedSec`.
 */
export function createRideRecorder(startedAtMs: number): RideRecorder {
  const samples: RideSample[] = [];
  let distanceM = 0;

  return {
    record(tick, dt, atMs) {
      // A trainer that clears the FTMS speed flag reports no speed at all.
      // Coercing to 0 keeps the running total finite; one NaN would corrupt
      // every cumulative value after it.
      distanceM += (tick.speedKph ?? 0) * KPH_TO_MPS * dt;

      samples.push({
        tMs: Math.round(atMs - startedAtMs),
        watts: tick.watts,
        cadence: tick.cadence,
        speedKph: tick.speedKph,
        hr: tick.hr,
        distanceM,
      });
    },

    snapshot() {
      return { startedAtMs, samples: [...samples], distanceM };
    },
  };
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx jest --watchman=false game/__tests__/rideRecorder-test.ts`
Expected: PASS, 12 tests.

- [ ] **Step 5: Commit**

```bash
git add game/rideRecorder.ts game/__tests__/rideRecorder-test.ts
git commit -m "feat: add a pure ride sample recorder"
```

---

### Task 3: Carry distance onto the ride outcome

Distance is a recording concern, so it reaches the commit through the options argument rather than through reducer state. It never touches burn or crack.

**Files:**
- Modify: `game/rideCommit.ts`
- Modify: `game/freeRideCommit.ts`
- Modify: `services/effortRecords.ts`
- Test: `game/__tests__/rideCommit-test.ts`
- Test: `game/__tests__/freeRideCommit-test.ts`
- Test: `services/__tests__/effortRecords-test.ts`

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces: `BuildRideCommitOptions` gains a required `distanceM: number`. `RideCommit` gains a required `distanceM: number`. `StoredRideOutcome` gains an optional `distanceM?: number`.

- [ ] **Step 1: Write the failing tests**

In `game/__tests__/rideCommit-test.ts`, change the shared options constant and add a test:

```ts
const options = {
  rideId: "ride-1",
  ftpAtRide: FTP,
  endedAtMs: NOW,
  distanceM: 12_345,
};
```

```ts
it("carries the distance the recorder measured", () => {
  // Distance comes from the recorder, not the reducer: no game rule reads it.
  const commit = buildRideCommit(ride(start(), 300, 300), options);
  expect(commit.distanceM).toBe(12_345);
});
```

In `game/__tests__/freeRideCommit-test.ts`, make the same options change and add the same test, adapted:

```ts
const options = {
  rideId: "free-1",
  ftpAtRide: FTP,
  endedAtMs: NOW,
  distanceM: 8_400,
};
```

```ts
it("carries the distance the recorder measured", () => {
  const commit = buildFreeRideCommit(ride(200, 600), options);
  expect(commit.distanceM).toBe(8_400);
});
```

In `services/__tests__/effortRecords-test.ts`, add `distanceM: 12_345,` to the `commit` fixture object (after `elapsedSec: 1800,`), and add a test inside the existing `commitRideOutcome` describe block:

```ts
it("persists the ride distance", async () => {
  await commitRideOutcome(commit);
  const call = setCalls.find((c) => c.path.includes("rideOutcomes"));
  expect(call?.data.distanceM).toBe(12_345);
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx jest --watchman=false game/__tests__/rideCommit-test.ts game/__tests__/freeRideCommit-test.ts services/__tests__/effortRecords-test.ts`
Expected: FAIL — `commit.distanceM` and `call.data.distanceM` are `undefined`.

- [ ] **Step 3: Add the field to `game/rideCommit.ts`**

Add to the `RideCommit` interface, after `elapsedSec`:

```ts
  /** Metres covered, integrated from trainer speed by the recorder. */
  distanceM: number;
```

Add to `BuildRideCommitOptions`:

```ts
export interface BuildRideCommitOptions {
  rideId: string;
  ftpAtRide: number;
  endedAtMs: number;
  /** From the recorder's snapshot. No game rule reads it. */
  distanceM: number;
}
```

Add to the returned object in `buildRideCommit`, after `elapsedSec: state.elapsedSec,`:

```ts
    distanceM: options.distanceM,
```

- [ ] **Step 4: Add the field to `game/freeRideCommit.ts`**

`buildFreeRideCommit` already takes the shared `BuildRideCommitOptions`, so only the returned object changes. Add after `elapsedSec: state.elapsedSec,`:

```ts
    distanceM: options.distanceM,
```

- [ ] **Step 5: Add the field to `services/effortRecords.ts`**

Add to the `StoredRideOutcome` type, inside the intersection:

```ts
  /**
   * Optional because rides recorded before the sample recorder existed have no
   * distance at all. Always written for new rides.
   */
  distanceM?: number;
```

Add to the `payload` object in `commitRideOutcome`, after `elapsedSec: commit.elapsedSec,`:

```ts
    distanceM: commit.distanceM,
```

- [ ] **Step 6: Run the tests to verify they pass**

Run: `npx jest --watchman=false game/__tests__/rideCommit-test.ts game/__tests__/freeRideCommit-test.ts services/__tests__/effortRecords-test.ts`
Expected: PASS.

Run: `npm run typecheck`
Expected: FAIL, with errors in `hooks/useRideSession.ts` and `hooks/useFreeRideSession.ts` reporting that `distanceM` is missing from the options argument. That is correct — Task 5 supplies it. Do not fix it here by passing a placeholder value.

- [ ] **Step 7: Commit**

```bash
git add game/rideCommit.ts game/freeRideCommit.ts services/effortRecords.ts game/__tests__/rideCommit-test.ts game/__tests__/freeRideCommit-test.ts services/__tests__/effortRecords-test.ts
git commit -m "feat: carry recorded distance onto the ride outcome"
```

---

### Task 4: Firestore persistence for samples

**Files:**
- Create: `services/userDoc.ts`
- Create: `services/rideSamples.ts`
- Modify: `services/effortRecords.ts:36-40` (use the shared helper)
- Test: `services/__tests__/rideSamples-test.ts`

**Interfaces:**
- Consumes: `RideRecording`, `RideSample` from `game/rideRecorder.ts` (Task 2).
- Produces: `saveRideSamples(rideId: string, recording: RideRecording): Promise<void>` and `loadRideSamples(rideId: string): Promise<RideRecording | null>` from `services/rideSamples.ts`, plus the constants `SAMPLES_PER_CHUNK` (3600) and `RIDE_SAMPLES_SCHEMA_VERSION` (1). Also `userDoc()` from `services/userDoc.ts`.

- [ ] **Step 1: Write the failing test**

Create `services/__tests__/rideSamples-test.ts`. The Firestore mock is built entirely inside the `jest.mock` factory for the same hoisting reason documented in `services/__tests__/effortRecords-test.ts` — a factory closing over module-scope consts hits a TDZ error.

```ts
jest.mock('@react-native-firebase/firestore', () => {
  const state = {
    docs: new Map<string, any>(),
    batchCommits: 0,
  };

  const makeDoc = (path: string): any => ({
    path,
    get: jest.fn(async () => ({
      exists: () => state.docs.has(path),
      data: () => state.docs.get(path),
    })),
    set: jest.fn(async (data: any) => {
      state.docs.set(path, data);
    }),
    collection: jest.fn((name: string) => makeCollection(`${path}/${name}`)),
  });

  const makeCollection = (path: string): any => {
    const collection: any = {
      doc: jest.fn((id: string) => makeDoc(`${path}/${id}`)),
      orderBy: jest.fn(() => collection),
      get: jest.fn(async () => ({
        docs: Array.from(state.docs.entries())
          .filter(([key]) => key.startsWith(`${path}/`))
          .map(([, value]) => value)
          .sort((a: any, b: any) => a.index - b.index)
          .map((value: any) => ({ data: () => value })),
      })),
    };
    return collection;
  };

  const mockFirestoreFn: any = jest.fn(() => ({
    collection: jest.fn((name: string) => makeCollection(name)),
    batch: jest.fn(() => {
      const writes: { path: string; data: any }[] = [];
      return {
        set: jest.fn((doc: any, data: any) => {
          writes.push({ path: doc.path, data });
        }),
        commit: jest.fn(async () => {
          state.batchCommits += 1;
          for (const write of writes) state.docs.set(write.path, write.data);
        }),
      };
    }),
  }));
  mockFirestoreFn.__state = state;

  return { __esModule: true, default: mockFirestoreFn };
});

jest.mock('@react-native-firebase/auth', () => ({
  getAuth: jest.fn(() => ({ currentUser: { uid: 'user-1' } })),
}));

import mockFirestoreDefault from '@react-native-firebase/firestore';

import type { RideRecording, RideSample } from '@/game/rideRecorder';
import {
  loadRideSamples,
  RIDE_SAMPLES_SCHEMA_VERSION,
  SAMPLES_PER_CHUNK,
  saveRideSamples,
} from '@/services/rideSamples';

const state: any = (mockFirestoreDefault as any).__state;
const docs: Map<string, any> = state.docs;

const START = 1_700_000_000_000;
const META_PATH = 'users/user-1/rideSamples/ride-1';

const sample = (i: number, over: Partial<RideSample> = {}): RideSample => ({
  tMs: (i + 1) * 1000,
  watts: 200 + i,
  cadence: 90,
  speedKph: 36,
  hr: 140,
  distanceM: (i + 1) * 10,
  ...over,
});

const recording = (count: number, over: Partial<RideSample> = {}): RideRecording => ({
  startedAtMs: START,
  samples: Array.from({ length: count }, (_, i) => sample(i, over)),
  distanceM: count * 10,
});

beforeEach(() => {
  docs.clear();
  state.batchCommits = 0;
  jest.clearAllMocks();
});

describe('saveRideSamples', () => {
  it('writes a meta doc describing the recording', async () => {
    await saveRideSamples('ride-1', recording(10));
    expect(docs.get(META_PATH)).toEqual({
      rideId: 'ride-1',
      schemaVersion: RIDE_SAMPLES_SCHEMA_VERSION,
      startedAtMs: START,
      sampleCount: 10,
      chunkCount: 1,
      distanceM: 100,
    });
  });

  it('packs samples into columns, not rows', async () => {
    await saveRideSamples('ride-1', recording(3));
    const chunk = docs.get(`${META_PATH}/chunks/0`);
    expect(chunk.tMs).toEqual([1000, 2000, 3000]);
    expect(chunk.watts).toEqual([200, 201, 202]);
    expect(chunk.index).toBe(0);
  });

  it('writes everything in one batch', async () => {
    await saveRideSamples('ride-1', recording(SAMPLES_PER_CHUNK * 2));
    expect(state.batchCommits).toBe(1);
  });

  it('keeps a full hour in a single chunk', async () => {
    await saveRideSamples('ride-1', recording(SAMPLES_PER_CHUNK));
    expect(docs.get(META_PATH).chunkCount).toBe(1);
    expect(docs.has(`${META_PATH}/chunks/1`)).toBe(false);
  });

  it('splits one sample past the boundary into a second chunk', async () => {
    await saveRideSamples('ride-1', recording(SAMPLES_PER_CHUNK + 1));
    expect(docs.get(META_PATH).chunkCount).toBe(2);
    expect(docs.get(`${META_PATH}/chunks/0`).tMs).toHaveLength(SAMPLES_PER_CHUNK);
    expect(docs.get(`${META_PATH}/chunks/1`).tMs).toHaveLength(1);
  });

  it('omits a column no sensor ever reported', async () => {
    // Firestore rejects undefined values, so an absent channel must be an
    // absent field rather than a column of nulls.
    await saveRideSamples('ride-1', recording(5, { hr: null, cadence: null }));
    const chunk = docs.get(`${META_PATH}/chunks/0`);
    expect('hr' in chunk).toBe(false);
    expect('cadence' in chunk).toBe(false);
    expect(chunk.speedKph).toHaveLength(5);
  });

  it('keeps a column that dropped out only partway', async () => {
    const partial = recording(3);
    partial.samples[1].hr = null;
    await saveRideSamples('ride-1', partial);
    expect(docs.get(`${META_PATH}/chunks/0`).hr).toEqual([140, null, 140]);
  });

  it('writes nothing at all for a ride with no samples', async () => {
    await saveRideSamples('ride-1', recording(0));
    expect(docs.size).toBe(0);
    expect(state.batchCommits).toBe(0);
  });
});

describe('loadRideSamples', () => {
  it('round-trips a recording', async () => {
    const original = recording(5);
    await saveRideSamples('ride-1', original);
    expect(await loadRideSamples('ride-1')).toEqual(original);
  });

  it('round-trips across a chunk boundary in order', async () => {
    const original = recording(SAMPLES_PER_CHUNK + 2);
    await saveRideSamples('ride-1', original);
    const loaded = await loadRideSamples('ride-1');
    expect(loaded?.samples).toHaveLength(SAMPLES_PER_CHUNK + 2);
    expect(loaded?.samples.map((s) => s.tMs)).toEqual(
      original.samples.map((s) => s.tMs),
    );
  });

  it('restores omitted columns as nulls', async () => {
    await saveRideSamples('ride-1', recording(3, { hr: null }));
    const loaded = await loadRideSamples('ride-1');
    expect(loaded?.samples.every((s) => s.hr === null)).toBe(true);
  });

  it('returns null for a ride recorded before the recorder existed', async () => {
    expect(await loadRideSamples('ride-missing')).toBeNull();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest --watchman=false services/__tests__/rideSamples-test.ts`
Expected: FAIL — `Cannot find module '@/services/rideSamples'`.

- [ ] **Step 3: Extract the shared user-doc helper**

Create `services/userDoc.ts`:

```ts
import { getAuth } from '@react-native-firebase/auth';
import firestore from '@react-native-firebase/firestore';

/**
 * The signed-in rider's document, the root every per-user collection hangs off.
 * Throws rather than returning null: every caller is inside a ride or a profile
 * screen that cannot be reached signed out.
 */
export const userDoc = () => {
  const user = getAuth().currentUser;
  if (!user) throw new Error('User not authenticated');
  return firestore().collection('users').doc(user.uid);
};
```

In `services/effortRecords.ts`, delete the local `userDoc` definition (lines 36-40) and import the shared one instead:

```ts
import { userDoc } from '@/services/userDoc';
```

Leave every call site in that file unchanged — the name and behaviour are identical.

- [ ] **Step 4: Write the persistence service**

Create `services/rideSamples.ts`:

```ts
import firestore from '@react-native-firebase/firestore';

import type { RideRecording, RideSample } from '@/game/rideRecorder';
import { userDoc } from '@/services/userDoc';

/**
 * One hour of 1Hz riding per chunk document.
 *
 * Six columns of 3600 numbers is roughly 194KB, comfortably inside Firestore's
 * 1MB document ceiling. Without chunking a long ride would breach that ceiling
 * and fail the write after the ride was already over.
 */
export const SAMPLES_PER_CHUNK = 3600;

/** Bumped when the stored shape changes, so a reader can tell rather than guess. */
export const RIDE_SAMPLES_SCHEMA_VERSION = 1;

export interface RideSamplesMeta {
  rideId: string;
  schemaVersion: number;
  startedAtMs: number;
  sampleCount: number;
  chunkCount: number;
  distanceM: number;
}

/**
 * Samples stored column-per-channel rather than row-per-sample: Firestore
 * stores a field name with every map entry, so rows would repeat six key names
 * 3600 times an hour. Columns store each name once per chunk.
 *
 * A null inside a present column is a mid-ride dropout. An absent column means
 * the sensor never reported at all — `hr` until a heart-rate client exists.
 */
interface RideSamplesChunk {
  index: number;
  tMs: number[];
  watts: number[];
  distanceM: number[];
  cadence?: (number | null)[];
  speedKph?: (number | null)[];
  hr?: (number | null)[];
}

type NullableChannel = 'cadence' | 'speedKph' | 'hr';

/** Undefined when no sample in the slice carried the channel. */
const column = (
  samples: RideSample[],
  channel: NullableChannel,
): (number | null)[] | undefined => {
  const values = samples.map((sample) => sample[channel]);
  return values.some((value) => value !== null) ? values : undefined;
};

const packChunk = (samples: RideSample[], index: number): RideSamplesChunk => {
  const chunk: RideSamplesChunk = {
    index,
    tMs: samples.map((sample) => sample.tMs),
    watts: samples.map((sample) => sample.watts),
    distanceM: samples.map((sample) => sample.distanceM),
  };

  // Assigned only when present: Firestore rejects an explicit undefined.
  const cadence = column(samples, 'cadence');
  if (cadence) chunk.cadence = cadence;
  const speedKph = column(samples, 'speedKph');
  if (speedKph) chunk.speedKph = speedKph;
  const hr = column(samples, 'hr');
  if (hr) chunk.hr = hr;

  return chunk;
};

const unpackChunk = (chunk: RideSamplesChunk): RideSample[] =>
  chunk.tMs.map((tMs, i) => ({
    tMs,
    watts: chunk.watts[i],
    cadence: chunk.cadence?.[i] ?? null,
    speedKph: chunk.speedKph?.[i] ?? null,
    hr: chunk.hr?.[i] ?? null,
    distanceM: chunk.distanceM[i],
  }));

/**
 * Write a finished recording. One batch, so a reader never sees a meta document
 * whose chunks have not landed. Doc ids are fixed and the writes are sets, so
 * retrying a failed commit rewrites rather than duplicates.
 */
export const saveRideSamples = async (
  rideId: string,
  recording: RideRecording,
): Promise<void> => {
  if (recording.samples.length === 0) return;

  const rideDoc = userDoc().collection('rideSamples').doc(rideId);
  const batch = firestore().batch();
  const chunkCount = Math.ceil(recording.samples.length / SAMPLES_PER_CHUNK);

  const meta: RideSamplesMeta = {
    rideId,
    schemaVersion: RIDE_SAMPLES_SCHEMA_VERSION,
    startedAtMs: recording.startedAtMs,
    sampleCount: recording.samples.length,
    chunkCount,
    distanceM: recording.distanceM,
  };
  batch.set(rideDoc, meta);

  for (let index = 0; index < chunkCount; index++) {
    const slice = recording.samples.slice(
      index * SAMPLES_PER_CHUNK,
      (index + 1) * SAMPLES_PER_CHUNK,
    );
    batch.set(rideDoc.collection('chunks').doc(String(index)), packChunk(slice, index));
  }

  await batch.commit();
};

/** Null for any ride recorded before this collection existed. No migration. */
export const loadRideSamples = async (
  rideId: string,
): Promise<RideRecording | null> => {
  const rideDoc = userDoc().collection('rideSamples').doc(rideId);
  const metaSnapshot = await rideDoc.get();
  if (!metaSnapshot.exists()) return null;

  const meta = metaSnapshot.data() as RideSamplesMeta;
  const chunks = await rideDoc.collection('chunks').orderBy('index').get();

  const samples: RideSample[] = [];
  for (const doc of chunks.docs) {
    samples.push(...unpackChunk(doc.data() as RideSamplesChunk));
  }

  return { startedAtMs: meta.startedAtMs, samples, distanceM: meta.distanceM };
};
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx jest --watchman=false services/__tests__/rideSamples-test.ts services/__tests__/effortRecords-test.ts`
Expected: PASS. `effortRecords-test.ts` must still pass after the `userDoc` extraction — it exercises the same paths through the same mock.

- [ ] **Step 6: Commit**

```bash
git add services/userDoc.ts services/rideSamples.ts services/effortRecords.ts services/__tests__/rideSamples-test.ts
git commit -m "feat: persist ride samples as columnar Firestore chunks"
```

---

### Task 5: Wire the recorder into both ride sessions

**Files:**
- Modify: `hooks/useRideSession.ts`
- Modify: `hooks/useFreeRideSession.ts`
- Test: `hooks/__tests__/useFreeRideSession-test.ts`

**Interfaces:**
- Consumes: `createRideRecorder`, `RideRecorder`, `RideRecording` (Task 2); `distanceM` on `BuildRideCommitOptions` (Task 3); `saveRideSamples` (Task 4).
- Produces: `sampleError: string | null` on both `RideSession` and `FreeRideSession`.

- [ ] **Step 1: Write the failing tests**

In `hooks/__tests__/useFreeRideSession-test.ts`, add a mock for the new service beside the existing ones, near the top of the file with the other `jest.mock` calls:

```ts
const mockSaveRideSamples = jest.fn().mockResolvedValue(undefined);

jest.mock("@/services/rideSamples", () => ({
  saveRideSamples: (...args: unknown[]) => mockSaveRideSamples(...args),
}));
```

Add `mockSaveRideSamples.mockClear();` and `mockSaveRideSamples.mockResolvedValue(undefined);` to the existing `beforeEach`.

Then add this describe block at the end of the file. It uses the same `tick`, `wrapper`, and `flushProfileQuery` helpers already defined there.

```ts
describe("useFreeRideSession recording", () => {
  it("records one sample per ridden second and none while paused", async () => {
    // The invariant the whole design rests on: if the recorder and the reducer
    // ever disagree about how long the ride was, every derived chart and every
    // exported file is wrong.
    const { result } = await renderHook(() => useFreeRideSession(tick(200)), {
      wrapper,
    });
    await flushProfileQuery();

    await act(async () => {
      jest.advanceTimersByTime(10_000);
    });
    await act(async () => {
      result.current.pause();
    });
    await act(async () => {
      jest.advanceTimersByTime(30_000);
    });
    await act(async () => {
      result.current.resume();
    });
    await act(async () => {
      jest.advanceTimersByTime(5000);
    });
    await act(async () => {
      result.current.end();
    });
    await flushProfileQuery();

    const [, recording] = mockSaveRideSamples.mock.calls[0];
    expect(recording.samples).toHaveLength(result.current.elapsedSec);
    expect(recording.samples).toHaveLength(15);
  });

  it("leaves a wall-clock gap across the pause", async () => {
    const { result } = await renderHook(() => useFreeRideSession(tick(200)), {
      wrapper,
    });
    await flushProfileQuery();

    await act(async () => {
      jest.advanceTimersByTime(3000);
    });
    await act(async () => {
      result.current.pause();
    });
    await act(async () => {
      jest.advanceTimersByTime(30_000);
    });
    await act(async () => {
      result.current.resume();
    });
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    await act(async () => {
      result.current.end();
    });
    await flushProfileQuery();

    const [, recording] = mockSaveRideSamples.mock.calls[0];
    const offsets = recording.samples.map((s: { tMs: number }) => s.tMs);
    expect(offsets[offsets.length - 1] - offsets[2]).toBeGreaterThanOrEqual(30_000);
  });

  it("saves samples under the same ride id as the outcome", async () => {
    const { result } = await renderHook(() => useFreeRideSession(tick(200)), {
      wrapper,
    });
    await flushProfileQuery();

    await act(async () => {
      jest.advanceTimersByTime(5000);
    });
    await act(async () => {
      result.current.end();
    });
    await flushProfileQuery();

    const [rideId] = mockSaveRideSamples.mock.calls[0];
    expect(rideId).toBe(mockCommitOutcome.mock.calls[0][0].rideId);
  });

  it("passes the recorded distance to the outcome", async () => {
    const { result } = await renderHook(
      () => useFreeRideSession({ watts: 200, speedKph: 36 } as SensorTick),
      { wrapper },
    );
    await flushProfileQuery();

    // Stay inside SAMPLE_STALE_MS (4s). The hook is handed one tick object
    // whose identity never changes, so useRideClock stamps it once at mount and
    // the reading ages out after that — past four seconds the resolver nulls
    // speed and distance correctly stops accruing.
    await act(async () => {
      jest.advanceTimersByTime(3000);
    });
    await act(async () => {
      result.current.end();
    });
    await flushProfileQuery();

    // 36 kph is 10 m/s, so three ridden seconds is 30 metres.
    expect(mockCommitOutcome.mock.calls[0][0].distanceM).toBeCloseTo(30, 6);
  });

  it("still reports the ride as saved when only the samples fail", async () => {
    // The outcome is the source of truth. Telling the rider their ride was lost
    // because a supplementary write failed would be a lie.
    mockSaveRideSamples.mockRejectedValue(new Error("offline"));
    const { result } = await renderHook(() => useFreeRideSession(tick(200)), {
      wrapper,
    });
    await flushProfileQuery();

    await act(async () => {
      jest.advanceTimersByTime(5000);
    });
    await act(async () => {
      result.current.end();
    });
    await flushProfileQuery();

    expect(result.current.commitStatus).toBe("saved");
    expect(result.current.sampleError).toBe("offline");
  });

  it("does not save samples for a ride with no ticks", async () => {
    const { result } = await renderHook(() => useFreeRideSession(tick(200)), {
      wrapper,
    });
    await flushProfileQuery();

    await act(async () => {
      result.current.end();
    });
    await flushProfileQuery();

    expect(mockSaveRideSamples).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx jest --watchman=false hooks/__tests__/useFreeRideSession-test.ts`
Expected: FAIL — `mockSaveRideSamples.mock.calls[0]` is undefined, because nothing calls it yet.

- [ ] **Step 3: Wire `hooks/useFreeRideSession.ts`**

Add the imports:

```ts
import { createRideRecorder, type RideRecorder } from '@/game/rideRecorder';
import { saveRideSamples } from '@/services/rideSamples';
```

Add `sampleError` to the `FreeRideSession` interface, after `commitError`:

```ts
  /** Set when the ride saved but its recording did not. Never blocks the ride. */
  sampleError: string | null;
```

Move the `stateRef` declaration (currently at line 87, below the commit machinery) to sit directly above the `useRideClock` call, and add the recorder beside it:

```ts
  // `stateRef` keeps the commit effect off `state`, which changes every tick,
  // and lets the tick callback below read `paused` without re-subscribing.
  const stateRef = useRef(state);
  stateRef.current = state;

  // Lazy rather than useRef(createRideRecorder(Date.now())).current — that form
  // builds and discards a recorder on every render.
  const recorderRef = useRef<RideRecorder | null>(null);
  if (recorderRef.current === null) {
    recorderRef.current = createRideRecorder(Date.now());
  }
  const recorder = recorderRef.current;

  useRideClock(lastTick, !ended, (tick, dt) => {
    dispatch({ type: 'tick', watts: tick.watts, dt });
    // The reducer credits paused time to pausedSec and never advances
    // elapsedSec; skipping the record here keeps the two in step.
    if (!stateRef.current.paused) recorder.record(tick, dt, Date.now());
  });
```

Delete the old `stateRef` lines from their previous position, keeping the `committed` ref where it is.

Add the error state beside the existing ones:

```ts
  const [sampleError, setSampleError] = useState<string | null>(null);
```

Replace the body of `commit`:

```ts
  const commit = useCallback(async () => {
    setCommitStatus('saving');
    setCommitError(null);

    try {
      const recording = recorder.snapshot();
      const payload = buildFreeRideCommit(stateRef.current, {
        rideId,
        ftpAtRide: ftp,
        endedAtMs: Date.now(),
        distanceM: recording.distanceM,
      });
      await commitRideRecords(payload);
      await commitRideOutcome(payload);
      setCommitStatus('saved');

      // Samples are supplementary and deliberately last: the outcome is already
      // safe, so a failure here must not report the ride as lost. Doc ids are
      // fixed and the writes are sets, so retryCommit recovers it.
      try {
        await saveRideSamples(rideId, recording);
        setSampleError(null);
      } catch (e) {
        console.error('Failed to save ride samples', e);
        setSampleError(
          e instanceof Error ? e.message : 'Could not save this ride data',
        );
      }
    } catch (e) {
      setCommitStatus('error');
      setCommitError(e instanceof Error ? e.message : 'Could not save this ride');
    }
  }, [ftp, rideId, recorder]);
```

Add `sampleError,` to the returned object, after `commitError,`.

- [ ] **Step 4: Run the free-ride tests to verify they pass**

Run: `npx jest --watchman=false hooks/__tests__/useFreeRideSession-test.ts`
Expected: PASS, including the pre-existing tests in that file.

- [ ] **Step 5: Wire `hooks/useRideSession.ts` the same way**

Add the imports:

```ts
import { createRideRecorder, type RideRecorder } from '@/game/rideRecorder';
import { saveRideSamples } from '@/services/rideSamples';
```

Add to the `RideSession` interface, after `commitError`:

```ts
  /** Set when the ride saved but its recording did not. Never blocks the ride. */
  sampleError: string | null;
```

Move the `stateRef` declaration (currently at lines 227-228) above the `useRideClock` call at line 182, and add the recorder, replacing the existing call and its comment:

```ts
  // `stateRef` keeps the commit effect off `state`, which changes every tick,
  // and lets the tick callback below read `paused` without re-subscribing.
  const stateRef = useRef(state);
  stateRef.current = state;

  // Lazy rather than useRef(createRideRecorder(Date.now())).current — that form
  // builds and discards a recorder on every render.
  const recorderRef = useRef<RideRecorder | null>(null);
  if (recorderRef.current === null) {
    recorderRef.current = createRideRecorder(Date.now());
  }
  const recorder = recorderRef.current;

  useRideClock(lastTick, !ended, (tick, dt) => {
    // hr rides along for the recorder's benefit; the reducer still ignores it,
    // and no FTMS trainer in this app reports it today.
    dispatch({ type: 'tick', watts: tick.watts, hr: tick.hr ?? 0, dt });
    // The reducer credits paused time to pausedSec and never advances
    // elapsedSec; skipping the record here keeps the two in step.
    if (!stateRef.current.paused) recorder.record(tick, dt, Date.now());
  });
```

Delete the old `stateRef` lines from their previous position, keeping the `committed` ref and its comment.

Add the error state beside the existing ones:

```ts
  const [sampleError, setSampleError] = useState<string | null>(null);
```

In `commit`, leave the `isFtpRamp` early-return branch exactly as it is — a ramp writes no outcome, so samples would orphan. Replace only the code after it:

```ts
      const recording = recorder.snapshot();
      const payload = buildRideCommit(current, {
        rideId,
        ftpAtRide: ftp,
        endedAtMs: Date.now(),
        distanceM: recording.distanceM,
      });
      await commitRideRecords(payload);
      await commitRideOutcome(payload);
      setCommitStatus('saved');

      // Samples are supplementary and deliberately last: the outcome is already
      // safe, so a failure here must not report the ride as lost. Doc ids are
      // fixed and the writes are sets, so retryCommit recovers it.
      try {
        await saveRideSamples(rideId, recording);
        setSampleError(null);
      } catch (e) {
        console.error('Failed to save ride samples', e);
        setSampleError(
          e instanceof Error ? e.message : 'Could not save this ride data',
        );
      }
```

Add `recorder` to the `commit` callback's dependency array, so it reads `[ftp, rideId, isFtpRamp, queryClient, recorder]`.

Add `sampleError,` to the returned object, after `commitError,`.

- [ ] **Step 6: Run the full suite, typecheck, and lint**

Run: `npm test`
Expected: PASS, every suite.

Run: `npm run typecheck`
Expected: no output, exit 0. The `distanceM` errors from Task 3 are now resolved.

Run: `npm run lint`
Expected: no errors.

- [ ] **Step 7: Commit**

```bash
git add hooks/useRideSession.ts hooks/useFreeRideSession.ts hooks/__tests__/useFreeRideSession-test.ts
git commit -m "feat: record ride samples through both ride sessions"
```

---

## Manual verification

Automated tests never touch a real trainer or a real Firestore. After Task 5:

1. Rebuild the native app — BLE does not work under Expo Go:

   ```bash
   npx expo run:ios
   ```

2. Pair the trainer under **Settings → Devices**, ride for two or three minutes on the Just Ride tab, pause for thirty seconds partway through, then end the ride.
3. In the Firebase console, open `users/<your-uid>/rideSamples/<rideId>`. Check `sampleCount` roughly matches your ridden seconds (not wall-clock seconds — the pause is excluded), `chunkCount` is 1, and `distanceM` is plausible for the speed you rode.
4. Open the `chunks/0` document. Confirm `tMs` shows a gap of about thirty seconds where you paused, and that `hr` is absent while `watts` is present.
5. Open `users/<your-uid>/rideOutcomes/<rideId>` and confirm `distanceM` matches the meta document.

**If step 3 shows nothing and the app reported the ride as saved:** the Firestore rules in the console do not cover this path. Rules are not in the repo. Add `rideSamples` and its `chunks` subcollection, or widen to `match /users/{uid}/{document=**}`.

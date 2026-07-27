# Ride Gamification Layer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the pure logic/data layer that turns a structured wattsUp workout into a stage story with match-burn pacing, effort-structure personal records, and a learned capacity estimate.

**Architecture:** A single deterministic `rideReducer(state, action)` folds power samples into ride state; everything a future UI reads is a pure selector over that state. Story generation, capacity estimation, and Firestore persistence are separate boundary modules. A simulated power feed drives the reducer today and real BLE plugs into the identical seam later.

**Tech Stack:** TypeScript (strict), React Native 0.79 / Expo SDK 53, Jest via `jest-expo`, Firebase Firestore via `@react-native-firebase`.

## Global Constraints

- **TypeScript `strict: true`** is already on. All new code must compile clean under it.
- **No new runtime dependencies.** Only `jest-expo`, `jest`, `@types/jest` as devDependencies.
- **Everything in `/game` is pure.** No I/O, no network, no React imports. The single exception is `storyEmbellish.ts` (Task 13), which is explicitly isolated at the boundary.
- **No `Date.now()` inside `/game`.** Any time input is passed in as a parameter, so tests stay deterministic. Clock reads happen only in `/services` and UI callers.
- **Follow the existing Firestore pattern** from `services/firestore.ts`: `getAuth().currentUser`, throw `new Error('User not authenticated')` when absent, `firestore().collection('users').doc(user.uid)`, write with `{ merge: true }`, timestamps via `firestore.FieldValue.serverTimestamp()`.
- **Existing code style:** 2-space indent, double-quoted strings in `/app` and `/components`, single quotes in `/services`. Match the directory you are editing.
- **Path alias `@/*`** maps to the repo root and must be used for cross-directory imports.
- **Source of truth:** `docs/superpowers/specs/2026-07-24-ride-gamification-design.md`.

### Deliberate deviations from the spec (already reviewed)

These are intentional; do not "correct" them back:

1. **New module `game/durationBuckets.ts`.** The spec puts duration bucketing inside `effortSets.ts`, but `storySignature.ts` needs it too, which would be a circular import. Bucketing lives in its own leaf module that both import.
2. **`SetAccumulator.sampleCount` / `LandmarkAccumulator.sampleCount` renamed to `weightedSec`.** The field holds accumulated *seconds* (time-weighted averaging, robust to variable `dt`), so `sampleCount` would be actively misleading.
3. **`selectCapacityBracket` lives in `capacity.ts`, not `selectors.ts`.** It operates on ride *history*, which `RideState` does not contain.
4. **Persistence takes a flat `RideCommit` payload, not `RideState`.** A pure `buildRideCommit()` in `/game` derives it, so the Firestore layer never depends on reducer internals.
5. **A tick is attributed entirely to the landmark it began in.** No sub-tick splitting at landmark boundaries — at 1 Hz against multi-second landmarks the error is negligible, and splitting would complicate the reducer for no practical gain.

---

## File Structure

| File | Responsibility |
|---|---|
| `game/types.ts` | Shared domain types. No logic. |
| `game/durationBuckets.ts` | Snap raw seconds to standard training durations. |
| `game/storySignature.ts` | Stable workout hash, seeded RNG, %FTP resolution. |
| `game/storyGenerator.ts` | Archetype classification + `Stage` construction. |
| `game/effortSets.ts` | Group consecutive equal-duration work efforts into sets. |
| `game/effortBudget.ts` | Open-ended match-burn accumulator. |
| `game/crackDetector.ts` | Sustained-shortfall helpers. |
| `game/rideReducer.ts` | The fold: state + actions. |
| `game/selectors.ts` | Pure reads over `RideState`. |
| `game/capacity.ts` | Learned capacity bracket from ride history. |
| `game/rideCommit.ts` | Pure `RideState` → persistence payload. |
| `game/simulatedFeed.ts` | Dev/test power producer. |
| `game/storyEmbellish.ts` | Optional LLM flavor pass (isolated boundary). |
| `game/testing/helpers.ts` | Shared test fixtures and ride-driving helpers. Created in Task 2, extended in Task 7. Deliberately **outside** `__tests__/`, which Jest globs as test suites — a fixture module there fails the run with "Your test suite must contain at least one test." |
| `services/effortRecords.ts` | Firestore reads/writes for PRs + ride outcomes. |

**Test helpers are shared, not duplicated.** `game/testing/helpers.ts` holds the fixtures and
drive functions that more than one suite needs. Do not redefine them per test file. The one
exception is `effortSets-test.ts`, whose stateful `landmark()` builder is used by that suite
alone and stays local.

---

### Task 1: Test harness, shared types, duration bucketing

**Files:**
- Modify: `package.json`
- Create: `game/types.ts`
- Create: `game/durationBuckets.ts`
- Create: `game/__tests__/durationBuckets-test.ts`
- Modify: `app/(tabs)/build.tsx:17-23`

**Interfaces:**
- Consumes: nothing (first task).
- Produces: `LandmarkArchetype`, `RideInterval`, `Landmark`, `Stage`, `EffortSet`, `WORK_ARCHETYPES`, `isWorkArchetype(a)`, `bucketDuration(seconds): number`, `STANDARD_DURATIONS`, `BUCKET_TOLERANCE`.

- [ ] **Step 1: Install test dependencies**

Run:
```bash
npx expo install jest-expo jest @types/jest --dev
```
Expected: `package.json` gains `jest-expo`, `jest`, and `@types/jest` under `devDependencies`.

- [ ] **Step 2: Configure Jest in package.json**

Add a `test` script and a `jest` block. Note `"test": "jest"` (NOT `--watchAll`, which never exits and will hang an automated run); a separate `test:watch` covers interactive use.

In the `"scripts"` object, add:

```json
    "test": "jest",
    "test:watch": "jest --watchAll",
```

At the top level of `package.json` (sibling of `"scripts"`), add:

```json
  "jest": {
    "preset": "jest-expo",
    "moduleNameMapper": {
      "^@/(.*)$": "<rootDir>/$1"
    },
    "transformIgnorePatterns": [
      "node_modules/(?!((jest-)?react-native|@react-native(-community)?)|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-navigation|@react-navigation/.*|@sentry/react-native|native-base|react-native-svg)"
    ]
  },
```

The `moduleNameMapper` entry is required — `jest-expo` does not read `tsconfig.json` path aliases, and every module below imports via `@/game/...`.

- [ ] **Step 3: Write the failing test**

Create `game/__tests__/durationBuckets-test.ts`:

```ts
import { bucketDuration } from "@/game/durationBuckets";

describe("bucketDuration", () => {
  it("returns a standard duration unchanged", () => {
    expect(bucketDuration(240)).toBe(240);
  });

  it("snaps a near-miss up to the nearest standard duration", () => {
    expect(bucketDuration(243)).toBe(240);
  });

  it("snaps a near-miss down to the nearest standard duration", () => {
    expect(bucketDuration(236)).toBe(240);
  });

  it("leaves a duration outside tolerance unbucketed", () => {
    // 200s is 16.7% off 240 and 33% off 180 — outside the 10% tolerance of both.
    expect(bucketDuration(200)).toBe(200);
  });

  it("picks the closest bucket when two are within tolerance", () => {
    // 60 is within 10% of nothing else; 63 is within tolerance of 60 only.
    expect(bucketDuration(63)).toBe(60);
  });

  it("rounds a fractional unbucketed duration", () => {
    expect(bucketDuration(200.4)).toBe(200);
  });
});
```

- [ ] **Step 4: Run test to verify it fails**

Run: `npx jest game/__tests__/durationBuckets-test.ts`
Expected: FAIL — `Cannot find module '@/game/durationBuckets'`.

- [ ] **Step 5: Create the shared types**

Create `game/types.ts`:

```ts
export type LandmarkArchetype =
  | "warmup"
  | "climb"
  | "sprint"
  | "tempo"
  | "recovery"
  | "cooldown";

/** One row of the Build screen. Shared by the builder UI and the game layer. */
export interface RideInterval {
  id: string;
  duration: number; // seconds
  powerValue: number;
  powerType: "watts" | "percent";
  targetRpm?: number;
}

/** One interval rendered as a story beat. */
export interface Landmark {
  index: number;
  name: string;
  archetype: LandmarkArchetype;
  durationSec: number;
  targetWatts: number;
  isWork: boolean;
  flavor?: string;
}

export interface Stage {
  workoutSignature: string;
  theme: string;
  landmarks: Landmark[];
  totalDurationSec: number;
}

/**
 * A run of consecutive equal-duration work efforts, e.g. 4x2min.
 * `archetype` is metadata only and is deliberately NOT part of `patternKey`,
 * so "best 4x2min" stays unified across climb and sprint variants.
 */
export interface EffortSet {
  patternKey: string;
  reps: number;
  durationSec: number;
  landmarkIndices: number[];
  archetype: LandmarkArchetype;
}

export const WORK_ARCHETYPES: readonly LandmarkArchetype[] = [
  "climb",
  "sprint",
  "tempo",
];

export function isWorkArchetype(archetype: LandmarkArchetype): boolean {
  return WORK_ARCHETYPES.includes(archetype);
}
```

- [ ] **Step 6: Implement duration bucketing**

Create `game/durationBuckets.ts`:

```ts
/** Standard training effort durations, in seconds. */
export const STANDARD_DURATIONS: readonly number[] = [
  15, 30, 45, 60, 90, 120, 180, 240, 300, 480, 600, 1200,
];

/** A raw duration within this fraction of a standard duration snaps to it. */
export const BUCKET_TOLERANCE = 0.1;

/**
 * Snap a raw duration to the nearest standard training duration so that a
 * 4:00 and a 4:03 effort count as the same effort. Durations outside the
 * tolerance of every standard bucket keep their own (rounded) value.
 */
export function bucketDuration(seconds: number): number {
  let best: number | null = null;
  let bestDiff = Infinity;

  for (const standard of STANDARD_DURATIONS) {
    const diff = Math.abs(seconds - standard);
    if (diff <= standard * BUCKET_TOLERANCE && diff < bestDiff) {
      best = standard;
      bestDiff = diff;
    }
  }

  return best ?? Math.round(seconds);
}
```

- [ ] **Step 7: Run test to verify it passes**

Run: `npx jest game/__tests__/durationBuckets-test.ts`
Expected: PASS — 6 tests.

- [ ] **Step 8: Lift RideInterval out of the Build screen**

In `app/(tabs)/build.tsx`, delete the local interface (lines 17-23):

```ts
interface RideInterval {
  id: string;
  duration: number; // in seconds
  powerValue: number;
  powerType: "watts" | "percent";
  targetRpm?: number;
}
```

and replace it with an import. Add this alongside the other `@/` imports near the top of the file:

```ts
import type { RideInterval } from "@/game/types";
```

The rest of `build.tsx` is unchanged — the shape is identical, so every existing usage still type-checks.

- [ ] **Step 9: Verify the app still type-checks**

Run: `npx tsc --noEmit`
Expected: no errors.

- [ ] **Step 10: Commit**

```bash
git add package.json package-lock.json game/types.ts game/durationBuckets.ts game/__tests__/durationBuckets-test.ts "app/(tabs)/build.tsx"
git commit -m "feat: add jest harness, shared game types, and duration bucketing"
```

---

### Task 2: Workout signature and seeded RNG

**Files:**
- Create: `game/storySignature.ts`
- Create: `game/testing/helpers.ts`
- Create: `game/__tests__/storySignature-test.ts`

**Interfaces:**
- Consumes: `RideInterval` from `@/game/types`; `bucketDuration` from `@/game/durationBuckets`.
- Produces: `resolveTargetWatts(interval, ftp): number`, `hashString(input): string`, `storySignature(intervals, ftp): string`, `mulberry32(seed): () => number`, `seedFromSignature(signature): number`. From helpers: `FTP`, `interval(duration, powerValue, powerType?)`.

- [ ] **Step 1: Create the shared test helpers**

Create `game/testing/helpers.ts`. Task 7 extends this same file with stage fixtures and ride-driving helpers; every suite that needs these imports them rather than redefining them.

```ts
import type { RideInterval } from "@/game/types";

/** The FTP every fixture is built against. */
export const FTP = 250;

export const interval = (
  duration: number,
  powerValue: number,
  powerType: "watts" | "percent" = "watts"
): RideInterval => ({
  id: `${duration}-${powerValue}-${powerType}`,
  duration,
  powerValue,
  powerType,
});
```

- [ ] **Step 2: Write the failing test**

Create `game/__tests__/storySignature-test.ts`:

```ts
import { interval } from "@/game/testing/helpers";
import {
  mulberry32,
  resolveTargetWatts,
  seedFromSignature,
  storySignature,
} from "@/game/storySignature";

describe("resolveTargetWatts", () => {
  it("passes absolute watts through", () => {
    expect(resolveTargetWatts(interval(240, 300), 250)).toBe(300);
  });

  it("resolves a percentage against FTP", () => {
    expect(resolveTargetWatts(interval(240, 120, "percent"), 250)).toBe(300);
  });

  it("rounds a fractional percentage result", () => {
    expect(resolveTargetWatts(interval(240, 105, "percent"), 255)).toBe(268);
  });
});

describe("storySignature", () => {
  const workout = [interval(600, 150), interval(240, 300), interval(240, 300)];

  it("is stable across calls", () => {
    expect(storySignature(workout, 250)).toBe(storySignature(workout, 250));
  });

  it("ignores durations that bucket to the same value", () => {
    const jittered = [interval(600, 150), interval(243, 300), interval(236, 300)];
    expect(storySignature(jittered, 250)).toBe(storySignature(workout, 250));
  });

  it("changes when the intervals are reordered", () => {
    const reordered = [interval(240, 300), interval(240, 300), interval(600, 150)];
    expect(storySignature(reordered, 250)).not.toBe(storySignature(workout, 250));
  });

  it("changes when a power target changes", () => {
    const harder = [interval(600, 150), interval(240, 320), interval(240, 300)];
    expect(storySignature(harder, 250)).not.toBe(storySignature(workout, 250));
  });

  it("returns 8 hex characters", () => {
    expect(storySignature(workout, 250)).toMatch(/^[0-9a-f]{8}$/);
  });

  it("returns a stable value for an empty workout", () => {
    expect(storySignature([], 250)).toMatch(/^[0-9a-f]{8}$/);
  });
});

describe("mulberry32", () => {
  it("produces the same sequence for the same seed", () => {
    const a = mulberry32(12345);
    const b = mulberry32(12345);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });

  it("produces a different sequence for a different seed", () => {
    const a = mulberry32(12345);
    const b = mulberry32(54321);
    expect(a()).not.toBe(b());
  });

  it("stays within [0, 1)", () => {
    const rng = mulberry32(seedFromSignature(storySignature([], 250)));
    for (let i = 0; i < 100; i++) {
      const value = rng();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npx jest game/__tests__/storySignature-test.ts`
Expected: FAIL — `Cannot find module '@/game/storySignature'`.

- [ ] **Step 4: Implement the signature module**

Create `game/storySignature.ts`:

```ts
import { bucketDuration } from "@/game/durationBuckets";
import type { RideInterval } from "@/game/types";

/** Resolve an interval's power target to absolute watts. */
export function resolveTargetWatts(interval: RideInterval, ftp: number): number {
  return interval.powerType === "watts"
    ? interval.powerValue
    : Math.round((interval.powerValue / 100) * ftp);
}

/** FNV-1a 32-bit hash, rendered as 8 hex characters. */
export function hashString(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/**
 * A stable hash of a workout's structure. Durations are bucketed first, so
 * trivially different builds of the same session share a signature — which is
 * what makes "the same workout always tells the same story" true.
 */
export function storySignature(intervals: RideInterval[], ftp: number): string {
  const parts = intervals.map(
    (interval) =>
      `${bucketDuration(interval.duration)}:${resolveTargetWatts(interval, ftp)}:${interval.powerType}`
  );
  return hashString(parts.join("|"));
}

/** Small, fast, deterministic PRNG. Returns values in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seedFromSignature(signature: string): number {
  return parseInt(signature, 16) >>> 0;
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npx jest game/__tests__/storySignature-test.ts`
Expected: PASS — 12 tests.

- [ ] **Step 6: Commit**

```bash
git add game/storySignature.ts game/testing/helpers.ts game/__tests__/storySignature-test.ts
git commit -m "feat: add deterministic workout signature and seeded RNG"
```

---

### Task 3: Stage story generator

**Files:**
- Create: `game/storyGenerator.ts`
- Create: `game/__tests__/storyGenerator-test.ts`

**Interfaces:**
- Consumes: `RideInterval`, `Landmark`, `Stage`, `LandmarkArchetype`, `isWorkArchetype` from `@/game/types`; `storySignature`, `resolveTargetWatts`, `mulberry32`, `seedFromSignature` from `@/game/storySignature`; `FTP`, `interval` from `@/game/testing/helpers`.
- Produces: `classifyArchetypes(intervals, ftp): LandmarkArchetype[]`, `generateStage(intervals, ftp): Stage`, `SPRINT_MAX_SEC`, `THEMES`, `NAME_POOLS`.

**Classification thresholds** (intensity = `targetWatts / ftp`), applied in order:

| Condition | Archetype |
|---|---|
| `intensity >= 1.20` and `duration <= 120s` | `sprint` |
| `intensity >= 1.20` and `duration > 120s` | `climb` |
| `intensity >= 0.90` | `climb` |
| `intensity >= 0.75` | `tempo` |
| otherwise | `recovery` |

Then two positional overrides: the **leading** run of `recovery` becomes `warmup`, and the **trailing** run of `recovery` becomes `cooldown`. Note the spec left 60–75% unassigned; it is folded into `recovery` here so the classifier is total.

- [ ] **Step 1: Write the failing test**

Create `game/__tests__/storyGenerator-test.ts`:

```ts
import { FTP, interval } from "@/game/testing/helpers";
import { classifyArchetypes, generateStage } from "@/game/storyGenerator";
import type { RideInterval } from "@/game/types";

// warmup 10min @150, 4 x (2min @325 / 2min @125), cooldown 5min @125
const classicWorkout: RideInterval[] = [
  interval(600, 150),
  interval(120, 325),
  interval(120, 125),
  interval(120, 325),
  interval(120, 125),
  interval(120, 325),
  interval(120, 125),
  interval(120, 325),
  interval(300, 125),
];

describe("classifyArchetypes", () => {
  it("marks a short supra-threshold effort as a sprint", () => {
    expect(classifyArchetypes([interval(60, 325)], FTP)).toEqual(["sprint"]);
  });

  it("marks a long supra-threshold effort as a climb", () => {
    expect(classifyArchetypes([interval(300, 325)], FTP)).toEqual(["climb"]);
  });

  it("marks a near-threshold effort as a climb", () => {
    expect(classifyArchetypes([interval(300, 240)], FTP)).toEqual(["climb"]);
  });

  it("marks a sub-threshold effort as tempo", () => {
    expect(classifyArchetypes([interval(300, 200)], FTP)).toEqual(["tempo"]);
  });

  it("promotes the leading easy block to warmup", () => {
    expect(classifyArchetypes(classicWorkout, FTP)[0]).toBe("warmup");
  });

  it("promotes the trailing easy block to cooldown", () => {
    const result = classifyArchetypes(classicWorkout, FTP);
    expect(result[result.length - 1]).toBe("cooldown");
  });

  it("leaves interior easy blocks as recovery", () => {
    expect(classifyArchetypes(classicWorkout, FTP)[2]).toBe("recovery");
  });

  it("resolves percentage targets against FTP", () => {
    expect(classifyArchetypes([interval(60, 130, "percent")], FTP)).toEqual(["sprint"]);
  });

  it("handles an all-easy workout without crashing", () => {
    const result = classifyArchetypes([interval(600, 120), interval(600, 120)], FTP);
    expect(result).toEqual(["warmup", "warmup"]);
  });
});

describe("generateStage", () => {
  it("produces one landmark per interval", () => {
    expect(generateStage(classicWorkout, FTP).landmarks).toHaveLength(9);
  });

  it("sums total duration", () => {
    expect(generateStage(classicWorkout, FTP).totalDurationSec).toBe(1740);
  });

  it("resolves target watts onto each landmark", () => {
    expect(generateStage(classicWorkout, FTP).landmarks[1].targetWatts).toBe(325);
  });

  it("flags work landmarks", () => {
    const { landmarks } = generateStage(classicWorkout, FTP);
    expect(landmarks[1].isWork).toBe(true);
    expect(landmarks[2].isWork).toBe(false);
    expect(landmarks[0].isWork).toBe(false);
  });

  it("is fully deterministic for the same workout", () => {
    expect(generateStage(classicWorkout, FTP)).toEqual(generateStage(classicWorkout, FTP));
  });

  it("tells a different story for a different workout", () => {
    const other = [interval(600, 150), interval(480, 260), interval(300, 125)];
    expect(generateStage(other, FTP).workoutSignature).not.toBe(
      generateStage(classicWorkout, FTP).workoutSignature
    );
  });

  it("numbers repeated landmarks of the same archetype", () => {
    const names = generateStage(classicWorkout, FTP)
      .landmarks.filter((l) => l.archetype === "sprint")
      .map((l) => l.name);
    expect(names).toHaveLength(4);
    expect(new Set(names).size).toBe(4);
    expect(names[3]).toMatch(/ 4$/);
  });

  it("does not number a landmark that appears once", () => {
    const stage = generateStage(classicWorkout, FTP);
    expect(stage.landmarks[0].name).not.toMatch(/ \d+$/);
  });

  it("assigns a theme", () => {
    expect(generateStage(classicWorkout, FTP).theme.length).toBeGreaterThan(0);
  });

  it("handles an empty workout", () => {
    const stage = generateStage([], FTP);
    expect(stage.landmarks).toEqual([]);
    expect(stage.totalDurationSec).toBe(0);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest game/__tests__/storyGenerator-test.ts`
Expected: FAIL — `Cannot find module '@/game/storyGenerator'`.

- [ ] **Step 3: Implement the generator**

Create `game/storyGenerator.ts`:

```ts
import {
  mulberry32,
  resolveTargetWatts,
  seedFromSignature,
  storySignature,
} from "@/game/storySignature";
import {
  isWorkArchetype,
  type Landmark,
  type LandmarkArchetype,
  type RideInterval,
  type Stage,
} from "@/game/types";

/** Supra-threshold efforts at or under this duration read as sprints. */
export const SPRINT_MAX_SEC = 120;

export const THEMES: readonly string[] = [
  "Alpine Col",
  "Coastal Circuit",
  "Cobbled Classic",
  "Desert Crossing",
  "Forest Gravel",
  "Volcano Ascent",
];

export const NAME_POOLS: Record<LandmarkArchetype, readonly string[]> = {
  warmup: ["The Village Roll-out", "Neutral Zone", "Valley Approach", "Morning Lanes"],
  climb: ["Switchback", "The Wall", "Hairpin Rise", "Summit Push", "The Long Drag"],
  sprint: ["Town Sign Sprint", "The Attack", "Bridge Jump", "Cobble Kicker"],
  tempo: ["Rolling Plateau", "The False Flat", "Ridge Traverse", "Headwind Section"],
  recovery: ["The Descent", "Feed Zone", "Shaded Hollow", "The Lull"],
  cooldown: ["Valley Spin Home", "The Long Descent", "Riverside Return", "Cafe Stop"],
};

/**
 * Classify each interval into a story archetype from its intensity and length,
 * then promote the leading and trailing easy blocks to warmup and cooldown.
 */
export function classifyArchetypes(
  intervals: RideInterval[],
  ftp: number
): LandmarkArchetype[] {
  const archetypes: LandmarkArchetype[] = intervals.map((interval) => {
    const intensity = resolveTargetWatts(interval, ftp) / ftp;
    if (intensity >= 1.2) {
      return interval.duration <= SPRINT_MAX_SEC ? "sprint" : "climb";
    }
    if (intensity >= 0.9) return "climb";
    if (intensity >= 0.75) return "tempo";
    return "recovery";
  });

  for (let i = 0; i < archetypes.length && archetypes[i] === "recovery"; i++) {
    archetypes[i] = "warmup";
  }
  for (let i = archetypes.length - 1; i >= 0 && archetypes[i] === "recovery"; i--) {
    archetypes[i] = "cooldown";
  }

  return archetypes;
}

/**
 * Build the stage story for a workout. Fully deterministic: the signature seeds
 * the RNG, so the same workout always yields the same theme and landmark names.
 */
export function generateStage(intervals: RideInterval[], ftp: number): Stage {
  const workoutSignature = storySignature(intervals, ftp);
  const rng = mulberry32(seedFromSignature(workoutSignature));
  const theme = THEMES[Math.floor(rng() * THEMES.length)];
  const archetypes = classifyArchetypes(intervals, ftp);

  // Insertion order here follows `archetypes`, so base-name draws are deterministic.
  const totals = new Map<LandmarkArchetype, number>();
  for (const archetype of archetypes) {
    totals.set(archetype, (totals.get(archetype) ?? 0) + 1);
  }

  const baseNames = new Map<LandmarkArchetype, string>();
  for (const archetype of totals.keys()) {
    const pool = NAME_POOLS[archetype];
    baseNames.set(archetype, pool[Math.floor(rng() * pool.length)]);
  }

  const seen = new Map<LandmarkArchetype, number>();
  const landmarks: Landmark[] = intervals.map((interval, index) => {
    const archetype = archetypes[index];
    const ordinal = (seen.get(archetype) ?? 0) + 1;
    seen.set(archetype, ordinal);

    const base = baseNames.get(archetype) as string;
    const name = (totals.get(archetype) ?? 0) > 1 ? `${base} ${ordinal}` : base;

    return {
      index,
      name,
      archetype,
      durationSec: interval.duration,
      targetWatts: resolveTargetWatts(interval, ftp),
      isWork: isWorkArchetype(archetype),
    };
  });

  return {
    workoutSignature,
    theme,
    landmarks,
    totalDurationSec: landmarks.reduce((sum, l) => sum + l.durationSec, 0),
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest game/__tests__/storyGenerator-test.ts`
Expected: PASS — 19 tests.

- [ ] **Step 5: Commit**

```bash
git add game/storyGenerator.ts game/__tests__/storyGenerator-test.ts
git commit -m "feat: add procedural stage story generator"
```

---

### Task 4: Effort set detection

**Files:**
- Create: `game/effortSets.ts`
- Create: `game/__tests__/effortSets-test.ts`

**Interfaces:**
- Consumes: `Landmark`, `EffortSet`, `LandmarkArchetype` from `@/game/types`; `bucketDuration` from `@/game/durationBuckets`.
- Produces: `detectEffortSets(landmarks): EffortSet[]`.

**Rule:** walk the landmarks in order. Work landmarks whose bucketed durations match extend the current set. A `recovery` landmark is a *separator* — it does not close the set. A `warmup` or `cooldown` landmark, or a work landmark of a different bucketed duration, closes it.

- [ ] **Step 1: Write the failing test**

Create `game/__tests__/effortSets-test.ts`:

```ts
import { detectEffortSets } from "@/game/effortSets";
import type { Landmark, LandmarkArchetype } from "@/game/types";

let nextIndex = 0;
beforeEach(() => {
  nextIndex = 0;
});

const landmark = (
  archetype: LandmarkArchetype,
  durationSec: number,
  isWork: boolean
): Landmark => ({
  index: nextIndex++,
  name: `${archetype}-${durationSec}`,
  archetype,
  durationSec,
  targetWatts: 300,
  isWork,
});

const work = (durationSec: number, archetype: LandmarkArchetype = "climb") =>
  landmark(archetype, durationSec, true);
const recovery = (durationSec: number) => landmark("recovery", durationSec, false);
const warmup = () => landmark("warmup", 600, false);
const cooldown = () => landmark("cooldown", 300, false);

describe("detectEffortSets", () => {
  it("returns nothing when there is no work", () => {
    expect(detectEffortSets([warmup(), cooldown()])).toEqual([]);
  });

  it("detects a single effort as a 1x set", () => {
    const sets = detectEffortSets([warmup(), work(240), cooldown()]);
    expect(sets).toHaveLength(1);
    expect(sets[0].patternKey).toBe("1x240");
    expect(sets[0].reps).toBe(1);
    expect(sets[0].landmarkIndices).toEqual([1]);
  });

  it("groups reps separated by recovery into one set", () => {
    const sets = detectEffortSets([
      warmup(),
      work(120),
      recovery(120),
      work(120),
      recovery(120),
      work(120),
      recovery(120),
      work(120),
      cooldown(),
    ]);
    expect(sets).toHaveLength(1);
    expect(sets[0].patternKey).toBe("4x120");
    expect(sets[0].reps).toBe(4);
    expect(sets[0].landmarkIndices).toEqual([1, 3, 5, 7]);
  });

  it("buckets jittered rep durations into the same set", () => {
    const sets = detectEffortSets([work(120), recovery(60), work(123), recovery(60), work(117)]);
    expect(sets).toHaveLength(1);
    expect(sets[0].patternKey).toBe("3x120");
  });

  it("splits sets when the rep duration changes", () => {
    const sets = detectEffortSets([
      work(240),
      recovery(120),
      work(240),
      recovery(120),
      work(60),
      recovery(60),
      work(60),
    ]);
    expect(sets.map((s) => s.patternKey)).toEqual(["2x240", "2x60"]);
  });

  it("closes a set at a cooldown even without a duration change", () => {
    const sets = detectEffortSets([work(120), cooldown(), work(120)]);
    expect(sets.map((s) => s.patternKey)).toEqual(["1x120", "1x120"]);
  });

  it("closes a set at a warmup", () => {
    const sets = detectEffortSets([work(120), warmup(), work(120)]);
    expect(sets.map((s) => s.patternKey)).toEqual(["1x120", "1x120"]);
  });

  it("records the archetype as metadata without keying on it", () => {
    const sets = detectEffortSets([work(60, "sprint"), recovery(60), work(60, "sprint")]);
    expect(sets[0].patternKey).toBe("2x60");
    expect(sets[0].archetype).toBe("sprint");
  });

  it("groups mixed archetypes of equal duration into one set", () => {
    const sets = detectEffortSets([work(60, "sprint"), recovery(60), work(60, "climb")]);
    expect(sets).toHaveLength(1);
    expect(sets[0].patternKey).toBe("2x60");
  });

  it("ignores a trailing recovery", () => {
    const sets = detectEffortSets([work(120), recovery(120)]);
    expect(sets).toHaveLength(1);
    expect(sets[0].reps).toBe(1);
  });

  it("handles an empty stage", () => {
    expect(detectEffortSets([])).toEqual([]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest game/__tests__/effortSets-test.ts`
Expected: FAIL — `Cannot find module '@/game/effortSets'`.

- [ ] **Step 3: Implement effort set detection**

Create `game/effortSets.ts`:

```ts
import { bucketDuration } from "@/game/durationBuckets";
import type { EffortSet, Landmark, LandmarkArchetype } from "@/game/types";

/**
 * Group consecutive work landmarks of equal bucketed duration into effort sets,
 * e.g. 4x2min. Recovery landmarks separate reps without closing the set;
 * warmup/cooldown landmarks close it. The resulting `patternKey` deliberately
 * omits archetype so records unify across climb and sprint variants.
 */
export function detectEffortSets(landmarks: Landmark[]): EffortSet[] {
  const sets: EffortSet[] = [];

  let repIndices: number[] = [];
  let repDuration = 0;
  let repArchetype: LandmarkArchetype = "climb";

  const flush = () => {
    if (repIndices.length === 0) return;
    sets.push({
      patternKey: `${repIndices.length}x${repDuration}`,
      reps: repIndices.length,
      durationSec: repDuration,
      landmarkIndices: repIndices,
      archetype: repArchetype,
    });
    repIndices = [];
  };

  for (const landmark of landmarks) {
    if (!landmark.isWork) {
      // Recovery is the rest between reps, so it separates without closing.
      if (landmark.archetype !== "recovery") flush();
      continue;
    }

    const bucketed = bucketDuration(landmark.durationSec);
    if (repIndices.length > 0 && repDuration === bucketed) {
      repIndices.push(landmark.index);
    } else {
      flush();
      repDuration = bucketed;
      repArchetype = landmark.archetype;
      repIndices = [landmark.index];
    }
  }

  flush();
  return sets;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest game/__tests__/effortSets-test.ts`
Expected: PASS — 11 tests.

- [ ] **Step 5: Commit**

```bash
git add game/effortSets.ts game/__tests__/effortSets-test.ts
git commit -m "feat: detect effort-structure sets from stage landmarks"
```

---

### Task 5: Effort budget engine

**Files:**
- Create: `game/effortBudget.ts`
- Create: `game/__tests__/effortBudget-test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `EffortBudgetConfig`, `EffortBudgetState`, `DEFAULT_REGEN_FACTOR`, `defaultBudgetConfig(ftp)`, `initBudget()`, `updateBudget(state, watts, dtSec, config)`, `toMatches(burnedJ, config)`.

There is **no capacity ceiling and no `cracked` flag here** — burn is open-ended and cracking is Task 6's concern.

- [ ] **Step 1: Write the failing test**

Create `game/__tests__/effortBudget-test.ts`:

```ts
import {
  defaultBudgetConfig,
  initBudget,
  toMatches,
  updateBudget,
} from "@/game/effortBudget";

const config = { thresholdWatts: 250, regenFactor: 0.5, joulesPerMatch: 1000 };

describe("updateBudget", () => {
  it("burns nothing at threshold", () => {
    expect(updateBudget(initBudget(), 250, 10, config).burnedJ).toBe(0);
  });

  it("burns joules proportional to the overshoot", () => {
    // 50W over threshold for 10s = 500 J
    expect(updateBudget(initBudget(), 300, 10, config).burnedJ).toBe(500);
  });

  it("accumulates burn across ticks", () => {
    let state = initBudget();
    state = updateBudget(state, 300, 10, config);
    state = updateBudget(state, 300, 10, config);
    expect(state.burnedJ).toBe(1000);
  });

  it("regenerates below threshold, scaled by regenFactor", () => {
    // 50W under threshold for 10s at 0.5 => 250 J recovered
    const burned = updateBudget(initBudget(), 300, 20, config); // 1000 J
    expect(updateBudget(burned, 200, 10, config).burnedJ).toBe(750);
  });

  it("never falls below zero", () => {
    expect(updateBudget(initBudget(), 100, 600, config).burnedJ).toBe(0);
  });

  it("has no ceiling", () => {
    const state = updateBudget(initBudget(), 500, 3600, config);
    expect(state.burnedJ).toBe(900000);
  });

  it("tracks the peak across a burn-then-recover cycle", () => {
    let state = initBudget();
    state = updateBudget(state, 300, 20, config); // burned 1000
    state = updateBudget(state, 150, 10, config); // regen 500 => 500
    expect(state.burnedJ).toBe(500);
    expect(state.peakBurnedJ).toBe(1000);
  });

  it("does not mutate the input state", () => {
    const state = initBudget();
    updateBudget(state, 300, 10, config);
    expect(state.burnedJ).toBe(0);
  });
});

describe("toMatches", () => {
  it("floors joules into whole matches", () => {
    expect(toMatches(2999, config)).toBe(2);
  });

  it("reports zero below one match", () => {
    expect(toMatches(999, config)).toBe(0);
  });
});

describe("defaultBudgetConfig", () => {
  it("uses FTP as the threshold", () => {
    expect(defaultBudgetConfig(250).thresholdWatts).toBe(250);
  });

  it("scales the match unit with FTP", () => {
    expect(defaultBudgetConfig(250).joulesPerMatch).toBeGreaterThan(0);
    expect(defaultBudgetConfig(300).joulesPerMatch).toBeGreaterThan(
      defaultBudgetConfig(250).joulesPerMatch
    );
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest game/__tests__/effortBudget-test.ts`
Expected: FAIL — `Cannot find module '@/game/effortBudget'`.

- [ ] **Step 3: Implement the budget engine**

Create `game/effortBudget.ts`:

```ts
export interface EffortBudgetConfig {
  /** Burn accrues above this, regen below it. Defaults to FTP at ride time. */
  thresholdWatts: number;
  /** 0..1 scaling of below-threshold recovery. */
  regenFactor: number;
  /** Display unit: burnedJ / joulesPerMatch gives whole "matches". */
  joulesPerMatch: number;
}

export interface EffortBudgetState {
  /** Running total, floored at 0. Deliberately has no ceiling. */
  burnedJ: number;
  /** High-water mark, so a deep dig survives a later recovery. */
  peakBurnedJ: number;
}

export const DEFAULT_REGEN_FACTOR = 0.35;

/** Matches are sized off FTP so the number reads as a handful, not a five-figure joule count. */
export const MATCH_JOULES_PER_FTP_WATT = 20;

export function defaultBudgetConfig(ftp: number): EffortBudgetConfig {
  return {
    thresholdWatts: ftp,
    regenFactor: DEFAULT_REGEN_FACTOR,
    joulesPerMatch: ftp * MATCH_JOULES_PER_FTP_WATT,
  };
}

export function initBudget(): EffortBudgetState {
  return { burnedJ: 0, peakBurnedJ: 0 };
}

/**
 * Fold one power sample into the burn accumulator. Above threshold the rider
 * spends joules in proportion to the overshoot; below it they claw some back.
 */
export function updateBudget(
  state: EffortBudgetState,
  watts: number,
  dtSec: number,
  config: EffortBudgetConfig
): EffortBudgetState {
  const delta =
    watts >= config.thresholdWatts
      ? (watts - config.thresholdWatts) * dtSec
      : -(config.thresholdWatts - watts) * dtSec * config.regenFactor;

  const burnedJ = Math.max(0, state.burnedJ + delta);
  return { burnedJ, peakBurnedJ: Math.max(state.peakBurnedJ, burnedJ) };
}

export function toMatches(burnedJ: number, config: EffortBudgetConfig): number {
  return Math.floor(burnedJ / config.joulesPerMatch);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest game/__tests__/effortBudget-test.ts`
Expected: PASS — 12 tests.

- [ ] **Step 5: Commit**

```bash
git add game/effortBudget.ts game/__tests__/effortBudget-test.ts
git commit -m "feat: add open-ended effort budget accumulator"
```

---

### Task 6: Crack detection helpers

**Files:**
- Create: `game/crackDetector.ts`
- Create: `game/__tests__/crackDetector-test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `CrackConfig`, `DEFAULT_CRACK_CONFIG`, `isShortfall(watts, targetWatts, config)`, `advanceShortfall(shortfallSec, watts, targetWatts, dtSec, config)`, `hasLatched(shortfallSec, config)`.

These are stateless helpers. The reducer (Task 8) owns the latch and decides when they apply — they are never called for non-work landmarks or while paused.

- [ ] **Step 1: Write the failing test**

Create `game/__tests__/crackDetector-test.ts`:

```ts
import { advanceShortfall, hasLatched, isShortfall } from "@/game/crackDetector";

const config = { shortfallPct: 0.1, sustainedSec: 30 };

describe("isShortfall", () => {
  it("is false on target", () => {
    expect(isShortfall(300, 300, config)).toBe(false);
  });

  it("is false just inside tolerance", () => {
    expect(isShortfall(271, 300, config)).toBe(false);
  });

  it("is true past tolerance", () => {
    expect(isShortfall(269, 300, config)).toBe(true);
  });

  it("is false above target", () => {
    expect(isShortfall(340, 300, config)).toBe(false);
  });
});

describe("advanceShortfall", () => {
  it("accumulates while under target", () => {
    expect(advanceShortfall(10, 200, 300, 5, config)).toBe(15);
  });

  it("resets the moment the rider recovers", () => {
    expect(advanceShortfall(25, 300, 300, 5, config)).toBe(0);
  });
});

describe("hasLatched", () => {
  it("is false before the sustained window", () => {
    expect(hasLatched(29, config)).toBe(false);
  });

  it("is true at the sustained window", () => {
    expect(hasLatched(30, config)).toBe(true);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest game/__tests__/crackDetector-test.ts`
Expected: FAIL — `Cannot find module '@/game/crackDetector'`.

- [ ] **Step 3: Implement the helpers**

Create `game/crackDetector.ts`:

```ts
export interface CrackConfig {
  /** How far under target counts as a shortfall, as a fraction of target. */
  shortfallPct: number;
  /** Consecutive shortfall seconds required before the ride latches as cracked. */
  sustainedSec: number;
}

/** Guesses pending real-ride tuning — exported so they are easy to change. */
export const DEFAULT_CRACK_CONFIG: CrackConfig = {
  shortfallPct: 0.1,
  sustainedSec: 30,
};

export function isShortfall(
  watts: number,
  targetWatts: number,
  config: CrackConfig
): boolean {
  return watts < targetWatts * (1 - config.shortfallPct);
}

/**
 * Advance the consecutive-shortfall timer. Any sample back on target resets it,
 * which is what makes the detector require a *sustained* drop rather than a dip.
 */
export function advanceShortfall(
  shortfallSec: number,
  watts: number,
  targetWatts: number,
  dtSec: number,
  config: CrackConfig
): number {
  return isShortfall(watts, targetWatts, config) ? shortfallSec + dtSec : 0;
}

export function hasLatched(shortfallSec: number, config: CrackConfig): boolean {
  return shortfallSec >= config.sustainedSec;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest game/__tests__/crackDetector-test.ts`
Expected: PASS — 8 tests.

- [ ] **Step 5: Commit**

```bash
git add game/crackDetector.ts game/__tests__/crackDetector-test.ts
git commit -m "feat: add sustained-shortfall crack detection helpers"
```

---

### Task 7: Ride reducer — state, ticks, and set records

**Files:**
- Create: `game/rideReducer.ts`
- Modify: `game/testing/helpers.ts`
- Create: `game/__tests__/rideReducer-test.ts`

**Interfaces:**
- Consumes: `Stage`, `Landmark`, `EffortSet` from `@/game/types`; `detectEffortSets` from `@/game/effortSets`; `EffortBudgetConfig`, `EffortBudgetState`, `initBudget`, `updateBudget`, `defaultBudgetConfig` from `@/game/effortBudget`; `CrackConfig`, `DEFAULT_CRACK_CONFIG` from `@/game/crackDetector`.
- Produces: `LandmarkAccumulator`, `SetAccumulator`, `EffortSetResult`, `RideConfig`, `RideState`, `RideAction`, `defaultRideConfig(ftp)`, `initRideState(stage, config, loadedPRs)`, `rideReducer(state, action)`.

This task implements `initRideState` and the `tick` action **without** crack latching, pause, end, or reclassify — Task 8 adds those. Include the fields they need in `RideState` now so the shape is stable.

- [ ] **Step 1: Extend the shared test helpers**

Append to `game/testing/helpers.ts` (Task 2 created it with `FTP` and `interval`). Add these imports at the top of the file alongside the existing ones:

```ts
import {
  defaultRideConfig,
  initRideState,
  rideReducer,
  type RideState,
} from "@/game/rideReducer";
import { generateStage } from "@/game/storyGenerator";
import type { RideInterval, Stage } from "@/game/types";
```

Then append:

```ts
/** warmup 60s@150, 2 x (60s@350 / 60s@150), cooldown 60s@150 — one 2x60 effort set. */
export const INTERVALS_2X60: RideInterval[] = [
  interval(60, 150),
  interval(60, 350),
  interval(60, 150),
  interval(60, 350),
  interval(60, 150),
];
export const STAGE_2X60 = generateStage(INTERVALS_2X60, FTP);

/** warmup 60s@150, one 300s@350 climb, cooldown 60s@150 — one 1x300 effort set. */
export const INTERVALS_1X300: RideInterval[] = [
  interval(60, 150),
  interval(300, 350),
  interval(60, 150),
];
export const STAGE_1X300 = generateStage(INTERVALS_1X300, FTP);

export const startRide = (
  stage: Stage,
  loadedPRs: Record<string, number> = {}
): RideState => initRideState(stage, defaultRideConfig(FTP), loadedPRs);

/** Drive `seconds` of ride at a constant power, 1 Hz. */
export const ride = (state: RideState, watts: number, seconds: number): RideState => {
  let next = state;
  for (let i = 0; i < seconds; i++) {
    next = rideReducer(next, { type: "tick", watts, hr: 150, dt: 1 });
  }
  return next;
};
```

- [ ] **Step 2: Write the failing test**

Create `game/__tests__/rideReducer-test.ts`:

```ts
import { ride, STAGE_2X60, startRide } from "@/game/testing/helpers";
import { rideReducer } from "@/game/rideReducer";

const start = (loadedPRs: Record<string, number> = {}) =>
  startRide(STAGE_2X60, loadedPRs);

describe("initRideState", () => {
  it("starts at the first landmark with nothing accumulated", () => {
    const state = start();
    expect(state.currentLandmarkIndex).toBe(0);
    expect(state.elapsedSec).toBe(0);
    expect(state.status).toBe("active");
    expect(state.endReason).toBeNull();
    expect(state.cracked).toBe(false);
    expect(state.paused).toBe(false);
  });

  it("detects the workout's effort sets", () => {
    expect(start().effortSets.map((s) => s.patternKey)).toEqual(["2x60"]);
  });

  it("allocates one accumulator per landmark", () => {
    expect(start().perLandmark).toHaveLength(5);
  });
});

describe("rideReducer tick", () => {
  it("advances elapsed time", () => {
    expect(ride(start(), 200, 10).elapsedSec).toBe(10);
  });

  it("accumulates power into the current landmark", () => {
    const state = ride(start(), 200, 10);
    expect(state.perLandmark[0].wattSum).toBe(2000);
    expect(state.perLandmark[0].weightedSec).toBe(10);
    expect(state.perLandmark[0].maxWatts).toBe(200);
  });

  it("counts time spent inside the target zone", () => {
    let state = ride(start(), 150, 10); // on target for landmark 0
    state = ride(state, 40, 10); // far below
    expect(state.perLandmark[0].timeInZoneSec).toBe(10);
  });

  it("burns matches above threshold", () => {
    expect(ride(start(), 350, 10).effort.burnedJ).toBe(1000);
  });

  it("advances to the next landmark when the current one elapses", () => {
    const state = ride(start(), 150, 60);
    expect(state.currentLandmarkIndex).toBe(1);
    expect(state.landmarkProgressSec).toBe(0);
  });

  it("does not finalize a set until its last rep completes", () => {
    let state = ride(start(), 150, 60); // warmup
    state = ride(state, 350, 60); // rep 1 of 2
    expect(state.setResults).toEqual([]);
  });

  it("finalizes a set result when the last rep completes", () => {
    let state = ride(start(), 150, 60); // warmup
    state = ride(state, 300, 60); // rep 1
    state = ride(state, 150, 60); // recovery
    state = ride(state, 400, 60); // rep 2
    expect(state.setResults).toHaveLength(1);
    expect(state.setResults[0].patternKey).toBe("2x60");
    expect(state.setResults[0].avgWatts).toBe(350);
  });

  it("flags a first-ever set result as a PR", () => {
    let state = ride(start(), 150, 60);
    state = ride(state, 300, 60);
    state = ride(state, 150, 60);
    state = ride(state, 300, 60);
    expect(state.setResults[0].isNewPR).toBe(true);
  });

  it("flags a set result that beats the loaded PR", () => {
    let state = ride(start({ "2x60": 280 }), 150, 60);
    state = ride(state, 300, 60);
    state = ride(state, 150, 60);
    state = ride(state, 300, 60);
    expect(state.setResults[0].isNewPR).toBe(true);
  });

  it("does not flag a set result that misses the loaded PR", () => {
    let state = ride(start({ "2x60": 400 }), 150, 60);
    state = ride(state, 300, 60);
    state = ride(state, 150, 60);
    state = ride(state, 300, 60);
    expect(state.setResults[0].isNewPR).toBe(false);
  });

  it("ends the ride as completed after the last landmark", () => {
    const state = ride(start(), 200, 300);
    expect(state.status).toBe("ended");
    expect(state.endReason).toBe("completed");
  });

  it("ignores ticks once the ride has ended", () => {
    const ended = ride(start(), 200, 300);
    expect(ride(ended, 200, 10).elapsedSec).toBe(ended.elapsedSec);
  });

  it("does not mutate the input state", () => {
    const state = start();
    rideReducer(state, { type: "tick", watts: 300, hr: 150, dt: 1 });
    expect(state.elapsedSec).toBe(0);
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npx jest game/__tests__/rideReducer-test.ts`
Expected: FAIL — `Cannot find module '@/game/rideReducer'`.

- [ ] **Step 4: Implement the reducer**

Create `game/rideReducer.ts`:

```ts
import { DEFAULT_CRACK_CONFIG, type CrackConfig } from "@/game/crackDetector";
import {
  defaultBudgetConfig,
  initBudget,
  updateBudget,
  type EffortBudgetConfig,
  type EffortBudgetState,
} from "@/game/effortBudget";
import { detectEffortSets } from "@/game/effortSets";
import type { EffortSet, Landmark, Stage } from "@/game/types";

export interface LandmarkAccumulator {
  /** Watt-seconds. Divide by weightedSec for a time-weighted average. */
  wattSum: number;
  weightedSec: number;
  maxWatts: number;
  timeInZoneSec: number;
  elapsedSec: number;
}

export interface SetAccumulator {
  wattSum: number;
  weightedSec: number;
  completedReps: number;
}

export interface EffortSetResult {
  patternKey: string;
  avgWatts: number;
  isNewPR: boolean;
}

export interface RideConfig {
  budget: EffortBudgetConfig;
  crack: CrackConfig;
  /** Fraction of target counted as "in zone" for time-in-zone accounting. */
  zoneTolerance: number;
}

export interface RideState {
  stage: Stage;
  effortSets: EffortSet[];
  /** landmark index -> effort set index, or -1 when the landmark is not part of a set. */
  landmarkToSet: number[];
  loadedPRs: Record<string, number>;
  config: RideConfig;
  elapsedSec: number;
  currentLandmarkIndex: number;
  landmarkProgressSec: number;
  perLandmark: LandmarkAccumulator[];
  perSet: SetAccumulator[];
  setResults: EffortSetResult[];
  effort: EffortBudgetState;
  shortfallSec: number;
  paused: boolean;
  pausedSec: number;
  cracked: boolean;
  burnAtCrackJ: number | null;
  crackAtElapsedSec: number | null;
  status: "active" | "ended";
  endReason: "completed" | "abandoned" | null;
}

export type RideAction =
  | { type: "tick"; watts: number; hr: number; dt: number }
  | { type: "pause" }
  | { type: "resume" }
  | { type: "end"; reason: "abandoned" | "cracked" }
  | { type: "reclassify"; cracked: boolean };

export const DEFAULT_ZONE_TOLERANCE = 0.05;

export function defaultRideConfig(ftp: number): RideConfig {
  return {
    budget: defaultBudgetConfig(ftp),
    crack: DEFAULT_CRACK_CONFIG,
    zoneTolerance: DEFAULT_ZONE_TOLERANCE,
  };
}

export function initRideState(
  stage: Stage,
  config: RideConfig,
  loadedPRs: Record<string, number>
): RideState {
  const effortSets = detectEffortSets(stage.landmarks);

  const landmarkToSet = stage.landmarks.map(() => -1);
  effortSets.forEach((set, setIndex) => {
    for (const landmarkIndex of set.landmarkIndices) {
      landmarkToSet[landmarkIndex] = setIndex;
    }
  });

  return {
    stage,
    effortSets,
    landmarkToSet,
    loadedPRs,
    config,
    elapsedSec: 0,
    currentLandmarkIndex: 0,
    landmarkProgressSec: 0,
    perLandmark: stage.landmarks.map(() => ({
      wattSum: 0,
      weightedSec: 0,
      maxWatts: 0,
      timeInZoneSec: 0,
      elapsedSec: 0,
    })),
    perSet: effortSets.map(() => ({ wattSum: 0, weightedSec: 0, completedReps: 0 })),
    setResults: [],
    effort: initBudget(),
    shortfallSec: 0,
    paused: false,
    pausedSec: 0,
    cracked: false,
    burnAtCrackJ: null,
    crackAtElapsedSec: null,
    status: "active",
    endReason: null,
  };
}

function isInZone(watts: number, landmark: Landmark, tolerance: number): boolean {
  return Math.abs(watts - landmark.targetWatts) <= landmark.targetWatts * tolerance;
}

function handleTick(
  state: RideState,
  action: Extract<RideAction, { type: "tick" }>
): RideState {
  if (state.status === "ended") return state;

  const landmark = state.stage.landmarks[state.currentLandmarkIndex];
  if (!landmark) return state;

  const { watts, dt } = action;

  const perLandmark = [...state.perLandmark];
  const acc = perLandmark[state.currentLandmarkIndex];
  perLandmark[state.currentLandmarkIndex] = {
    wattSum: acc.wattSum + watts * dt,
    weightedSec: acc.weightedSec + dt,
    maxWatts: Math.max(acc.maxWatts, watts),
    timeInZoneSec:
      acc.timeInZoneSec + (isInZone(watts, landmark, state.config.zoneTolerance) ? dt : 0),
    elapsedSec: acc.elapsedSec + dt,
  };

  const setIndex = state.landmarkToSet[state.currentLandmarkIndex];
  const perSet = [...state.perSet];
  if (setIndex >= 0) {
    const setAcc = perSet[setIndex];
    perSet[setIndex] = {
      ...setAcc,
      wattSum: setAcc.wattSum + watts * dt,
      weightedSec: setAcc.weightedSec + dt,
    };
  }

  const effort = updateBudget(state.effort, watts, dt, state.config.budget);
  const elapsedSec = state.elapsedSec + dt;

  let currentLandmarkIndex = state.currentLandmarkIndex;
  let landmarkProgressSec = state.landmarkProgressSec + dt;
  let setResults = state.setResults;
  let status = state.status;
  let endReason = state.endReason;

  if (landmarkProgressSec >= landmark.durationSec) {
    if (setIndex >= 0) {
      const set = state.effortSets[setIndex];
      perSet[setIndex] = {
        ...perSet[setIndex],
        completedReps: perSet[setIndex].completedReps + 1,
      };

      const isLastRep =
        set.landmarkIndices[set.landmarkIndices.length - 1] === state.currentLandmarkIndex;

      if (isLastRep) {
        const finished = perSet[setIndex];
        const avgWatts =
          finished.weightedSec > 0 ? Math.round(finished.wattSum / finished.weightedSec) : 0;
        const previous = state.loadedPRs[set.patternKey];
        setResults = [
          ...setResults,
          {
            patternKey: set.patternKey,
            avgWatts,
            isNewPR: previous === undefined || avgWatts > previous,
          },
        ];
      }
    }

    currentLandmarkIndex += 1;
    landmarkProgressSec = 0;

    if (currentLandmarkIndex >= state.stage.landmarks.length) {
      status = "ended";
      endReason = "completed";
    }
  }

  return {
    ...state,
    elapsedSec,
    currentLandmarkIndex,
    landmarkProgressSec,
    perLandmark,
    perSet,
    setResults,
    effort,
    status,
    endReason,
  };
}

export function rideReducer(state: RideState, action: RideAction): RideState {
  switch (action.type) {
    case "tick":
      return handleTick(state, action);
    default:
      return state;
  }
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npx jest game/__tests__/rideReducer-test.ts`
Expected: PASS — 16 tests.

- [ ] **Step 6: Commit**

```bash
git add game/rideReducer.ts game/testing/helpers.ts game/__tests__/rideReducer-test.ts
git commit -m "feat: add ride reducer with landmark and effort-set accumulation"
```

---

### Task 8: Reducer — crack latching, pause, end, and reclassify

**Files:**
- Modify: `game/rideReducer.ts`
- Create: `game/__tests__/rideReducerOutcome-test.ts`

**Interfaces:**
- Consumes: everything from Task 7, plus `advanceShortfall`, `hasLatched` from `@/game/crackDetector`.
- Produces: no new exports — completes the `RideAction` handling declared in Task 7.

This is the trust model from the spec. Restating the rules it must satisfy:

| Ride ended by | `cracked` determined by |
|---|---|
| Finishing the stage | The detector, subject to post-ride `reclassify` |
| Exiting early | The rider's stated reason **alone** — an `"abandoned"` reason clears any existing latch |

- [ ] **Step 1: Write the failing test**

Create `game/__tests__/rideReducerOutcome-test.ts`:

```ts
import { ride, STAGE_1X300, startRide } from "@/game/testing/helpers";
import { rideReducer, type RideState } from "@/game/rideReducer";

// STAGE_1X300 is warmup 60s@150, work 300s@350, cooldown 60s@150.
const start = (): RideState => startRide(STAGE_1X300);

/** Warmup done, sitting at the start of the work interval. */
const atWork = (): RideState => ride(start(), 150, 60);

describe("crack latching", () => {
  it("does not latch on a brief dip", () => {
    const state = ride(atWork(), 200, 20);
    expect(state.cracked).toBe(false);
  });

  it("latches after a sustained shortfall", () => {
    const state = ride(atWork(), 200, 30);
    expect(state.cracked).toBe(true);
    expect(state.crackAtElapsedSec).toBe(90);
    expect(state.burnAtCrackJ).not.toBeNull();
  });

  it("resets the timer when the rider recovers", () => {
    let state = ride(atWork(), 200, 20);
    state = ride(state, 350, 5);
    state = ride(state, 200, 20);
    expect(state.cracked).toBe(false);
  });

  it("stays latched after a rally to the finish", () => {
    let state = ride(atWork(), 200, 30);
    state = ride(state, 350, 270);
    state = ride(state, 150, 60);
    expect(state.status).toBe("ended");
    expect(state.endReason).toBe("completed");
    expect(state.cracked).toBe(true);
  });

  it("records the burn at the moment of the latch, not at the end", () => {
    let state = ride(atWork(), 200, 30);
    const atLatch = state.burnAtCrackJ;
    state = ride(state, 350, 100);
    expect(state.burnAtCrackJ).toBe(atLatch);
    expect(state.effort.burnedJ).toBeGreaterThan(atLatch as number);
  });

  it("never latches during a non-work landmark", () => {
    const state = ride(start(), 0, 60);
    expect(state.cracked).toBe(false);
  });
});

describe("pause", () => {
  it("accumulates paused time and nothing else", () => {
    let state = ride(atWork(), 350, 10);
    const burnBefore = state.effort.burnedJ;
    const elapsedBefore = state.elapsedSec;

    state = rideReducer(state, { type: "pause" });
    state = ride(state, 0, 120);

    expect(state.pausedSec).toBe(120);
    expect(state.elapsedSec).toBe(elapsedBefore);
    expect(state.effort.burnedJ).toBe(burnBefore);
    expect(state.cracked).toBe(false);
  });

  it("survives a conversation far longer than the crack window", () => {
    let state = rideReducer(atWork(), { type: "pause" });
    state = ride(state, 0, 300);
    state = rideReducer(state, { type: "resume" });
    expect(state.cracked).toBe(false);
  });

  it("clears the shortfall timer on resume so a pre-break dip cannot carry over", () => {
    let state = ride(atWork(), 200, 25);
    state = rideReducer(state, { type: "pause" });
    state = rideReducer(state, { type: "resume" });
    state = ride(state, 200, 20);
    expect(state.cracked).toBe(false);
  });

  it("resumes normal accumulation", () => {
    let state = rideReducer(atWork(), { type: "pause" });
    state = ride(state, 0, 30);
    state = rideReducer(state, { type: "resume" });
    state = ride(state, 350, 10);
    expect(state.effort.burnedJ).toBe(1000);
  });
});

describe("early exit", () => {
  it("marks an 'I have to go' exit as abandoned but not cracked", () => {
    const state = rideReducer(ride(atWork(), 350, 30), {
      type: "end",
      reason: "abandoned",
    });
    expect(state.status).toBe("ended");
    expect(state.endReason).toBe("abandoned");
    expect(state.cracked).toBe(false);
  });

  it("marks an 'I'm cooked' exit as cracked", () => {
    const state = rideReducer(ride(atWork(), 350, 30), {
      type: "end",
      reason: "cracked",
    });
    expect(state.cracked).toBe(true);
    expect(state.burnAtCrackJ).not.toBeNull();
  });

  it("CLEARS an existing latch when the rider says they have to go", () => {
    const latched = ride(atWork(), 200, 30);
    expect(latched.cracked).toBe(true);

    const state = rideReducer(latched, { type: "end", reason: "abandoned" });
    expect(state.cracked).toBe(false);
    expect(state.burnAtCrackJ).toBeNull();
    expect(state.crackAtElapsedSec).toBeNull();
  });

  it("keeps the original latch moment when the rider confirms they cooked", () => {
    const latched = ride(atWork(), 200, 30);
    const state = rideReducer(latched, { type: "end", reason: "cracked" });
    expect(state.crackAtElapsedSec).toBe(latched.crackAtElapsedSec);
  });

  it("ignores an end action on an already-ended ride", () => {
    const ended = rideReducer(atWork(), { type: "end", reason: "abandoned" });
    const again = rideReducer(ended, { type: "end", reason: "cracked" });
    expect(again.cracked).toBe(false);
  });
});

describe("reclassify", () => {
  it("is rejected while the ride is active", () => {
    const state = rideReducer(ride(atWork(), 200, 30), {
      type: "reclassify",
      cracked: false,
    });
    expect(state.cracked).toBe(true);
  });

  it("clears a latch on a completed ride", () => {
    let state = ride(atWork(), 200, 30);
    state = ride(state, 350, 270);
    state = ride(state, 150, 60);
    expect(state.cracked).toBe(true);

    state = rideReducer(state, { type: "reclassify", cracked: false });
    expect(state.cracked).toBe(false);
    expect(state.burnAtCrackJ).toBeNull();
    expect(state.crackAtElapsedSec).toBeNull();
  });

  it("can set a crack the detector missed", () => {
    let state = ride(start(), 350, 420);
    expect(state.status).toBe("ended");
    state = rideReducer(state, { type: "reclassify", cracked: true });
    expect(state.cracked).toBe(true);
    expect(state.burnAtCrackJ).not.toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest game/__tests__/rideReducerOutcome-test.ts`
Expected: FAIL — several assertions fail because `cracked` is never set and pause/end/reclassify are no-ops.

- [ ] **Step 3: Add crack latching to the tick handler**

In `game/rideReducer.ts`, extend the crack import:

```ts
import {
  advanceShortfall,
  DEFAULT_CRACK_CONFIG,
  hasLatched,
  type CrackConfig,
} from "@/game/crackDetector";
```

Inside `handleTick`, immediately after the `const elapsedSec = state.elapsedSec + dt;` line, insert:

```ts
  let shortfallSec = state.shortfallSec;
  let cracked = state.cracked;
  let burnAtCrackJ = state.burnAtCrackJ;
  let crackAtElapsedSec = state.crackAtElapsedSec;

  if (landmark.isWork) {
    shortfallSec = advanceShortfall(
      shortfallSec,
      watts,
      landmark.targetWatts,
      dt,
      state.config.crack
    );
    if (!cracked && hasLatched(shortfallSec, state.config.crack)) {
      cracked = true;
      burnAtCrackJ = effort.burnedJ;
      crackAtElapsedSec = elapsedSec;
    }
  } else {
    shortfallSec = 0;
  }
```

Then, inside the `if (landmarkProgressSec >= landmark.durationSec) {` block, add a reset alongside the index advance (right after `landmarkProgressSec = 0;`):

```ts
    shortfallSec = 0;
```

Finally, add the four fields to the returned object in `handleTick`, after `effort,`:

```ts
    shortfallSec,
    cracked,
    burnAtCrackJ,
    crackAtElapsedSec,
```

- [ ] **Step 4: Add the pause short-circuit**

Still in `handleTick`, insert this immediately after the `if (state.status === "ended") return state;` guard:

```ts
  if (state.paused) {
    return { ...state, pausedSec: state.pausedSec + action.dt };
  }
```

- [ ] **Step 5: Implement the remaining actions**

Replace the `rideReducer` switch in `game/rideReducer.ts` with:

```ts
export function rideReducer(state: RideState, action: RideAction): RideState {
  switch (action.type) {
    case "tick":
      return handleTick(state, action);

    case "pause":
      if (state.status === "ended" || state.paused) return state;
      return { ...state, paused: true };

    case "resume":
      if (state.status === "ended" || !state.paused) return state;
      // Reset the shortfall timer so a dip from before the break cannot carry across it.
      return { ...state, paused: false, shortfallSec: 0 };

    case "end": {
      if (state.status === "ended") return state;
      const cracked = action.reason === "cracked";
      return {
        ...state,
        status: "ended",
        endReason: "abandoned",
        paused: false,
        // The rider's stated reason is the final word on an early exit: "I have to
        // go" clears any latch the detector set, and "I'm cooked" keeps the original
        // latch moment if there was one.
        cracked,
        burnAtCrackJ: cracked ? state.burnAtCrackJ ?? state.effort.burnedJ : null,
        crackAtElapsedSec: cracked ? state.crackAtElapsedSec ?? state.elapsedSec : null,
      };
    }

    case "reclassify": {
      if (state.status !== "ended") return state;
      return action.cracked
        ? {
            ...state,
            cracked: true,
            burnAtCrackJ: state.burnAtCrackJ ?? state.effort.burnedJ,
            crackAtElapsedSec: state.crackAtElapsedSec ?? state.elapsedSec,
          }
        : { ...state, cracked: false, burnAtCrackJ: null, crackAtElapsedSec: null };
    }

    default:
      return state;
  }
}
```

- [ ] **Step 6: Run both reducer suites to verify they pass**

Run: `npx jest game/__tests__/rideReducer-test.ts game/__tests__/rideReducerOutcome-test.ts`
Expected: PASS — 16 + 18 tests. Task 7's suite must still pass unchanged.

- [ ] **Step 7: Commit**

```bash
git add game/rideReducer.ts game/__tests__/rideReducerOutcome-test.ts
git commit -m "feat: add crack latching, pause, and rider-authoritative exit"
```

---

### Task 9: Selectors

**Files:**
- Create: `game/selectors.ts`
- Create: `game/__tests__/selectors-test.ts`

**Interfaces:**
- Consumes: `RideState`, `EffortSetResult` from `@/game/rideReducer`; `Landmark` from `@/game/types`; `toMatches` from `@/game/effortBudget`.
- Produces: `selectCurrentLandmark`, `selectStoryProgressPct`, `selectMatchesBurned`, `selectPaused`, `selectCracked`, `selectNeedsCrackConfirmation`, `selectSetResults`, `selectNewPRs`.

- [ ] **Step 1: Write the failing test**

Create `game/__tests__/selectors-test.ts`:

```ts
import { FTP, ride, STAGE_2X60, startRide } from "@/game/testing/helpers";
import { rideReducer, type RideState } from "@/game/rideReducer";
import {
  selectCracked,
  selectCurrentLandmark,
  selectMatchesBurned,
  selectNeedsCrackConfirmation,
  selectNewPRs,
  selectPaused,
  selectStoryProgressPct,
} from "@/game/selectors";
import { generateStage } from "@/game/storyGenerator";

const start = (): RideState => startRide(STAGE_2X60);

describe("selectCurrentLandmark", () => {
  it("returns the landmark in progress", () => {
    expect(selectCurrentLandmark(start())?.index).toBe(0);
  });

  it("returns null once the ride has ended", () => {
    expect(selectCurrentLandmark(ride(start(), 200, 300))).toBeNull();
  });
});

describe("selectStoryProgressPct", () => {
  it("is 0 at the start", () => {
    expect(selectStoryProgressPct(start())).toBe(0);
  });

  it("tracks elapsed time against total stage duration", () => {
    expect(selectStoryProgressPct(ride(start(), 200, 150))).toBeCloseTo(50, 5);
  });

  it("caps at 100", () => {
    expect(selectStoryProgressPct(ride(start(), 200, 300))).toBe(100);
  });

  it("is 0 for an empty stage rather than NaN", () => {
    expect(selectStoryProgressPct(startRide(generateStage([], FTP)))).toBe(0);
  });
});

describe("selectMatchesBurned", () => {
  it("is 0 before any supra-threshold work", () => {
    expect(selectMatchesBurned(start())).toBe(0);
  });

  it("converts burned joules into whole matches", () => {
    // joulesPerMatch = 250 * 20 = 5000. 100W over for 300s = 30000 J = 6 matches.
    const state = ride(start(), 350, 300);
    expect(selectMatchesBurned(state)).toBe(6);
  });
});

describe("selectPaused / selectCracked", () => {
  it("reports the pause state", () => {
    expect(selectPaused(rideReducer(start(), { type: "pause" }))).toBe(true);
  });

  it("reports the crack state", () => {
    expect(selectCracked(start())).toBe(false);
  });
});

describe("selectNeedsCrackConfirmation", () => {
  it("is false while the ride is active", () => {
    let state = ride(start(), 150, 60);
    state = ride(state, 200, 30);
    expect(state.cracked).toBe(true);
    expect(selectNeedsCrackConfirmation(state)).toBe(false);
  });

  it("is true for a detector latch on a completed ride", () => {
    let state = ride(start(), 150, 60);
    state = ride(state, 200, 30);
    state = ride(state, 200, 210);
    expect(state.endReason).toBe("completed");
    expect(selectNeedsCrackConfirmation(state)).toBe(true);
  });

  it("is false after a clean completed ride", () => {
    expect(selectNeedsCrackConfirmation(ride(start(), 350, 300))).toBe(false);
  });

  it("is false after an early exit, where the rider already gave a reason", () => {
    let state = ride(start(), 150, 60);
    state = ride(state, 200, 30);
    state = rideReducer(state, { type: "end", reason: "cracked" });
    expect(selectNeedsCrackConfirmation(state)).toBe(false);
  });
});

describe("selectNewPRs", () => {
  it("returns only the results flagged as records", () => {
    const state = ride(startRide(STAGE_2X60, { "2x60": 999 }), 150, 300);
    expect(selectNewPRs(state)).toEqual([]);
  });

  it("returns a first-ever result", () => {
    const state = ride(start(), 300, 300);
    expect(selectNewPRs(state).map((r) => r.patternKey)).toEqual(["2x60"]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest game/__tests__/selectors-test.ts`
Expected: FAIL — `Cannot find module '@/game/selectors'`.

- [ ] **Step 3: Implement the selectors**

Create `game/selectors.ts`:

```ts
import { toMatches } from "@/game/effortBudget";
import type { EffortSetResult, RideState } from "@/game/rideReducer";
import type { Landmark } from "@/game/types";

export function selectCurrentLandmark(state: RideState): Landmark | null {
  return state.stage.landmarks[state.currentLandmarkIndex] ?? null;
}

export function selectStoryProgressPct(state: RideState): number {
  const total = state.stage.totalDurationSec;
  if (total <= 0) return 0;
  return Math.min(100, (state.elapsedSec / total) * 100);
}

export function selectMatchesBurned(state: RideState): number {
  return toMatches(state.effort.burnedJ, state.config.budget);
}

export function selectPaused(state: RideState): boolean {
  return state.paused;
}

export function selectCracked(state: RideState): boolean {
  return state.cracked;
}

/**
 * True only when the detector latched on a ride the rider actually finished.
 * A rider who exited early already gave a reason, and a clean ride has nothing
 * to confirm — neither should be asked.
 */
export function selectNeedsCrackConfirmation(state: RideState): boolean {
  return state.status === "ended" && state.endReason === "completed" && state.cracked;
}

export function selectSetResults(state: RideState): EffortSetResult[] {
  return state.setResults;
}

export function selectNewPRs(state: RideState): EffortSetResult[] {
  return state.setResults.filter((result) => result.isNewPR);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest game/__tests__/selectors-test.ts`
Expected: PASS — 16 tests.

- [ ] **Step 5: Commit**

```bash
git add game/selectors.ts game/__tests__/selectors-test.ts
git commit -m "feat: add pure selectors over ride state"
```

---

### Task 10: Learned capacity

**Files:**
- Create: `game/capacity.ts`
- Create: `game/__tests__/capacity-test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `RideOutcome`, `CapacityEstimate`, `DEFAULT_WINDOW_DAYS`, `estimateCapacity(outcomes, nowMs, windowDays?)`, `selectCapacityBracket(estimate, joulesPerMatch)`.

`nowMs` is a parameter, never `Date.now()` — see Global Constraints.

- [ ] **Step 1: Write the failing test**

Create `game/__tests__/capacity-test.ts`:

```ts
import {
  estimateCapacity,
  selectCapacityBracket,
  type RideOutcome,
} from "@/game/capacity";

const NOW = 1_700_000_000_000;
const DAY = 86_400_000;

const outcome = (over: Partial<RideOutcome>): RideOutcome => ({
  rideId: "r1",
  endedAtMs: NOW - DAY,
  ftpAtRide: 250,
  totalBurnJ: 10000,
  cracked: false,
  burnAtCrackJ: null,
  endReason: "completed",
  ...over,
});

describe("estimateCapacity", () => {
  it("returns nulls with no history", () => {
    expect(estimateCapacity([], NOW)).toEqual({
      lowerJ: null,
      upperJ: null,
      inverted: false,
      sampleCount: 0,
    });
  });

  it("takes the highest survived burn as the lower bound", () => {
    const estimate = estimateCapacity(
      [outcome({ totalBurnJ: 10000 }), outcome({ totalBurnJ: 25000 })],
      NOW
    );
    expect(estimate.lowerJ).toBe(25000);
  });

  it("takes the lowest crack burn as the upper bound", () => {
    const estimate = estimateCapacity(
      [
        outcome({ cracked: true, burnAtCrackJ: 40000 }),
        outcome({ cracked: true, burnAtCrackJ: 32000 }),
      ],
      NOW
    );
    expect(estimate.upperJ).toBe(32000);
  });

  it("counts an abandoned ride toward the lower bound", () => {
    const estimate = estimateCapacity(
      [outcome({ totalBurnJ: 30000, endReason: "abandoned", cracked: false })],
      NOW
    );
    expect(estimate.lowerJ).toBe(30000);
  });

  it("excludes a cracked ride from the lower bound", () => {
    const estimate = estimateCapacity(
      [outcome({ totalBurnJ: 99000, cracked: true, burnAtCrackJ: 50000 })],
      NOW
    );
    expect(estimate.lowerJ).toBeNull();
    expect(estimate.upperJ).toBe(50000);
  });

  it("has no upper bound at cold start", () => {
    expect(estimateCapacity([outcome({})], NOW).upperJ).toBeNull();
  });

  it("ignores rides outside the window", () => {
    const estimate = estimateCapacity(
      [outcome({ totalBurnJ: 99000, endedAtMs: NOW - 120 * DAY })],
      NOW
    );
    expect(estimate.lowerJ).toBeNull();
    expect(estimate.sampleCount).toBe(0);
  });

  it("honours a custom window", () => {
    const estimate = estimateCapacity(
      [outcome({ totalBurnJ: 20000, endedAtMs: NOW - 20 * DAY })],
      NOW,
      7
    );
    expect(estimate.sampleCount).toBe(0);
  });

  it("flags an inverted bracket rather than clamping it", () => {
    const estimate = estimateCapacity(
      [
        outcome({ totalBurnJ: 60000 }),
        outcome({ cracked: true, burnAtCrackJ: 30000 }),
      ],
      NOW
    );
    expect(estimate.lowerJ).toBe(60000);
    expect(estimate.upperJ).toBe(30000);
    expect(estimate.inverted).toBe(true);
  });

  it("ignores a cracked ride with no recorded crack burn", () => {
    const estimate = estimateCapacity(
      [outcome({ cracked: true, burnAtCrackJ: null })],
      NOW
    );
    expect(estimate.upperJ).toBeNull();
  });
});

describe("selectCapacityBracket", () => {
  it("shows nothing with no data", () => {
    const bracket = selectCapacityBracket(
      { lowerJ: null, upperJ: null, inverted: false, sampleCount: 0 },
      5000
    );
    expect(bracket).toEqual({ lowerMatches: null, upperMatches: null, showBracket: false });
  });

  it("shows the lower bound alone at cold start", () => {
    const bracket = selectCapacityBracket(
      { lowerJ: 42000, upperJ: null, inverted: false, sampleCount: 3 },
      1000
    );
    expect(bracket).toEqual({ lowerMatches: 42, upperMatches: null, showBracket: false });
  });

  it("shows a full bracket once a crack has landed", () => {
    const bracket = selectCapacityBracket(
      { lowerJ: 30000, upperJ: 45000, inverted: false, sampleCount: 5 },
      1000
    );
    expect(bracket).toEqual({ lowerMatches: 30, upperMatches: 45, showBracket: true });
  });

  it("falls back to the lower bound when the bracket is inverted", () => {
    const bracket = selectCapacityBracket(
      { lowerJ: 60000, upperJ: 30000, inverted: true, sampleCount: 5 },
      1000
    );
    expect(bracket).toEqual({ lowerMatches: 60, upperMatches: 30, showBracket: false });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest game/__tests__/capacity-test.ts`
Expected: FAIL — `Cannot find module '@/game/capacity'`.

- [ ] **Step 3: Implement the capacity model**

Create `game/capacity.ts`:

```ts
/** One ride's contribution to the capacity model. */
export interface RideOutcome {
  rideId: string;
  endedAtMs: number;
  ftpAtRide: number;
  totalBurnJ: number;
  cracked: boolean;
  burnAtCrackJ: number | null;
  endReason: "completed" | "abandoned";
}

export interface CapacityEstimate {
  /** Highest burn survived without cracking. Null until any such ride exists. */
  lowerJ: number | null;
  /** Lowest burn at which the rider cracked. Null at cold start. */
  upperJ: number | null;
  inverted: boolean;
  sampleCount: number;
}

export interface CapacityBracket {
  lowerMatches: number | null;
  upperMatches: number | null;
  showBracket: boolean;
}

export const DEFAULT_WINDOW_DAYS = 90;

const MS_PER_DAY = 86_400_000;

/**
 * Bracket the rider's capacity between the most they have survived and the least
 * that has cracked them. A rolling window keeps one bad day from permanently
 * depressing the ceiling, and stops the bracket mixing rides measured against
 * materially different FTPs.
 */
export function estimateCapacity(
  outcomes: RideOutcome[],
  nowMs: number,
  windowDays: number = DEFAULT_WINDOW_DAYS
): CapacityEstimate {
  const cutoff = nowMs - windowDays * MS_PER_DAY;
  const inWindow = outcomes.filter((o) => o.endedAtMs >= cutoff);

  // Non-cracked rides include abandoned ones on purpose: burning 300 matches and
  // leaving early still proves the rider survived 300 matches.
  const survived = inWindow.filter((o) => !o.cracked).map((o) => o.totalBurnJ);

  const crackBurns = inWindow
    .filter((o) => o.cracked && o.burnAtCrackJ !== null)
    .map((o) => o.burnAtCrackJ as number);

  const lowerJ = survived.length > 0 ? Math.max(...survived) : null;
  const upperJ = crackBurns.length > 0 ? Math.min(...crackBurns) : null;

  return {
    lowerJ,
    upperJ,
    inverted: lowerJ !== null && upperJ !== null && lowerJ > upperJ,
    sampleCount: inWindow.length,
  };
}

/**
 * Present the estimate in matches. The bracket is only shown once it is both
 * complete and coherent; otherwise the caller falls back to the lower bound
 * alone ("most you've handled: 42 matches") rather than inventing a ceiling.
 */
export function selectCapacityBracket(
  estimate: CapacityEstimate,
  joulesPerMatch: number
): CapacityBracket {
  const toMatches = (value: number | null) =>
    value === null ? null : Math.floor(value / joulesPerMatch);

  return {
    lowerMatches: toMatches(estimate.lowerJ),
    upperMatches: toMatches(estimate.upperJ),
    showBracket:
      estimate.lowerJ !== null && estimate.upperJ !== null && !estimate.inverted,
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest game/__tests__/capacity-test.ts`
Expected: PASS — 14 tests.

- [ ] **Step 5: Commit**

```bash
git add game/capacity.ts game/__tests__/capacity-test.ts
git commit -m "feat: add learned capacity bracket from ride history"
```

---

### Task 11: Ride commit payload

**Files:**
- Create: `game/rideCommit.ts`
- Create: `game/__tests__/rideCommit-test.ts`

**Interfaces:**
- Consumes: `RideState`, `EffortSetResult` from `@/game/rideReducer`.
- Produces: `RideCommit`, `buildRideCommit(state, options): RideCommit`.

This keeps `services/` from depending on reducer internals. `options` carries the values `/game` must not source itself: `{ rideId, ftpAtRide, endedAtMs }`.

- [ ] **Step 1: Write the failing test**

Create `game/__tests__/rideCommit-test.ts`:

```ts
import { FTP, ride, STAGE_2X60, startRide } from "@/game/testing/helpers";
import { buildRideCommit } from "@/game/rideCommit";
import { rideReducer, type RideState } from "@/game/rideReducer";

const NOW = 1_700_000_000_000;

const start = (prs: Record<string, number> = {}): RideState =>
  startRide(STAGE_2X60, prs);

const options = { rideId: "ride-1", ftpAtRide: FTP, endedAtMs: NOW };

describe("buildRideCommit", () => {
  it("carries the workout signature and stored FTP", () => {
    const commit = buildRideCommit(ride(start(), 300, 300), options);
    expect(commit.workoutSignature).toBe(STAGE_2X60.workoutSignature);
    expect(commit.ftpAtRide).toBe(FTP);
    expect(commit.endedAtMs).toBe(NOW);
  });

  it("reports the burn totals", () => {
    const commit = buildRideCommit(ride(start(), 350, 300), options);
    expect(commit.totalBurnJ).toBeGreaterThan(0);
    expect(commit.peakBurnJ).toBeGreaterThanOrEqual(commit.totalBurnJ);
  });

  it("reports a clean completion", () => {
    // Must ride ON target (350W). At 300W the rider is >10% under the work
    // landmarks' 350W target, so the detector latches a crack after 30s and
    // this would not be a clean completion at all.
    const commit = buildRideCommit(ride(start(), 350, 300), options);
    expect(commit.endReason).toBe("completed");
    expect(commit.cracked).toBe(false);
    expect(commit.burnAtCrackJ).toBeNull();
  });

  it("includes only the set results that beat their record", () => {
    const commit = buildRideCommit(ride(start({ "2x60": 999 }), 300, 300), options);
    expect(commit.records).toEqual([]);
  });

  it("includes a record-beating result", () => {
    const commit = buildRideCommit(ride(start({ "2x60": 100 }), 300, 300), options);
    expect(commit.records).toEqual([{ patternKey: "2x60", bestAvgWatts: 300 }]);
  });

  it("counts a completed ride toward the rides counter", () => {
    expect(buildRideCommit(ride(start(), 300, 300), options).countsAsCompletedRide).toBe(true);
  });

  it("does not count an abandoned ride toward the rides counter", () => {
    const state = rideReducer(ride(start(), 300, 100), {
      type: "end",
      reason: "abandoned",
    });
    expect(buildRideCommit(state, options).countsAsCompletedRide).toBe(false);
  });

  it("carries the crack metadata through", () => {
    const state = rideReducer(ride(start(), 300, 100), { type: "end", reason: "cracked" });
    const commit = buildRideCommit(state, options);
    expect(commit.cracked).toBe(true);
    expect(commit.burnAtCrackJ).not.toBeNull();
    expect(commit.crackAtElapsedSec).not.toBeNull();
  });

  it("reports paused time", () => {
    let state = rideReducer(start(), { type: "pause" });
    state = ride(state, 0, 45);
    expect(buildRideCommit(state, options).pausedSec).toBe(45);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest game/__tests__/rideCommit-test.ts`
Expected: FAIL — `Cannot find module '@/game/rideCommit'`.

- [ ] **Step 3: Implement the payload builder**

Create `game/rideCommit.ts`:

```ts
import type { RideState } from "@/game/rideReducer";

export interface RideCommitRecord {
  patternKey: string;
  bestAvgWatts: number;
}

export interface RideCommit {
  rideId: string;
  workoutSignature: string;
  endedAtMs: number;
  ftpAtRide: number;
  totalBurnJ: number;
  peakBurnJ: number;
  cracked: boolean;
  burnAtCrackJ: number | null;
  crackAtElapsedSec: number | null;
  pausedSec: number;
  endReason: "completed" | "abandoned";
  /** Only the results that beat their loaded record. */
  records: RideCommitRecord[];
  countsAsCompletedRide: boolean;
}

export interface BuildRideCommitOptions {
  rideId: string;
  ftpAtRide: number;
  endedAtMs: number;
}

/**
 * Flatten a finished ride into the plain payload the persistence layer writes,
 * so `services/` never depends on reducer internals. Call this AFTER any
 * post-ride reclassification, so the corrected label is what gets stored.
 */
export function buildRideCommit(
  state: RideState,
  options: BuildRideCommitOptions
): RideCommit {
  const endReason = state.endReason ?? "abandoned";

  return {
    rideId: options.rideId,
    workoutSignature: state.stage.workoutSignature,
    endedAtMs: options.endedAtMs,
    ftpAtRide: options.ftpAtRide,
    totalBurnJ: state.effort.burnedJ,
    peakBurnJ: state.effort.peakBurnedJ,
    cracked: state.cracked,
    burnAtCrackJ: state.burnAtCrackJ,
    crackAtElapsedSec: state.crackAtElapsedSec,
    pausedSec: state.pausedSec,
    endReason,
    records: state.setResults
      .filter((result) => result.isNewPR)
      .map((result) => ({ patternKey: result.patternKey, bestAvgWatts: result.avgWatts })),
    countsAsCompletedRide: endReason === "completed",
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest game/__tests__/rideCommit-test.ts`
Expected: PASS — 9 tests.

- [ ] **Step 5: Commit**

```bash
git add game/rideCommit.ts game/__tests__/rideCommit-test.ts
git commit -m "feat: derive a flat ride commit payload from ride state"
```

---

### Task 12: Firestore persistence

**Files:**
- Create: `services/effortRecords.ts`
- Create: `services/__tests__/effortRecords-test.ts`

**Interfaces:**
- Consumes: `RideCommit` from `@/game/rideCommit`; `RideOutcome` from `@/game/capacity`.
- Produces: `EffortRecord`, `loadEffortPRs(patternKeys)`, `commitRideRecords(commit)`, `loadRecentOutcomes(windowDays, nowMs)`, `commitRideOutcome(commit)`.

Collections, per the spec:
- `users/{uid}/effortRecords/{patternKey}` → `{ patternKey, bestAvgWatts, achievedAt, rideId }`
- `users/{uid}/rideOutcomes/{rideId}` → the outcome fields

Use single quotes here to match `services/firestore.ts`.

- [ ] **Step 1: Write the failing test**

Create `services/__tests__/effortRecords-test.ts`:

```ts
import type { RideCommit } from '@/game/rideCommit';

// The firestore mock is built entirely inside the jest.mock factory so it has no
// out-of-scope references. babel-plugin-jest-hoist hoists jest.mock() calls above
// all imports (including the value import of '@/services/effortRecords' below),
// so a factory that closes over module-scope consts would read them before they
// are initialized (a TDZ ReferenceError) the moment the mocked module is actually
// required. Keeping all mutable state inside the factory and exposing it via a
// `__state` property on the mocked default export avoids that hazard entirely.
// Note: the `mock` name prefix alone does NOT fix this — it only silences the
// static out-of-scope check, not the initialization-order problem.
jest.mock('@react-native-firebase/firestore', () => {
  const state = {
    serverTimestamp: { __type: 'serverTimestamp' } as any,
    docSnapshots: new Map<string, any>(),
    setCalls: [] as { path: string; data: any; options: any }[],
    updateCalls: [] as { path: string; data: any }[],
    outcomeDocs: [] as any[],
  };

  const makeDoc = (path: string): any => ({
    get: jest.fn(async () => ({
      exists: () => state.docSnapshots.has(path),
      data: () => state.docSnapshots.get(path),
    })),
    set: jest.fn(async (data: any, options: any) => {
      state.setCalls.push({ path, data, options });
      state.docSnapshots.set(path, { ...(state.docSnapshots.get(path) ?? {}), ...data });
    }),
    update: jest.fn(async (data: any) => {
      state.updateCalls.push({ path, data });
    }),
    collection: jest.fn((name: string) => makeCollection(`${path}/${name}`)),
  });

  const makeCollection = (path: string): any => {
    const collection: any = {
      doc: jest.fn((id: string) => makeDoc(`${path}/${id}`)),
      where: jest.fn(() => collection),
      get: jest.fn(async () => ({
        docs: state.outcomeDocs.map((d: any) => ({ data: () => d })),
      })),
    };
    return collection;
  };

  const mockFirestoreFn: any = jest.fn(() => ({
    collection: jest.fn((name: string) => makeCollection(name)),
  }));
  mockFirestoreFn.FieldValue = {
    serverTimestamp: jest.fn(() => state.serverTimestamp),
    increment: jest.fn((n: number) => ({ __type: 'increment', n })),
  };
  mockFirestoreFn.__state = state;

  return { __esModule: true, default: mockFirestoreFn };
});

jest.mock('@react-native-firebase/auth', () => ({
  getAuth: jest.fn(() => ({ currentUser: { uid: 'user-1' } })),
}));

import mockFirestoreDefault from '@react-native-firebase/firestore';

import {
  commitRideOutcome,
  commitRideRecords,
  loadEffortPRs,
  loadRecentOutcomes,
} from '@/services/effortRecords';

// Reach into the self-contained mock's tracking state. These are plain aliases
// (not copies) of the objects the factory above created, so mutating them here
// (docSnapshots.clear(), etc.) is visible to the mock on the next call.
const state: any = (mockFirestoreDefault as any).__state;
const docSnapshots: Map<string, any> = state.docSnapshots;
const setCalls: { path: string; data: any; options: any }[] = state.setCalls;
const updateCalls: { path: string; data: any }[] = state.updateCalls;
const mockServerTimestamp = state.serverTimestamp;

const commit: RideCommit = {
  rideId: 'ride-1',
  workoutSignature: 'abcd1234',
  endedAtMs: 1_700_000_000_000,
  ftpAtRide: 250,
  totalBurnJ: 30000,
  peakBurnJ: 32000,
  cracked: false,
  burnAtCrackJ: null,
  crackAtElapsedSec: null,
  pausedSec: 0,
  endReason: 'completed',
  records: [{ patternKey: '4x120', bestAvgWatts: 320 }],
  countsAsCompletedRide: true,
};

beforeEach(() => {
  docSnapshots.clear();
  setCalls.length = 0;
  updateCalls.length = 0;
  state.outcomeDocs = [];
  jest.clearAllMocks();
});

describe('loadEffortPRs', () => {
  it('returns an empty map when asked for nothing', async () => {
    expect(await loadEffortPRs([])).toEqual({});
  });

  it('omits patterns with no stored record', async () => {
    expect(await loadEffortPRs(['4x120'])).toEqual({});
  });

  it('returns stored bests keyed by pattern', async () => {
    docSnapshots.set('users/user-1/effortRecords/4x120', {
      patternKey: '4x120',
      bestAvgWatts: 305,
    });
    expect(await loadEffortPRs(['4x120'])).toEqual({ '4x120': 305 });
  });
});

describe('commitRideRecords', () => {
  it('writes an improvement with a server timestamp', async () => {
    await commitRideRecords(commit);
    const written = setCalls.find((c) => c.path.includes('effortRecords/4x120'));
    expect(written?.data).toMatchObject({
      patternKey: '4x120',
      bestAvgWatts: 320,
      rideId: 'ride-1',
      achievedAt: mockServerTimestamp,
    });
    expect(written?.options).toEqual({ merge: true });
  });

  it('does not write when the stored record is already better', async () => {
    docSnapshots.set('users/user-1/effortRecords/4x120', {
      patternKey: '4x120',
      bestAvgWatts: 400,
    });
    await commitRideRecords(commit);
    expect(setCalls.filter((c) => c.path.includes('effortRecords'))).toHaveLength(0);
  });

  it('increments the rides counter on a completed ride', async () => {
    await commitRideRecords(commit);
    expect(setCalls.some((c) => c.path === 'users/user-1')).toBe(true);
  });

  it('does not increment the rides counter on an abandoned ride', async () => {
    await commitRideRecords({ ...commit, countsAsCompletedRide: false, records: [] });
    expect(setCalls.some((c) => c.path === 'users/user-1')).toBe(false);
  });
});

describe('commitRideOutcome', () => {
  it('writes an outcome document for a completed ride', async () => {
    await commitRideOutcome(commit);
    const written = setCalls.find((c) => c.path.includes('rideOutcomes/ride-1'));
    expect(written?.data).toMatchObject({
      rideId: 'ride-1',
      ftpAtRide: 250,
      totalBurnJ: 30000,
      cracked: false,
      endReason: 'completed',
    });
  });

  it('writes an outcome document for an abandoned ride too', async () => {
    await commitRideOutcome({ ...commit, endReason: 'abandoned', countsAsCompletedRide: false });
    const written = setCalls.find((c) => c.path.includes('rideOutcomes/ride-1'));
    expect(written?.data).toMatchObject({ endReason: 'abandoned' });
  });
});

describe('loadRecentOutcomes', () => {
  it('returns stored outcomes', async () => {
    state.outcomeDocs = [
      {
        rideId: 'ride-0',
        endedAtMs: 1_699_000_000_000,
        ftpAtRide: 250,
        totalBurnJ: 20000,
        cracked: false,
        burnAtCrackJ: null,
        endReason: 'completed',
      },
    ];
    const outcomes = await loadRecentOutcomes(90, 1_700_000_000_000);
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0].rideId).toBe('ride-0');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest services/__tests__/effortRecords-test.ts`
Expected: FAIL — `Cannot find module '@/services/effortRecords'`.

- [ ] **Step 3: Implement persistence**

Create `services/effortRecords.ts`:

```ts
import { getAuth } from '@react-native-firebase/auth';
import firestore from '@react-native-firebase/firestore';

import type { RideOutcome } from '@/game/capacity';
import type { RideCommit } from '@/game/rideCommit';

export interface EffortRecord {
  patternKey: string;
  bestAvgWatts: number;
  achievedAt?: any;
  rideId: string;
}

const MS_PER_DAY = 86_400_000;

const userDoc = () => {
  const user = getAuth().currentUser;
  if (!user) throw new Error('User not authenticated');
  return firestore().collection('users').doc(user.uid);
};

/**
 * Load the rider's current bests for the effort structures this workout contains,
 * so the reducer can flag a new record live rather than only after the ride.
 */
export const loadEffortPRs = async (
  patternKeys: string[]
): Promise<Record<string, number>> => {
  if (patternKeys.length === 0) return {};

  const records = userDoc().collection('effortRecords');
  const snapshots = await Promise.all(
    patternKeys.map((key) => records.doc(key).get())
  );

  const result: Record<string, number> = {};
  snapshots.forEach((snapshot, index) => {
    if (!snapshot.exists()) return;
    const data = snapshot.data() as EffortRecord | undefined;
    if (data?.bestAvgWatts !== undefined) {
      result[patternKeys[index]] = data.bestAvgWatts;
    }
  });
  return result;
};

/**
 * Write any effort-structure records this ride improved on, and bump the profile
 * ride counter. Abandoned rides record their results but do not count as a
 * completed workout.
 */
export const commitRideRecords = async (commit: RideCommit): Promise<void> => {
  const doc = userDoc();
  const records = doc.collection('effortRecords');

  for (const record of commit.records) {
    const snapshot = await records.doc(record.patternKey).get();
    const existing = snapshot.exists()
      ? (snapshot.data() as EffortRecord | undefined)?.bestAvgWatts
      : undefined;

    if (existing !== undefined && existing >= record.bestAvgWatts) continue;

    await records.doc(record.patternKey).set(
      {
        patternKey: record.patternKey,
        bestAvgWatts: record.bestAvgWatts,
        rideId: commit.rideId,
        achievedAt: firestore.FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }

  if (commit.countsAsCompletedRide) {
    await doc.set(
      { rides: firestore.FieldValue.increment(1) },
      { merge: true }
    );
  }
};

/**
 * Record the ride's outcome for the capacity model. Abandoned rides are stored
 * too — they carry a valid survived-burn lower bound.
 */
export const commitRideOutcome = async (commit: RideCommit): Promise<void> => {
  await userDoc()
    .collection('rideOutcomes')
    .doc(commit.rideId)
    .set(
      {
        rideId: commit.rideId,
        workoutSignature: commit.workoutSignature,
        endedAtMs: commit.endedAtMs,
        ftpAtRide: commit.ftpAtRide,
        totalBurnJ: commit.totalBurnJ,
        peakBurnJ: commit.peakBurnJ,
        cracked: commit.cracked,
        burnAtCrackJ: commit.burnAtCrackJ,
        crackAtElapsedSec: commit.crackAtElapsedSec,
        pausedSec: commit.pausedSec,
        endReason: commit.endReason,
      },
      { merge: true }
    );
};

export const loadRecentOutcomes = async (
  windowDays: number,
  nowMs: number
): Promise<RideOutcome[]> => {
  const cutoff = nowMs - windowDays * MS_PER_DAY;
  const snapshot = await userDoc()
    .collection('rideOutcomes')
    .where('endedAtMs', '>=', cutoff)
    .get();

  return snapshot.docs.map((doc) => doc.data() as RideOutcome);
};
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest services/__tests__/effortRecords-test.ts`
Expected: PASS — 10 tests.

- [ ] **Step 5: Commit**

```bash
git add services/effortRecords.ts services/__tests__/effortRecords-test.ts
git commit -m "feat: persist effort records and ride outcomes to firestore"
```

---

### Task 13: Simulated power feed

**Files:**
- Create: `game/simulatedFeed.ts`
- Create: `game/__tests__/simulatedFeed-test.ts`

**Interfaces:**
- Consumes: `Stage` from `@/game/types`; `mulberry32` from `@/game/storySignature`; `RideState`, `RideAction` from `@/game/rideReducer`.
- Produces: `SimulationOptions`, `landmarkAtElapsed(stage, elapsedSec)`, `nextSample(stage, elapsedSec, rng, options)`, `simulateRide(stage, onTick, options?)`.

`nextSample` is pure and carries the tests; `simulateRide` is the thin `setInterval` wrapper that real BLE will later replace.

- [ ] **Step 1: Write the failing test**

Create `game/__tests__/simulatedFeed-test.ts`:

```ts
import { STAGE_1X300 as stage } from "@/game/testing/helpers";
import { landmarkAtElapsed, nextSample } from "@/game/simulatedFeed";
import { mulberry32 } from "@/game/storySignature";

// STAGE_1X300: warmup 60s@150, work 300s@350, cooldown 60s@150 (420s total).
const options = { noiseWatts: 10, compliance: 1 };

describe("landmarkAtElapsed", () => {
  it("returns the first landmark at the start", () => {
    expect(landmarkAtElapsed(stage, 0)?.index).toBe(0);
  });

  it("returns the landmark spanning the elapsed second", () => {
    expect(landmarkAtElapsed(stage, 75)?.index).toBe(1);
  });

  it("returns null past the end of the stage", () => {
    expect(landmarkAtElapsed(stage, 500)).toBeNull();
  });
});

describe("nextSample", () => {
  it("tracks the current landmark's target", () => {
    const sample = nextSample(stage, 75, mulberry32(1), options);
    expect(sample).not.toBeNull();
    expect(Math.abs((sample as { watts: number }).watts - 350)).toBeLessThanOrEqual(10);
  });

  it("scales power down when compliance is below 1", () => {
    const sample = nextSample(stage, 75, mulberry32(1), { noiseWatts: 0, compliance: 0.5 });
    expect((sample as { watts: number }).watts).toBe(175);
  });

  it("never returns negative watts", () => {
    const rng = mulberry32(7);
    for (let i = 0; i < 50; i++) {
      const sample = nextSample(stage, 10, rng, { noiseWatts: 500, compliance: 0 });
      expect((sample as { watts: number }).watts).toBeGreaterThanOrEqual(0);
    }
  });

  it("is deterministic for a given seed", () => {
    const a = nextSample(stage, 75, mulberry32(42), options);
    const b = nextSample(stage, 75, mulberry32(42), options);
    expect(a).toEqual(b);
  });

  it("returns null past the end of the stage", () => {
    expect(nextSample(stage, 999, mulberry32(1), options)).toBeNull();
  });

  it("produces a plausible heart rate", () => {
    const sample = nextSample(stage, 75, mulberry32(3), options) as { hr: number };
    expect(sample.hr).toBeGreaterThan(60);
    expect(sample.hr).toBeLessThan(220);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest game/__tests__/simulatedFeed-test.ts`
Expected: FAIL — `Cannot find module '@/game/simulatedFeed'`.

- [ ] **Step 3: Implement the feed**

Create `game/simulatedFeed.ts`:

```ts
import type { RideAction } from "@/game/rideReducer";
import { mulberry32 } from "@/game/storySignature";
import type { Landmark, Stage } from "@/game/types";

export interface SimulationOptions {
  /** Peak random deviation from target, in watts. */
  noiseWatts: number;
  /** 1 means the rider holds target exactly; below 1 they fall short. */
  compliance: number;
}

export interface SimulatedSample {
  watts: number;
  hr: number;
}

export const DEFAULT_SIMULATION_OPTIONS: SimulationOptions = {
  noiseWatts: 12,
  compliance: 1,
};

/** Which landmark is in progress at a given elapsed second. */
export function landmarkAtElapsed(stage: Stage, elapsedSec: number): Landmark | null {
  let boundary = 0;
  for (const landmark of stage.landmarks) {
    boundary += landmark.durationSec;
    if (elapsedSec < boundary) return landmark;
  }
  return null;
}

/** Pure sample generator: target power plus noise, scaled by compliance. */
export function nextSample(
  stage: Stage,
  elapsedSec: number,
  rng: () => number,
  options: SimulationOptions
): SimulatedSample | null {
  const landmark = landmarkAtElapsed(stage, elapsedSec);
  if (!landmark) return null;

  const target = landmark.targetWatts * options.compliance;
  const noise = (rng() * 2 - 1) * options.noiseWatts;
  const watts = Math.max(0, Math.round(target + noise));

  // Crude but adequate for driving the UI: HR trails power into a plausible band.
  const hr = Math.round(90 + Math.min(90, watts * 0.22));

  return { watts, hr };
}

/**
 * Drive `onTick` at 1 Hz from a simulated rider. Returns a stop function.
 * Real BLE will later implement this same `(onTick) => stop` seam.
 */
export function simulateRide(
  stage: Stage,
  onTick: (action: Extract<RideAction, { type: "tick" }>) => void,
  options: Partial<SimulationOptions> & { seed?: number } = {}
): () => void {
  const resolved: SimulationOptions = { ...DEFAULT_SIMULATION_OPTIONS, ...options };
  const rng = mulberry32(options.seed ?? 1);

  let elapsedSec = 0;
  const timer = setInterval(() => {
    const sample = nextSample(stage, elapsedSec, rng, resolved);
    if (!sample) {
      clearInterval(timer);
      return;
    }
    onTick({ type: "tick", watts: sample.watts, hr: sample.hr, dt: 1 });
    elapsedSec += 1;
  }, 1000);

  return () => clearInterval(timer);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest game/__tests__/simulatedFeed-test.ts`
Expected: PASS — 9 tests.

- [ ] **Step 5: Run the whole suite**

Run: `npx jest`
Expected: PASS — all suites green.

- [ ] **Step 6: Commit**

```bash
git add game/simulatedFeed.ts game/__tests__/simulatedFeed-test.ts
git commit -m "feat: add simulated power feed for driving the ride reducer"
```

---

### Task 14: Optional LLM story embellishment

**Files:**
- Create: `game/storyEmbellish.ts`
- Create: `game/__tests__/storyEmbellish-test.ts`

**Interfaces:**
- Consumes: `Stage` from `@/game/types`.
- Produces: `FlavorProvider`, `EmbellishOptions`, `embellishStage(stage, provider?, options?): Promise<Stage>`.

**Scope note:** this repo has no API-key management and no HTTP client, and inventing either is out of scope for a logic-only build. So this task ships the **seam**, not a live Claude call: `embellishStage` takes an injected `FlavorProvider`, and with no provider it returns the stage unchanged. Wiring a real provider is a later task once key handling exists. The critical property tested here is that nothing this module does can ever break a ride.

- [ ] **Step 1: Write the failing test**

Create `game/__tests__/storyEmbellish-test.ts`:

```ts
import { FTP, interval } from "@/game/testing/helpers";
import { embellishStage } from "@/game/storyEmbellish";
import { generateStage } from "@/game/storyGenerator";

// A deliberately small two-landmark stage, so a provider returns exactly two flavors.
const stage = generateStage([interval(60, 150), interval(60, 350)], FTP);

describe("embellishStage", () => {
  it("returns the stage unchanged with no provider", async () => {
    expect(await embellishStage(stage)).toEqual(stage);
  });

  it("applies flavor text from the provider", async () => {
    const result = await embellishStage(stage, async () => ["a", "b"]);
    expect(result.landmarks.map((l) => l.flavor)).toEqual(["a", "b"]);
  });

  it("never mutates the input stage", async () => {
    await embellishStage(stage, async () => ["a", "b"]);
    expect(stage.landmarks[0].flavor).toBeUndefined();
  });

  it("falls back to the plain stage when the provider throws", async () => {
    const result = await embellishStage(stage, async () => {
      throw new Error("offline");
    });
    expect(result).toEqual(stage);
  });

  it("falls back when the provider returns the wrong number of entries", async () => {
    expect(await embellishStage(stage, async () => ["only one"])).toEqual(stage);
  });

  it("falls back when the provider exceeds the timeout", async () => {
    const slow = () => new Promise<string[]>((resolve) => setTimeout(() => resolve(["a", "b"]), 50));
    expect(await embellishStage(stage, slow, { timeoutMs: 5 })).toEqual(stage);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest game/__tests__/storyEmbellish-test.ts`
Expected: FAIL — `Cannot find module '@/game/storyEmbellish'`.

- [ ] **Step 3: Implement the embellishment boundary**

Create `game/storyEmbellish.ts`:

```ts
import type { Stage } from "@/game/types";

/**
 * Supplies one flavor string per landmark, in order. The only impure seam in
 * `/game` — a real implementation would call an LLM. Deliberately injected so
 * this module stays testable and the app works with no provider at all.
 */
export type FlavorProvider = (stage: Stage) => Promise<string[]>;

export interface EmbellishOptions {
  timeoutMs: number;
}

export const DEFAULT_EMBELLISH_OPTIONS: EmbellishOptions = { timeoutMs: 4000 };

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('embellish timeout')), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

/**
 * Optionally decorate a stage with flavor text. This is never on the critical
 * path: any failure, timeout, or malformed response yields the original stage,
 * so a ride is always playable offline.
 */
export async function embellishStage(
  stage: Stage,
  provider?: FlavorProvider,
  options: EmbellishOptions = DEFAULT_EMBELLISH_OPTIONS
): Promise<Stage> {
  if (!provider) return stage;

  try {
    const flavors = await withTimeout(provider(stage), options.timeoutMs);
    if (!Array.isArray(flavors) || flavors.length !== stage.landmarks.length) {
      return stage;
    }
    return {
      ...stage,
      landmarks: stage.landmarks.map((landmark, index) => ({
        ...landmark,
        flavor: flavors[index],
      })),
    };
  } catch {
    return stage;
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest game/__tests__/storyEmbellish-test.ts`
Expected: PASS — 6 tests.

- [ ] **Step 5: Run the full suite and type-check**

Run: `npx jest`
Expected: PASS — 14 suites, all green.

Run: `npx tsc --noEmit`
Expected: no errors.

- [ ] **Step 6: Commit**

```bash
git add game/storyEmbellish.ts game/__tests__/storyEmbellish-test.ts
git commit -m "feat: add isolated optional story embellishment boundary"
```

---

## Follow-on work (explicitly NOT in this plan)

Recorded so it is not mistaken for an oversight:

1. **In-ride UI, including the spec's "thin dev hook".** `app/ride.tsx` still runs on hardcoded mock values. The spec's build-sequence step 9 paired `simulatedFeed.ts` with "a thin dev hook wiring the reducer to `ride.tsx` to prove the seam"; **that hook is deliberately deferred here.** A `useRideSession` hook is React, so testing it would pull in `@testing-library/react-native` and push past the agreed logic-only boundary. The seam is instead proven by `simulatedFeed`'s own tests plus the end-to-end reducer runs in Tasks 7-8. If you want the integration proven against the real screen before the UI pass, add it as a 15th task — it is a small hook, and the tradeoff is one new devDependency.
2. **Pause control in the UI.** The reducer supports `pause`/`resume`, but `ride.tsx` has no control for it. The eventual ride screen needs one.
3. **Exit-reason and post-ride confirmation UI.** `end` and `reclassify` exist in the reducer; the two-button exit sheet and the "blow up, or a break?" prompt are UI work.
4. **BLE sensors.** Real power/HR replaces `simulatedFeed` at the same seam.
5. **A live `FlavorProvider`.** Requires API-key handling this repo does not yet have.
6. **Free rides.** "Just Ride" gamification was deferred in the spec.

# Workout Builder & Library Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a rider pick a structured workout from a bundled library or build their own, and hand the result to the ride screen as a flat `RideInterval[]` plus an FTP.

**Architecture:** A pure logic core in `/workouts` with no React and no network — the authored workout is the only stored form, the flat interval list is derived from it by `expandWorkout()`, and all filter/sort metadata is derived from that. A thin screen layer (tab, detail, builder) sits on top. The bundled catalog loads through an async, remote-shaped loader.

**Tech Stack:** TypeScript (strict), React Native 0.83.6 / Expo SDK 55, Jest via `jest-expo`, `react-native-svg` for the profile chart, Firestore via `@react-native-firebase`, TanStack Query for screen data.

## Branch

Branch off **`master`**. The ride-gamification work has merged, so master carries the Jest harness, the full `game/` layer, and the `typecheck` script this plan depends on from Task 1 onward.

```bash
git checkout master
git checkout -b feat/workout-library
```

**Line numbers in this plan are indicative, not exact** — the files moved after the plan was written. Locate every edit site by its quoted content, not by line number.

## Global Constraints

- **TypeScript `strict: true`** is already on. All new code must compile clean under it.
- **No new runtime dependencies.** `react-native-svg` (15.15.3) and `@tanstack/react-query` (5.90.19) are already installed.
- **Everything in `/workouts` is pure.** No I/O, no network, no React imports, no `Date.now()`, no `Math.random()`. Ids and timestamps are passed in as parameters so tests stay deterministic. The one exception is `catalog.ts`, which reads bundled JSON.
- **Follow the existing Firestore pattern** from `services/firestore.ts`: `getAuth().currentUser`, throw `new Error('User not authenticated')` when absent, `firestore().collection('users').doc(user.uid)`, write with `{ merge: true }`, timestamps via `firestore.FieldValue.serverTimestamp()`.
- **Existing code style:** 2-space indent, double-quoted strings in `/app`, `/components`, `/game` and `/workouts`; single quotes in `/services`. Match the directory you are editing.
- **Path alias `@/*`** maps to the repo root and must be used for cross-directory imports.
- **Test files live at `<module>/__tests__/<name>-test.ts`.** Shared fixtures live at `<module>/testing/helpers.ts`, deliberately **outside** `__tests__/`, which Jest globs as test suites — a fixture module there fails the run with "Your test suite must contain at least one test."
- **Source of truth:** `docs/superpowers/specs/2026-07-26-ride-builder-library-design.md`.

### Deliberate deviations from the spec (already reviewed)

These are intentional; do not "correct" them back:

1. **`primaryType` uses per-zone minimum durations, not `max(8 min, 10%)`.** The spec's rule structurally under-classifies short high-intensity work: a 30-minute anaerobic session containing 6×30s has only 3 minutes above 120% FTP and would fall through to endurance. Hard efforts are inherently short, so the qualifying bar descends with intensity (`PRIMARY_TYPE_MIN_SEC` in Task 3). This also removes the coupling to total duration entirely.
2. **Catalog JSON uses a compact authoring format, not the `Workout` shape.** Hand-writing `id` fields for every segment and child is error-prone busywork. `catalog.ts` normalizes `{ sec, pct, to?, reps?, children? }` into a full `Workout` with generated ids. It also makes the percent-only rule structural — the authoring format has no `watts` key to misuse.
3. **`duplicateWorkout` takes an injected `newId: () => string`.** `/workouts` is pure, so it cannot call `Math.random()`. Callers pass a generator; tests pass a counter.

---

## File Structure

| File | Responsibility |
|---|---|
| `workouts/types.ts` | Canonical domain types. No logic. |
| `workouts/expand.ts` | Authored form → flat `RideInterval[]`; %FTP → watts resolution. |
| `workouts/zones.ts` | %FTP zone boundaries, classification, per-zone primary-type minimums. |
| `workouts/derive.ts` | 1 Hz target curve, normalized power, IF, TSS, `primaryType`. |
| `workouts/validate.ts` | Structural and bounds validation. |
| `workouts/duplicate.ts` | Pure copy-with-new-ids. |
| `workouts/edit.ts` | Pure editing operations over a `Workout`. |
| `workouts/catalog.ts` | Normalize authoring JSON → `Workout`; `loadCatalog()`. |
| `workouts/catalog/*.json` | The seed workouts. Data, not code. |
| `workouts/catalog/index.ts` | Explicit manifest importing each JSON file. |
| `workouts/resolve.ts` | Route an id to the catalog or to Firestore. The one impure module. |
| `workouts/handoff.ts` | Flat interval list for the ride screen; ramps → mean. |
| `workouts/testing/helpers.ts` | Shared fixtures. Created in Task 2, extended later. |
| `constants/zoneColors.ts` | `Zone` → colour. UI concern, kept out of `/workouts`. |
| `components/WorkoutProfileChart.tsx` | Stepped, zone-coloured SVG block chart. |
| `components/WorkoutCard.tsx` | List row: mini profile + derived stats. |
| `services/workouts.ts` | Firestore CRUD under `users/{uid}/workouts`. |
| `app/(tabs)/workouts.tsx` | Segmented Library / My Workouts. Replaces `build.tsx`. |
| `app/workout/[id].tsx` | Detail screen. |
| `app/workout/edit.tsx` | Builder — create and edit. |

---

## Task 1: Canonical workout types

**Files:**
- Create: `workouts/types.ts`
- Modify: `game/types.ts:9-16` (replace the local `RideInterval` with a re-export)

**Interfaces:**
- Consumes: nothing.
- Produces: `PowerType`, `RideInterval`, `RepeatBlock`, `IntervalSegment`, `WorkoutSegment`, `Workout`. Every later task imports from `@/workouts/types`.

- [ ] **Step 1: Write the failing test**

Create `workouts/__tests__/types-test.ts`:

```ts
import type { RideInterval as GameRideInterval } from "@/game/types";
import type { RideInterval, Workout } from "@/workouts/types";

describe("workout types", () => {
  it("re-exports RideInterval from game/types so gamification imports keep working", () => {
    const interval: RideInterval = {
      id: "a",
      duration: 60,
      powerValue: 100,
      powerType: "percent",
    };
    const asGameType: GameRideInterval = interval;
    expect(asGameType.duration).toBe(60);
  });

  it("allows a ramp via powerEndValue", () => {
    const ramp: RideInterval = {
      id: "b",
      duration: 300,
      powerValue: 45,
      powerEndValue: 75,
      powerType: "percent",
    };
    expect(ramp.powerEndValue).toBe(75);
  });

  it("models a workout as authored segments", () => {
    const workout: Workout = {
      id: "w1",
      name: "Test",
      description: "",
      source: "user",
      segments: [
        { kind: "interval", id: "s0", interval: { id: "i0", duration: 60, powerValue: 50, powerType: "percent" } },
        {
          kind: "repeat",
          id: "s1",
          reps: 2,
          children: [{ id: "c0", duration: 120, powerValue: 100, powerType: "percent" }],
        },
      ],
    };
    expect(workout.segments).toHaveLength(2);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest workouts/__tests__/types-test.ts`
Expected: FAIL — "Cannot find module '@/workouts/types'".

- [ ] **Step 3: Create `workouts/types.ts`**

```ts
export type PowerType = "watts" | "percent";

/**
 * The flat, expanded unit of a workout. Canonical definition — `game/types.ts`
 * re-exports this so the gamification layer and the builder share one type.
 */
export interface RideInterval {
  id: string;
  duration: number; // seconds
  powerValue: number; // start power
  powerEndValue?: number; // present => linear ramp from powerValue to this value
  powerType: PowerType;
  targetRpm?: number;
}

/** A repeated group. Holds intervals only — repeat blocks never nest. */
export interface RepeatBlock {
  kind: "repeat";
  id: string;
  reps: number;
  children: RideInterval[];
}

export interface IntervalSegment {
  kind: "interval";
  id: string;
  interval: RideInterval;
}

export type WorkoutSegment = IntervalSegment | RepeatBlock;

/** The authored form. This is what is stored; the flat list is derived. */
export interface Workout {
  id: string;
  name: string;
  description: string;
  segments: WorkoutSegment[];
  source: "catalog" | "user";
  authorUid?: string;
  createdAt?: unknown; // Firestore timestamp
  updatedAt?: unknown;
}
```

- [ ] **Step 4: Point `game/types.ts` at it**

Replace lines 9–16 of `game/types.ts` (the local `RideInterval` interface and its doc comment) with:

```ts
/**
 * One row of the Build screen. Owned by `workouts/types.ts` — the workout model
 * is the builder's domain and the game layer is its consumer. Re-exported here
 * so existing `@/game/types` imports keep working.
 */
export type { PowerType, RideInterval } from "@/workouts/types";
```

Leave the rest of `game/types.ts` (`LandmarkArchetype`, `Landmark`, `Stage`, `EffortSet`, `WORK_ARCHETYPES`, `isWorkArchetype`) untouched.

- [ ] **Step 5: Run the full suite to verify nothing broke**

Run: `npx jest`
Expected: PASS — the three new tests plus every existing `game/` suite. The gamification suites must still pass, since `RideInterval` gained only an optional field.

- [ ] **Step 6: Commit**

```bash
git add workouts/types.ts workouts/__tests__/types-test.ts game/types.ts
git commit -m "feat: add canonical workout types, re-export RideInterval from game"
```

---

## Task 2: Expansion and watt resolution

**Files:**
- Create: `workouts/expand.ts`, `workouts/testing/helpers.ts`
- Test: `workouts/__tests__/expand-test.ts`

**Interfaces:**
- Consumes: `Workout`, `RideInterval` from `@/workouts/types`.
- Produces:
  - `expandWorkout(workout: Workout): RideInterval[]`
  - `resolveWatts(interval: RideInterval, ftp: number): { startW: number; endW: number }`
  - From `@/workouts/testing/helpers`: `FTP` (250), `ride(sec, pct, to?)`, `seg(id, interval)`, `repeat(id, reps, children)`, `workout(segments, overrides?)`.

- [ ] **Step 1: Write the shared fixtures**

Create `workouts/testing/helpers.ts`:

```ts
import type { RideInterval, Workout, WorkoutSegment } from "@/workouts/types";

/** The FTP every fixture is built against. */
export const FTP = 250;

let counter = 0;

/** A percent-based interval. Pass `to` to make it a ramp. */
export const ride = (sec: number, pct: number, to?: number): RideInterval => ({
  id: `i${counter++}`,
  duration: sec,
  powerValue: pct,
  powerEndValue: to,
  powerType: "percent",
});

export const seg = (id: string, interval: RideInterval): WorkoutSegment => ({
  kind: "interval",
  id,
  interval,
});

export const repeat = (id: string, reps: number, children: RideInterval[]): WorkoutSegment => ({
  kind: "repeat",
  id,
  reps,
  children,
});

export const workout = (
  segments: WorkoutSegment[],
  overrides: Partial<Workout> = {}
): Workout => ({
  id: "w-test",
  name: "Test Workout",
  description: "",
  source: "user",
  segments,
  ...overrides,
});
```

- [ ] **Step 2: Write the failing test**

Create `workouts/__tests__/expand-test.ts`:

```ts
import { expandWorkout, resolveWatts } from "@/workouts/expand";
import { FTP, repeat, ride, seg, workout } from "@/workouts/testing/helpers";

describe("expandWorkout", () => {
  it("passes interval segments through", () => {
    const result = expandWorkout(workout([seg("s0", ride(60, 50))]));
    expect(result).toHaveLength(1);
    expect(result[0].duration).toBe(60);
  });

  it("emits a repeat block's children once per rep, in order", () => {
    const result = expandWorkout(
      workout([repeat("s0", 3, [ride(120, 110), ride(120, 50)])])
    );
    expect(result).toHaveLength(6);
    expect(result.map((i) => i.powerValue)).toEqual([110, 50, 110, 50, 110, 50]);
  });

  it("interleaves interval and repeat segments in authored order", () => {
    const result = expandWorkout(
      workout([
        seg("s0", ride(600, 45)),
        repeat("s1", 2, [ride(120, 110)]),
        seg("s2", ride(300, 50)),
      ])
    );
    expect(result.map((i) => i.duration)).toEqual([600, 120, 120, 300]);
  });

  it("gives every expanded interval a deterministic derived id", () => {
    const child = ride(120, 110);
    const result = expandWorkout(workout([repeat("s0", 2, [child])]));
    expect(result.map((i) => i.id)).toEqual([`s0:0:${child.id}`, `s0:1:${child.id}`]);
  });

  it("produces stable ids across repeated calls on the same workout", () => {
    const w = workout([repeat("s0", 2, [ride(60, 100)])]);
    expect(expandWorkout(w).map((i) => i.id)).toEqual(expandWorkout(w).map((i) => i.id));
  });

  it("preserves a ramp as one interval rather than subdividing it", () => {
    const result = expandWorkout(workout([seg("s0", ride(600, 45, 75))]));
    expect(result).toHaveLength(1);
    expect(result[0].powerEndValue).toBe(75);
  });

  it("emits nothing for a repeat block with no children", () => {
    expect(expandWorkout(workout([repeat("s0", 4, [])]))).toEqual([]);
  });
});

describe("resolveWatts", () => {
  it("resolves a percent target against FTP", () => {
    expect(resolveWatts(ride(60, 80), FTP)).toEqual({ startW: 200, endW: 200 });
  });

  it("passes a watts target through unchanged", () => {
    const watts = { ...ride(60, 0), powerValue: 210, powerType: "watts" as const };
    expect(resolveWatts(watts, FTP)).toEqual({ startW: 210, endW: 210 });
  });

  it("resolves both endpoints of a ramp", () => {
    expect(resolveWatts(ride(600, 40, 80), FTP)).toEqual({ startW: 100, endW: 200 });
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npx jest workouts/__tests__/expand-test.ts`
Expected: FAIL — "Cannot find module '@/workouts/expand'".

- [ ] **Step 4: Write the implementation**

Create `workouts/expand.ts`:

```ts
import type { RideInterval, Workout } from "@/workouts/types";

/**
 * Flatten the authored form into the interval list every consumer reads.
 *
 * Flattens *structure*, not power: a ramp stays one interval carrying both
 * endpoints. Derived ids are `${segmentId}:${rep}:${childId}` so a chart can key
 * stably across edits and an interval can be traced back to its segment.
 */
export function expandWorkout(workout: Workout): RideInterval[] {
  const out: RideInterval[] = [];

  for (const segment of workout.segments) {
    if (segment.kind === "interval") {
      out.push({ ...segment.interval, id: `${segment.id}:0:${segment.interval.id}` });
      continue;
    }

    for (let rep = 0; rep < segment.reps; rep++) {
      for (const child of segment.children) {
        out.push({ ...child, id: `${segment.id}:${rep}:${child.id}` });
      }
    }
  }

  return out;
}

/**
 * Resolve an interval's target to watts. `endW` equals `startW` unless the
 * interval is a ramp.
 */
export function resolveWatts(
  interval: RideInterval,
  ftp: number
): { startW: number; endW: number } {
  const toWatts = (value: number) =>
    interval.powerType === "percent" ? (value / 100) * ftp : value;

  const startW = toWatts(interval.powerValue);
  const endW =
    interval.powerEndValue === undefined ? startW : toWatts(interval.powerEndValue);

  return { startW, endW };
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npx jest workouts/__tests__/expand-test.ts`
Expected: PASS — 10 tests.

- [ ] **Step 6: Commit**

```bash
git add workouts/expand.ts workouts/testing/helpers.ts workouts/__tests__/expand-test.ts
git commit -m "feat: expand authored workouts to a flat interval list"
```

---

## Task 3: Power zones

**Files:**
- Create: `workouts/zones.ts`
- Test: `workouts/__tests__/zones-test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `Zone`, `ZONE_UPPER_PCT`, `FILTERABLE_ZONES`, `PRIMARY_TYPE_MIN_SEC`, `classifyZone(pctFtp): Zone`, `emptyZoneSeconds(): Record<Zone, number>`.

- [ ] **Step 1: Write the failing test**

Create `workouts/__tests__/zones-test.ts`:

```ts
import {
  classifyZone,
  emptyZoneSeconds,
  FILTERABLE_ZONES,
  PRIMARY_TYPE_MIN_SEC,
} from "@/workouts/zones";

describe("classifyZone", () => {
  it.each([
    [0, "recovery"],
    [55, "recovery"],
    [55.5, "endurance"],
    [75, "endurance"],
    [76, "tempo"],
    [87, "tempo"],
    [88, "sweetSpot"],
    [94, "sweetSpot"],
    [95, "threshold"],
    [105, "threshold"],
    [106, "vo2max"],
    [120, "vo2max"],
    [121, "anaerobic"],
    [300, "anaerobic"],
  ])("classifies %i%% FTP as %s", (pct, zone) => {
    expect(classifyZone(pct)).toBe(zone);
  });
});

describe("zone tables", () => {
  it("excludes recovery from the filterable types", () => {
    expect(FILTERABLE_ZONES).toEqual([
      "endurance",
      "tempo",
      "sweetSpot",
      "threshold",
      "vo2max",
      "anaerobic",
    ]);
  });

  it("lowers the primary-type bar as intensity rises", () => {
    const mins = FILTERABLE_ZONES.map((z) => PRIMARY_TYPE_MIN_SEC[z]);
    const descending = [...mins].sort((a, b) => b - a);
    expect(mins).toEqual(descending);
  });

  it("never lets recovery qualify as a primary type", () => {
    expect(PRIMARY_TYPE_MIN_SEC.recovery).toBe(Infinity);
  });

  it("starts every zone accumulator at zero", () => {
    expect(emptyZoneSeconds().threshold).toBe(0);
    expect(Object.keys(emptyZoneSeconds())).toHaveLength(7);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest workouts/__tests__/zones-test.ts`
Expected: FAIL — "Cannot find module '@/workouts/zones'".

- [ ] **Step 3: Write the implementation**

Create `workouts/zones.ts`:

```ts
export type Zone =
  | "recovery"
  | "endurance"
  | "tempo"
  | "sweetSpot"
  | "threshold"
  | "vo2max"
  | "anaerobic";

/** Inclusive upper bound of each zone, in % of FTP. Ordered ascending. */
export const ZONE_UPPER_PCT: readonly { zone: Zone; maxPct: number }[] = [
  { zone: "recovery", maxPct: 55 },
  { zone: "endurance", maxPct: 75 },
  { zone: "tempo", maxPct: 87 },
  { zone: "sweetSpot", maxPct: 94 },
  { zone: "threshold", maxPct: 105 },
  { zone: "vo2max", maxPct: 120 },
  { zone: "anaerobic", maxPct: Infinity },
];

/** The zones a workout can be classified as, and the Library's filter chips. */
export const FILTERABLE_ZONES: readonly Zone[] = [
  "endurance",
  "tempo",
  "sweetSpot",
  "threshold",
  "vo2max",
  "anaerobic",
];

/**
 * Seconds a zone must hold before it can be the workout's primary type.
 *
 * The bar descends as intensity rises, because hard efforts are inherently
 * short: a 30-minute anaerobic session may hold only three minutes above 120%
 * FTP, and a single flat threshold would misclassify it as endurance.
 * Recovery can never be a primary type.
 */
export const PRIMARY_TYPE_MIN_SEC: Record<Zone, number> = {
  recovery: Infinity,
  endurance: 900,
  tempo: 600,
  sweetSpot: 480,
  threshold: 360,
  vo2max: 240,
  anaerobic: 120,
};

export function classifyZone(pctFtp: number): Zone {
  for (const { zone, maxPct } of ZONE_UPPER_PCT) {
    if (pctFtp <= maxPct) return zone;
  }
  return "anaerobic";
}

export function emptyZoneSeconds(): Record<Zone, number> {
  return {
    recovery: 0,
    endurance: 0,
    tempo: 0,
    sweetSpot: 0,
    threshold: 0,
    vo2max: 0,
    anaerobic: 0,
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest workouts/__tests__/zones-test.ts`
Expected: PASS — 18 tests.

- [ ] **Step 5: Commit**

```bash
git add workouts/zones.ts workouts/__tests__/zones-test.ts
git commit -m "feat: add %FTP power zones and primary-type minimums"
```

---

## Task 4: Derived metadata

**Files:**
- Create: `workouts/derive.ts`
- Test: `workouts/__tests__/derive-test.ts`

**Interfaces:**
- Consumes: `expandWorkout`, `resolveWatts` (Task 2); `Zone`, `classifyZone`, `emptyZoneSeconds`, `FILTERABLE_ZONES`, `PRIMARY_TYPE_MIN_SEC` (Task 3).
- Produces:
  - `interface WorkoutMetadata { totalDurationSec, normalizedPowerPct, intensityFactor, tss, primaryType, zoneSeconds }`
  - `targetCurvePct(workout: Workout, ftp: number): number[]`
  - `deriveMetadata(workout: Workout, ftp: number): WorkoutMetadata`
  - `NP_WINDOW_SEC` (30)

- [ ] **Step 1: Write the failing test**

Create `workouts/__tests__/derive-test.ts`:

```ts
import { deriveMetadata, targetCurvePct } from "@/workouts/derive";
import { FTP, repeat, ride, seg, workout } from "@/workouts/testing/helpers";

describe("targetCurvePct", () => {
  it("emits one sample per second", () => {
    expect(targetCurvePct(workout([seg("s0", ride(10, 80))]), FTP)).toHaveLength(10);
  });

  it("holds a constant interval flat", () => {
    expect(targetCurvePct(workout([seg("s0", ride(3, 80))]), FTP)).toEqual([80, 80, 80]);
  });

  it("interpolates a ramp from its start to its end inclusive", () => {
    expect(targetCurvePct(workout([seg("s0", ride(5, 50, 90))]), FTP)).toEqual([
      50, 60, 70, 80, 90,
    ]);
  });

  it("converts a watts target to a percentage of FTP", () => {
    const wattsInterval = { ...ride(2, 0), powerValue: 125, powerType: "watts" as const };
    expect(targetCurvePct(workout([seg("s0", wattsInterval)]), FTP)).toEqual([50, 50]);
  });
});

describe("deriveMetadata", () => {
  it("sums total duration across expanded repeats", () => {
    const meta = deriveMetadata(
      workout([seg("s0", ride(600, 50)), repeat("s1", 3, [ride(120, 100), ride(60, 50)])]),
      FTP
    );
    expect(meta.totalDurationSec).toBe(600 + 3 * 180);
  });

  it("gives a steady workout a normalized power equal to its steady power", () => {
    const meta = deriveMetadata(workout([seg("s0", ride(3600, 85))]), FTP);
    expect(meta.normalizedPowerPct).toBeCloseTo(85, 5);
    expect(meta.intensityFactor).toBeCloseTo(0.85, 5);
  });

  it("computes TSS from duration and intensity factor", () => {
    // One hour at FTP is 100 TSS by definition.
    const meta = deriveMetadata(workout([seg("s0", ride(3600, 100))]), FTP);
    expect(meta.tss).toBeCloseTo(100, 3);
  });

  it("rates a variable workout above its average power", () => {
    const variable = deriveMetadata(
      workout([repeat("s0", 10, [ride(120, 120), ride(120, 40)])]),
      FTP
    );
    expect(variable.normalizedPowerPct).toBeGreaterThan(80);
  });

  it("accumulates seconds per zone", () => {
    const meta = deriveMetadata(
      workout([seg("s0", ride(600, 50)), seg("s1", ride(1200, 100))]),
      FTP
    );
    expect(meta.zoneSeconds.recovery).toBe(600);
    expect(meta.zoneSeconds.threshold).toBe(1200);
  });

  it("picks the highest-intensity zone that clears its own minimum", () => {
    // 20 min sweet spot and 5 min VO2: VO2 needs only 240s, so it wins.
    const meta = deriveMetadata(
      workout([seg("s0", ride(1200, 90)), seg("s1", ride(300, 115))]),
      FTP
    );
    expect(meta.primaryType).toBe("vo2max");
  });

  it("ignores a zone that falls short of its minimum", () => {
    // 60s of VO2 is under the 240s bar; 20 min of sweet spot clears 480s.
    const meta = deriveMetadata(
      workout([seg("s0", ride(1200, 90)), seg("s1", ride(60, 115))]),
      FTP
    );
    expect(meta.primaryType).toBe("sweetSpot");
  });

  it("classifies a short anaerobic session as anaerobic", () => {
    // 6 x 30s at 150% is only 180s, but anaerobic's bar is 120s.
    const meta = deriveMetadata(
      workout([seg("s0", ride(600, 45, 80)), repeat("s1", 6, [ride(30, 150), ride(150, 50)])]),
      FTP
    );
    expect(meta.primaryType).toBe("anaerobic");
  });

  it("never classifies a workout as recovery", () => {
    const meta = deriveMetadata(workout([seg("s0", ride(1800, 45))]), FTP);
    expect(meta.primaryType).not.toBe("recovery");
  });

  it("falls back to the zone holding the most time when none qualifies", () => {
    // 200s tempo, 100s endurance — neither clears its bar, tempo holds more.
    const meta = deriveMetadata(
      workout([seg("s0", ride(200, 80)), seg("s1", ride(100, 65))]),
      FTP
    );
    expect(meta.primaryType).toBe("tempo");
  });

  it("produces identical metadata at any FTP for a percent-only workout", () => {
    const w = workout([seg("s0", ride(600, 60)), repeat("s1", 4, [ride(240, 105)])]);
    expect(deriveMetadata(w, 180)).toEqual(deriveMetadata(w, 320));
  });

  it("returns zeroed metadata for an empty workout", () => {
    const meta = deriveMetadata(workout([]), FTP);
    expect(meta.totalDurationSec).toBe(0);
    expect(meta.tss).toBe(0);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest workouts/__tests__/derive-test.ts`
Expected: FAIL — "Cannot find module '@/workouts/derive'".

- [ ] **Step 3: Write the implementation**

Create `workouts/derive.ts`:

```ts
import { expandWorkout, resolveWatts } from "@/workouts/expand";
import type { Workout } from "@/workouts/types";
import {
  classifyZone,
  emptyZoneSeconds,
  FILTERABLE_ZONES,
  PRIMARY_TYPE_MIN_SEC,
  type Zone,
} from "@/workouts/zones";

/** Rolling window used by the normalized power algorithm, in seconds. */
export const NP_WINDOW_SEC = 30;

export interface WorkoutMetadata {
  totalDurationSec: number;
  normalizedPowerPct: number; // NP expressed as % of FTP
  intensityFactor: number; // NP / FTP
  tss: number;
  primaryType: Zone;
  zoneSeconds: Record<Zone, number>;
}

/**
 * The workout's target as a 1 Hz curve in % of FTP. Ramps interpolate linearly
 * and hit both endpoints exactly.
 */
export function targetCurvePct(workout: Workout, ftp: number): number[] {
  const curve: number[] = [];

  for (const interval of expandWorkout(workout)) {
    const { startW, endW } = resolveWatts(interval, ftp);
    const seconds = Math.round(interval.duration);
    const span = seconds > 1 ? seconds - 1 : 1;

    for (let t = 0; t < seconds; t++) {
      const watts = startW + ((endW - startW) * t) / span;
      curve.push((watts / ftp) * 100);
    }
  }

  return curve;
}

/** Trailing rolling mean. Leading partial windows use the samples available. */
function rollingMean(curve: number[], window: number): number[] {
  const out: number[] = [];
  let sum = 0;

  for (let i = 0; i < curve.length; i++) {
    sum += curve[i];
    if (i >= window) sum -= curve[i - window];
    out.push(sum / Math.min(i + 1, window));
  }

  return out;
}

function normalizedPowerPct(curve: number[]): number {
  if (curve.length === 0) return 0;

  const rolled = rollingMean(curve, NP_WINDOW_SEC);
  const meanFourthPower = rolled.reduce((acc, v) => acc + v ** 4, 0) / rolled.length;

  return meanFourthPower ** 0.25;
}

/**
 * The highest-intensity zone clearing its own minimum, or — when none does —
 * whichever filterable zone holds the most time. Recovery is excluded from
 * both, so `primaryType` is always one of the six Library filter chips.
 */
function pickPrimaryType(zoneSeconds: Record<Zone, number>): Zone {
  for (let i = FILTERABLE_ZONES.length - 1; i >= 0; i--) {
    const zone = FILTERABLE_ZONES[i];
    if (zoneSeconds[zone] >= PRIMARY_TYPE_MIN_SEC[zone]) return zone;
  }

  let best = FILTERABLE_ZONES[0];
  for (const zone of FILTERABLE_ZONES) {
    if (zoneSeconds[zone] > zoneSeconds[best]) best = zone;
  }

  return best;
}

export function deriveMetadata(workout: Workout, ftp: number): WorkoutMetadata {
  const curve = targetCurvePct(workout, ftp);
  const zoneSeconds = emptyZoneSeconds();

  for (const pct of curve) {
    zoneSeconds[classifyZone(pct)] += 1;
  }

  const totalDurationSec = curve.length;
  const npPct = normalizedPowerPct(curve);
  const intensityFactor = npPct / 100;

  return {
    totalDurationSec,
    normalizedPowerPct: npPct,
    intensityFactor,
    tss: (totalDurationSec * intensityFactor ** 2 * 100) / 3600,
    primaryType: pickPrimaryType(zoneSeconds),
    zoneSeconds,
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest workouts/__tests__/derive-test.ts`
Expected: PASS — 17 tests.

- [ ] **Step 5: Commit**

```bash
git add workouts/derive.ts workouts/__tests__/derive-test.ts
git commit -m "feat: derive duration, normalized power, IF, TSS and primary type"
```

---

## Task 5: Validation

**Files:**
- Create: `workouts/validate.ts`
- Test: `workouts/__tests__/validate-test.ts`

**Interfaces:**
- Consumes: `expandWorkout` (Task 2); `Workout` from `@/workouts/types`.
- Produces:
  - `interface ValidationError { path: string; message: string }`
  - `interface ValidationResult { ok: boolean; errors: ValidationError[] }`
  - `validateWorkout(workout: Workout): ValidationResult`
  - Constants `MAX_NAME_LEN` (60), `MIN_INTERVAL_SEC` (5), `MAX_INTERVAL_SEC` (14400), `MAX_WORKOUT_SEC` (21600), `MIN_PERCENT` (1), `MAX_PERCENT` (200), `MIN_WATTS` (1), `MAX_WATTS` (2000), `MIN_REPS` (2), `MAX_REPS` (20)

- [ ] **Step 1: Write the failing test**

Create `workouts/__tests__/validate-test.ts`:

```ts
import { repeat, ride, seg, workout } from "@/workouts/testing/helpers";
import { MAX_NAME_LEN, validateWorkout } from "@/workouts/validate";

const valid = () => workout([seg("s0", ride(600, 60)), repeat("s1", 3, [ride(120, 100)])]);

const codes = (w: Parameters<typeof validateWorkout>[0]) =>
  validateWorkout(w).errors.map((e) => e.message);

describe("validateWorkout", () => {
  it("accepts a well-formed workout", () => {
    expect(validateWorkout(valid())).toEqual({ ok: true, errors: [] });
  });

  it("rejects an empty name", () => {
    expect(codes(workout(valid().segments, { name: "  " }))).toContain("Name is required");
  });

  it("rejects a name over the length limit", () => {
    const long = "x".repeat(MAX_NAME_LEN + 1);
    expect(codes(workout(valid().segments, { name: long }))).toContain(
      `Name must be ${MAX_NAME_LEN} characters or fewer`
    );
  });

  it("rejects a workout with no intervals after expansion", () => {
    expect(codes(workout([repeat("s0", 4, [])]))).toContain("Workout needs at least one interval");
  });

  it("rejects an interval shorter than the minimum", () => {
    expect(codes(workout([seg("s0", ride(4, 60))]))).toContain(
      "Interval must be between 5s and 4h"
    );
  });

  it("rejects an interval longer than the maximum", () => {
    expect(codes(workout([seg("s0", ride(14401, 60))]))).toContain(
      "Interval must be between 5s and 4h"
    );
  });

  it("rejects a percent target outside 1-200", () => {
    expect(codes(workout([seg("s0", ride(600, 201))]))).toContain(
      "Power must be between 1% and 200% FTP"
    );
  });

  it("rejects a watts target outside 1-2000", () => {
    const tooBig = { ...ride(600, 0), powerValue: 2001, powerType: "watts" as const };
    expect(codes(workout([seg("s0", tooBig)]))).toContain("Power must be between 1W and 2000W");
  });

  it("applies the same bounds to a ramp's end value", () => {
    expect(codes(workout([seg("s0", ride(600, 50, 250))]))).toContain(
      "Power must be between 1% and 200% FTP"
    );
  });

  it("rejects reps outside 2-20", () => {
    expect(codes(workout([repeat("s0", 1, [ride(120, 100)])]))).toContain(
      "Repeat must be between 2 and 20 reps"
    );
    expect(codes(workout([repeat("s0", 21, [ride(120, 100)])]))).toContain(
      "Repeat must be between 2 and 20 reps"
    );
  });

  it("rejects a repeat block with no children", () => {
    expect(codes(workout([seg("s0", ride(600, 60)), repeat("s1", 3, [])]))).toContain(
      "Repeat needs at least one interval"
    );
  });

  it("rejects a workout longer than six hours", () => {
    expect(codes(workout([repeat("s0", 6, [ride(3700, 60)])]))).toContain(
      "Workout must be 6h or shorter"
    );
  });

  it("requires percent power on catalog workouts", () => {
    const wattsInterval = { ...ride(600, 0), powerValue: 200, powerType: "watts" as const };
    const catalog = workout([seg("s0", wattsInterval)], { source: "catalog" });
    expect(codes(catalog)).toContain("Catalog workouts must use %FTP, not watts");
  });

  it("allows watts power on rider-authored workouts", () => {
    const wattsInterval = { ...ride(600, 0), powerValue: 200, powerType: "watts" as const };
    expect(validateWorkout(workout([seg("s0", wattsInterval)])).ok).toBe(true);
  });

  it("reports the path of the offending interval", () => {
    const result = validateWorkout(workout([seg("s0", ride(600, 60)), seg("s1", ride(2, 60))]));
    expect(result.errors[0].path).toBe("s1");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest workouts/__tests__/validate-test.ts`
Expected: FAIL — "Cannot find module '@/workouts/validate'".

- [ ] **Step 3: Write the implementation**

Create `workouts/validate.ts`:

```ts
import { expandWorkout } from "@/workouts/expand";
import type { RideInterval, Workout } from "@/workouts/types";

export const MAX_NAME_LEN = 60;
export const MIN_INTERVAL_SEC = 5;
export const MAX_INTERVAL_SEC = 4 * 3600;
export const MAX_WORKOUT_SEC = 6 * 3600;
export const MIN_PERCENT = 1;
export const MAX_PERCENT = 200;
export const MIN_WATTS = 1;
export const MAX_WATTS = 2000;
export const MIN_REPS = 2;
export const MAX_REPS = 20;

export interface ValidationError {
  /** Id of the offending segment, or "name" / "workout" for whole-workout rules. */
  path: string;
  message: string;
}

export interface ValidationResult {
  ok: boolean;
  errors: ValidationError[];
}

const DURATION_MESSAGE = "Interval must be between 5s and 4h";
const PERCENT_MESSAGE = "Power must be between 1% and 200% FTP";
const WATTS_MESSAGE = "Power must be between 1W and 2000W";

function checkInterval(
  interval: RideInterval,
  path: string,
  source: Workout["source"],
  errors: ValidationError[]
): void {
  if (interval.duration < MIN_INTERVAL_SEC || interval.duration > MAX_INTERVAL_SEC) {
    errors.push({ path, message: DURATION_MESSAGE });
  }

  if (source === "catalog" && interval.powerType !== "percent") {
    errors.push({ path, message: "Catalog workouts must use %FTP, not watts" });
  }

  const [min, max, message] =
    interval.powerType === "percent"
      ? ([MIN_PERCENT, MAX_PERCENT, PERCENT_MESSAGE] as const)
      : ([MIN_WATTS, MAX_WATTS, WATTS_MESSAGE] as const);

  const targets = [interval.powerValue];
  if (interval.powerEndValue !== undefined) targets.push(interval.powerEndValue);

  for (const target of targets) {
    if (target < min || target > max) {
      errors.push({ path, message });
      break;
    }
  }
}

export function validateWorkout(workout: Workout): ValidationResult {
  const errors: ValidationError[] = [];

  if (workout.name.trim().length === 0) {
    errors.push({ path: "name", message: "Name is required" });
  } else if (workout.name.length > MAX_NAME_LEN) {
    errors.push({
      path: "name",
      message: `Name must be ${MAX_NAME_LEN} characters or fewer`,
    });
  }

  for (const segment of workout.segments) {
    if (segment.kind === "interval") {
      checkInterval(segment.interval, segment.id, workout.source, errors);
      continue;
    }

    if (segment.reps < MIN_REPS || segment.reps > MAX_REPS) {
      errors.push({
        path: segment.id,
        message: `Repeat must be between ${MIN_REPS} and ${MAX_REPS} reps`,
      });
    }

    if (segment.children.length === 0) {
      errors.push({ path: segment.id, message: "Repeat needs at least one interval" });
      continue;
    }

    for (const child of segment.children) {
      checkInterval(child, segment.id, workout.source, errors);
    }
  }

  const expanded = expandWorkout(workout);

  if (expanded.length === 0) {
    errors.push({ path: "workout", message: "Workout needs at least one interval" });
  }

  const totalSec = expanded.reduce((acc, i) => acc + i.duration, 0);
  if (totalSec > MAX_WORKOUT_SEC) {
    errors.push({ path: "workout", message: "Workout must be 6h or shorter" });
  }

  return { ok: errors.length === 0, errors };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest workouts/__tests__/validate-test.ts`
Expected: PASS — 15 tests.

- [ ] **Step 5: Commit**

```bash
git add workouts/validate.ts workouts/__tests__/validate-test.ts
git commit -m "feat: validate workout structure, bounds and catalog percent-only rule"
```

---

## Task 6: Duplication

**Files:**
- Create: `workouts/duplicate.ts`
- Test: `workouts/__tests__/duplicate-test.ts`

**Interfaces:**
- Consumes: `Workout` from `@/workouts/types`; `MAX_NAME_LEN` (Task 5).
- Produces: `duplicateWorkout(source: Workout, authorUid: string, newId: () => string): Workout`

- [ ] **Step 1: Write the failing test**

Create `workouts/__tests__/duplicate-test.ts`:

```ts
import { duplicateWorkout } from "@/workouts/duplicate";
import { repeat, ride, seg, workout } from "@/workouts/testing/helpers";
import { MAX_NAME_LEN } from "@/workouts/validate";

const counter = () => {
  let n = 0;
  return () => `new${n++}`;
};

const source = () =>
  workout([seg("s0", ride(600, 60)), repeat("s1", 3, [ride(120, 100), ride(60, 50)])], {
    id: "catalog:antelope",
    name: "Antelope",
    source: "catalog",
  });

describe("duplicateWorkout", () => {
  it("marks the copy as the rider's own", () => {
    const copy = duplicateWorkout(source(), "uid-1", counter());
    expect(copy.source).toBe("user");
    expect(copy.authorUid).toBe("uid-1");
  });

  it("gives the copy a fresh id", () => {
    const copy = duplicateWorkout(source(), "uid-1", counter());
    expect(copy.id).toBe("new0");
  });

  it("suffixes the name", () => {
    expect(duplicateWorkout(source(), "uid-1", counter()).name).toBe("Antelope (copy)");
  });

  it("keeps the suffixed name within the validation limit", () => {
    const longName = workout(source().segments, { name: "y".repeat(MAX_NAME_LEN) });
    expect(duplicateWorkout(longName, "uid-1", counter()).name.length).toBeLessThanOrEqual(
      MAX_NAME_LEN
    );
  });

  it("regenerates every segment and child id", () => {
    const copy = duplicateWorkout(source(), "uid-1", counter());
    const ids = copy.segments.flatMap((s) =>
      s.kind === "interval" ? [s.id, s.interval.id] : [s.id, ...s.children.map((c) => c.id)]
    );
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => id.startsWith("new"))).toBe(true);
  });

  it("preserves durations, targets and reps", () => {
    const copy = duplicateWorkout(source(), "uid-1", counter());
    const block = copy.segments[1];
    expect(block.kind).toBe("repeat");
    if (block.kind !== "repeat") throw new Error("expected a repeat block");
    expect(block.reps).toBe(3);
    expect(block.children.map((c) => c.powerValue)).toEqual([100, 50]);
  });

  it("leaves the source untouched", () => {
    const original = source();
    duplicateWorkout(original, "uid-1", counter());
    expect(original.id).toBe("catalog:antelope");
    expect(original.source).toBe("catalog");
  });

  it("drops the source timestamps", () => {
    const stamped = workout(source().segments, { createdAt: "then", updatedAt: "then" });
    const copy = duplicateWorkout(stamped, "uid-1", counter());
    expect(copy.createdAt).toBeUndefined();
    expect(copy.updatedAt).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest workouts/__tests__/duplicate-test.ts`
Expected: FAIL — "Cannot find module '@/workouts/duplicate'".

- [ ] **Step 3: Write the implementation**

Create `workouts/duplicate.ts`:

```ts
import type { RideInterval, Workout, WorkoutSegment } from "@/workouts/types";
import { MAX_NAME_LEN } from "@/workouts/validate";

const COPY_SUFFIX = " (copy)";

/**
 * Copy a workout into the rider's own library. Pure: `newId` is injected so
 * `/workouts` stays free of `Math.random()` and tests stay deterministic.
 *
 * This is the only way a catalog workout becomes editable. The builder holds
 * the result as unsaved state and writes it through the ordinary save path, so
 * an abandoned duplicate leaves nothing behind.
 */
export function duplicateWorkout(
  source: Workout,
  authorUid: string,
  newId: () => string
): Workout {
  const copyInterval = (interval: RideInterval): RideInterval => ({
    ...interval,
    id: newId(),
  });

  const copySegment = (segment: WorkoutSegment): WorkoutSegment =>
    segment.kind === "interval"
      ? { kind: "interval", id: newId(), interval: copyInterval(segment.interval) }
      : {
          kind: "repeat",
          id: newId(),
          reps: segment.reps,
          children: segment.children.map(copyInterval),
        };

  // Take the workout id first so it is deterministic; mapping segments consumes
  // the rest of the sequence. The test asserts `copy.id === "new0"`.
  const id = newId();
  const segments = source.segments.map(copySegment);
  const name = `${source.name}${COPY_SUFFIX}`;

  return {
    id,
    name:
      name.length > MAX_NAME_LEN
        ? `${source.name.slice(0, MAX_NAME_LEN - COPY_SUFFIX.length)}${COPY_SUFFIX}`
        : name,
    description: source.description,
    segments,
    source: "user",
    authorUid,
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest workouts/__tests__/duplicate-test.ts`
Expected: PASS — 8 tests.

- [ ] **Step 5: Commit**

```bash
git add workouts/duplicate.ts workouts/__tests__/duplicate-test.ts
git commit -m "feat: add pure workout duplication with regenerated ids"
```

---

## Task 7: Workout profile chart

**Files:**
- Create: `constants/zoneColors.ts`, `components/WorkoutProfileChart.tsx`
- Test: `components/__tests__/WorkoutProfileChart-test.tsx`

**Interfaces:**
- Consumes: `RideInterval` from `@/workouts/types`; `resolveWatts` (Task 2); `classifyZone`, `Zone` (Task 3).
- Produces:
  - `ZONE_COLORS: Record<Zone, string>` from `@/constants/zoneColors`
  - `interface ProfileBlock { id: string; x: number; width: number; yStart: number; yEnd: number; zone: Zone }`
  - `profileBlocks(intervals: RideInterval[], ftp: number, width: number, height: number): ProfileBlock[]`
  - `WorkoutProfileChart` (default export is named): `({ intervals, ftp, width?, height? })`

The geometry is a pure exported function so it can be asserted exactly; the component is covered by a render smoke test.

- [ ] **Step 1: Write the failing test**

Create `components/__tests__/WorkoutProfileChart-test.tsx`:

```tsx
import { render } from "@testing-library/react-native";
import React from "react";

import { profileBlocks, WorkoutProfileChart } from "@/components/WorkoutProfileChart";
import type { RideInterval } from "@/workouts/types";

const pct = (id: string, duration: number, powerValue: number, powerEndValue?: number): RideInterval => ({
  id,
  duration,
  powerValue,
  powerEndValue,
  powerType: "percent",
});

describe("profileBlocks", () => {
  it("emits one block per interval", () => {
    const blocks = profileBlocks([pct("a", 60, 50), pct("b", 60, 100)], 250, 200, 100);
    expect(blocks.map((b) => b.id)).toEqual(["a", "b"]);
  });

  it("sizes block widths in proportion to duration", () => {
    const blocks = profileBlocks([pct("a", 300, 50), pct("b", 100, 50)], 250, 400, 100);
    expect(blocks[0].width).toBeCloseTo(300, 5);
    expect(blocks[1].width).toBeCloseTo(100, 5);
  });

  it("lays blocks end to end from zero", () => {
    const blocks = profileBlocks([pct("a", 300, 50), pct("b", 100, 50)], 250, 400, 100);
    expect(blocks[0].x).toBe(0);
    expect(blocks[1].x).toBeCloseTo(300, 5);
  });

  it("draws a taller block for a higher target", () => {
    const blocks = profileBlocks([pct("a", 60, 50), pct("b", 60, 100)], 250, 200, 100);
    // y is measured from the top, so a taller bar has a smaller y.
    expect(blocks[1].yStart).toBeLessThan(blocks[0].yStart);
  });

  it("slopes a ramp between its two endpoints", () => {
    const [ramp] = profileBlocks([pct("a", 600, 40, 80)], 250, 200, 100);
    expect(ramp.yStart).toBeGreaterThan(ramp.yEnd);
  });

  it("keeps a constant interval flat", () => {
    const [flat] = profileBlocks([pct("a", 600, 70)], 250, 200, 100);
    expect(flat.yStart).toBe(flat.yEnd);
  });

  it("colours each block by its mean zone", () => {
    const blocks = profileBlocks([pct("a", 60, 50), pct("b", 60, 100)], 250, 200, 100);
    expect(blocks.map((b) => b.zone)).toEqual(["recovery", "threshold"]);
  });

  it("returns nothing for an empty interval list", () => {
    expect(profileBlocks([], 250, 200, 100)).toEqual([]);
  });

  it("returns nothing when every interval has zero duration", () => {
    expect(profileBlocks([pct("a", 0, 50)], 250, 200, 100)).toEqual([]);
  });
});

describe("WorkoutProfileChart", () => {
  it("renders one shape per interval", () => {
    const { getAllByTestId } = render(
      <WorkoutProfileChart intervals={[pct("a", 60, 50), pct("b", 60, 100)]} ftp={250} />
    );
    expect(getAllByTestId(/^profile-block-/)).toHaveLength(2);
  });

  it("renders nothing for an empty workout", () => {
    const { queryByTestId } = render(<WorkoutProfileChart intervals={[]} ftp={250} />);
    expect(queryByTestId("workout-profile-chart")).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest components/__tests__/WorkoutProfileChart-test.tsx`
Expected: FAIL — "Cannot find module '@/components/WorkoutProfileChart'".

- [ ] **Step 3: Write the zone colours**

Create `constants/zoneColors.ts`:

```ts
import type { Zone } from "@/workouts/zones";

/**
 * Zone fill colours for the profile chart, cool to hot as intensity rises.
 * UI concern, kept out of `/workouts` so that module stays free of presentation.
 */
export const ZONE_COLORS: Record<Zone, string> = {
  recovery: "#3A3F4B",
  endurance: "#2E7DD1",
  tempo: "#28A67A",
  sweetSpot: "#B7C43A",
  threshold: "#E8A33D",
  vo2max: "#E2683C",
  anaerobic: "#D63B4A",
};
```

- [ ] **Step 4: Write the chart**

Create `components/WorkoutProfileChart.tsx`:

```tsx
import React, { useMemo } from "react";
import Svg, { Polygon } from "react-native-svg";

import { ZONE_COLORS } from "@/constants/zoneColors";
import { resolveWatts } from "@/workouts/expand";
import type { RideInterval } from "@/workouts/types";
import { classifyZone, type Zone } from "@/workouts/zones";

/** Headroom above the workout's peak target so the tallest bar is not flush. */
const PEAK_HEADROOM = 1.05;

export interface ProfileBlock {
  id: string;
  x: number;
  width: number;
  yStart: number;
  yEnd: number;
  zone: Zone;
}

/**
 * Geometry for the stepped profile, in SVG coordinates (y measured from the
 * top). A ramp slopes between `yStart` and `yEnd`; a constant interval has them
 * equal. Pure, so the layout can be asserted exactly in tests.
 */
export function profileBlocks(
  intervals: RideInterval[],
  ftp: number,
  width: number,
  height: number
): ProfileBlock[] {
  const totalSec = intervals.reduce((acc, i) => acc + i.duration, 0);
  if (totalSec <= 0) return [];

  const peakW = intervals.reduce((peak, interval) => {
    const { startW, endW } = resolveWatts(interval, ftp);
    return Math.max(peak, startW, endW);
  }, 1);

  const yFor = (watts: number) => height - (watts / (peakW * PEAK_HEADROOM)) * height;

  const blocks: ProfileBlock[] = [];
  let x = 0;

  for (const interval of intervals) {
    const { startW, endW } = resolveWatts(interval, ftp);
    const blockWidth = (interval.duration / totalSec) * width;

    blocks.push({
      id: interval.id,
      x,
      width: blockWidth,
      yStart: yFor(startW),
      yEnd: yFor(endW),
      zone: classifyZone((((startW + endW) / 2) / ftp) * 100),
    });

    x += blockWidth;
  }

  return blocks;
}

interface Props {
  intervals: RideInterval[];
  ftp: number;
  width?: number;
  height?: number;
}

export function WorkoutProfileChart({ intervals, ftp, width = 320, height = 120 }: Props) {
  const blocks = useMemo(
    () => profileBlocks(intervals, ftp, width, height),
    [intervals, ftp, width, height]
  );

  if (blocks.length === 0) return null;

  return (
    <Svg width={width} height={height} testID="workout-profile-chart">
      {blocks.map((block) => (
        <Polygon
          key={block.id}
          testID={`profile-block-${block.id}`}
          points={[
            `${block.x},${height}`,
            `${block.x},${block.yStart}`,
            `${block.x + block.width},${block.yEnd}`,
            `${block.x + block.width},${height}`,
          ].join(" ")}
          fill={ZONE_COLORS[block.zone]}
        />
      ))}
    </Svg>
  );
}

export default WorkoutProfileChart;
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npx jest components/__tests__/WorkoutProfileChart-test.tsx`
Expected: PASS — 11 tests.

- [ ] **Step 6: Commit**

```bash
git add constants/zoneColors.ts components/WorkoutProfileChart.tsx components/__tests__/WorkoutProfileChart-test.tsx
git commit -m "feat: add stepped zone-coloured workout profile chart"
```

---

## Task 8: Catalog loader and authoring format

**Files:**
- Create: `workouts/catalog.ts`, `workouts/catalog/index.ts`, and six JSON files under `workouts/catalog/`
- Test: `workouts/__tests__/catalog-test.ts`

**Interfaces:**
- Consumes: `Workout` (Task 1); `validateWorkout` (Task 5); `deriveMetadata` (Task 4).
- Produces:
  - `interface AuthoredInterval { sec: number; pct: number; to?: number; rpm?: number }`
  - `interface AuthoredRepeat { reps: number; children: AuthoredInterval[] }`
  - `type AuthoredSegment = AuthoredInterval | AuthoredRepeat`
  - `interface AuthoredWorkout { slug: string; name: string; description: string; segments: AuthoredSegment[] }`
  - `normalizeAuthored(authored: AuthoredWorkout): Workout`
  - `loadAuthored(authored: AuthoredWorkout[]): Workout[]` — normalizes, validates, skips-and-warns
  - `loadCatalog(): Promise<Workout[]>`
  - `CATALOG_ID_PREFIX` (`"catalog:"`)

**Why an authoring format:** hand-writing an `id` for every segment and child is error-prone busywork, and a raw `Workout` shape would let a `"powerType": "watts"` slip into the catalog. The authored format has no `watts` key at all, so the percent-only rule is structural rather than merely validated.

- [ ] **Step 1: Write the failing test**

Create `workouts/__tests__/catalog-test.ts`:

```ts
import {
  CATALOG_ID_PREFIX,
  loadAuthored,
  loadCatalog,
  normalizeAuthored,
} from "@/workouts/catalog";
import { validateWorkout } from "@/workouts/validate";

describe("normalizeAuthored", () => {
  const authored = {
    slug: "test-ride",
    name: "Test Ride",
    description: "A test.",
    segments: [
      { sec: 600, pct: 45, to: 65 },
      { reps: 2, children: [{ sec: 1200, pct: 90 }, { sec: 240, pct: 55 }] },
    ],
  };

  it("prefixes the workout id with the catalog namespace", () => {
    expect(normalizeAuthored(authored).id).toBe(`${CATALOG_ID_PREFIX}test-ride`);
  });

  it("marks the workout as catalog-sourced", () => {
    expect(normalizeAuthored(authored).source).toBe("catalog");
  });

  it("turns every target into a percent target", () => {
    const [first] = normalizeAuthored(authored).segments;
    if (first.kind !== "interval") throw new Error("expected an interval segment");
    expect(first.interval.powerType).toBe("percent");
    expect(first.interval.powerValue).toBe(45);
  });

  it("maps `to` onto powerEndValue", () => {
    const [first] = normalizeAuthored(authored).segments;
    if (first.kind !== "interval") throw new Error("expected an interval segment");
    expect(first.interval.powerEndValue).toBe(65);
  });

  it("leaves powerEndValue undefined for a constant interval", () => {
    const flat = normalizeAuthored({ ...authored, segments: [{ sec: 600, pct: 60 }] });
    const [only] = flat.segments;
    if (only.kind !== "interval") throw new Error("expected an interval segment");
    expect(only.interval.powerEndValue).toBeUndefined();
  });

  it("builds a repeat block from reps and children", () => {
    const block = normalizeAuthored(authored).segments[1];
    if (block.kind !== "repeat") throw new Error("expected a repeat block");
    expect(block.reps).toBe(2);
    expect(block.children).toHaveLength(2);
  });

  it("generates unique deterministic ids derived from the slug", () => {
    const first = normalizeAuthored(authored);
    const second = normalizeAuthored(authored);
    const ids = first.segments.flatMap((s) =>
      s.kind === "interval" ? [s.id, s.interval.id] : [s.id, ...s.children.map((c) => c.id)]
    );
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => id.startsWith("test-ride"))).toBe(true);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });
});

describe("loadCatalog", () => {
  it("returns every bundled workout", async () => {
    expect((await loadCatalog()).length).toBeGreaterThan(0);
  });

  it("passes validation for every workout", async () => {
    for (const workout of await loadCatalog()) {
      expect({ slug: workout.id, ...validateWorkout(workout) }).toEqual({
        slug: workout.id,
        ok: true,
        errors: [],
      });
    }
  });

  it("uses percent power everywhere", async () => {
    for (const workout of await loadCatalog()) {
      for (const segment of workout.segments) {
        const intervals =
          segment.kind === "interval" ? [segment.interval] : segment.children;
        for (const interval of intervals) {
          expect(interval.powerType).toBe("percent");
        }
      }
    }
  });

  it("gives every workout a unique id", async () => {
    const ids = (await loadCatalog()).map((w) => w.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("gives every workout a name and a description", async () => {
    for (const workout of await loadCatalog()) {
      expect(workout.name.length).toBeGreaterThan(0);
      expect(workout.description.length).toBeGreaterThan(0);
    }
  });
});

describe("loadCatalog resilience", () => {
  const broken = {
    slug: "broken",
    name: "",
    description: "Invalid: no name, no segments.",
    segments: [],
  };

  it("skips an invalid workout instead of blanking the library", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    const good = { ...broken, slug: "good", name: "Good", segments: [{ sec: 600, pct: 60 }] };

    const result = loadAuthored([broken, good]);

    expect(result.map((w) => w.name)).toEqual(["Good"]);
    warn.mockRestore();
  });

  it("warns naming the workout it dropped", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});

    loadAuthored([broken]);

    expect(warn).toHaveBeenCalledWith(expect.stringContaining("broken"));
    warn.mockRestore();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest workouts/__tests__/catalog-test.ts`
Expected: FAIL — "Cannot find module '@/workouts/catalog'".

- [ ] **Step 3: Write the six seed workouts, one per type**

Create `workouts/catalog/long-meadow.json`:

```json
{
  "slug": "long-meadow",
  "name": "Long Meadow",
  "description": "An hour of unbroken aerobic riding. Settle in, hold the number, let the time pass.",
  "segments": [
    { "sec": 600, "pct": 45, "to": 65 },
    { "sec": 2700, "pct": 68 },
    { "sec": 300, "pct": 50 }
  ]
}
```

Create `workouts/catalog/rolling-country.json`:

```json
{
  "slug": "rolling-country",
  "name": "Rolling Country",
  "description": "Three twelve-minute tempo blocks with short rests. Firm, but never desperate.",
  "segments": [
    { "sec": 600, "pct": 45, "to": 70 },
    { "reps": 3, "children": [{ "sec": 720, "pct": 80 }, { "sec": 240, "pct": 55 }] },
    { "sec": 120, "pct": 50 }
  ]
}
```

Create `workouts/catalog/antelope.json`:

```json
{
  "slug": "antelope",
  "name": "Antelope",
  "description": "Two twenty-minute sweet spot blocks. The best return on an hour you will find.",
  "segments": [
    { "sec": 600, "pct": 45, "to": 75 },
    { "reps": 2, "children": [{ "sec": 1200, "pct": 90 }, { "sec": 240, "pct": 55 }] },
    { "sec": 120, "pct": 50 }
  ]
}
```

Create `workouts/catalog/iron-gate.json`:

```json
{
  "slug": "iron-gate",
  "name": "Iron Gate",
  "description": "Two fifteen-minute efforts right at threshold, with a long rest between them.",
  "segments": [
    { "sec": 720, "pct": 45, "to": 75 },
    { "reps": 2, "children": [{ "sec": 900, "pct": 100 }, { "sec": 480, "pct": 55 }] },
    { "sec": 120, "pct": 50 }
  ]
}
```

Create `workouts/catalog/sky-ladder.json`:

```json
{
  "slug": "sky-ladder",
  "name": "Sky Ladder",
  "description": "Five four-minute climbs at VO2 max with equal rest. Breathing is the point.",
  "segments": [
    { "sec": 900, "pct": 45, "to": 80 },
    { "reps": 5, "children": [{ "sec": 240, "pct": 115 }, { "sec": 240, "pct": 50 }] },
    { "sec": 300, "pct": 50 }
  ]
}
```

Create `workouts/catalog/match-book.json`:

```json
{
  "slug": "match-book",
  "name": "Match Book",
  "description": "Six thirty-second burns with long recoveries. Short, sharp, and over quickly.",
  "segments": [
    { "sec": 600, "pct": 45, "to": 80 },
    { "reps": 6, "children": [{ "sec": 30, "pct": 150 }, { "sec": 150, "pct": 50 }] },
    { "sec": 120, "pct": 50 }
  ]
}
```

- [ ] **Step 4: Write the manifest**

Create `workouts/catalog/index.ts`. React Native has no dynamic directory require, so each file is imported explicitly — adding a workout is one import plus one array entry.

```ts
import antelope from "./antelope.json";
import ironGate from "./iron-gate.json";
import longMeadow from "./long-meadow.json";
import matchBook from "./match-book.json";
import rollingCountry from "./rolling-country.json";
import skyLadder from "./sky-ladder.json";

import type { AuthoredWorkout } from "@/workouts/catalog";

export const AUTHORED_WORKOUTS: AuthoredWorkout[] = [
  longMeadow,
  rollingCountry,
  antelope,
  ironGate,
  skyLadder,
  matchBook,
] as AuthoredWorkout[];
```

- [ ] **Step 5: Write the loader**

Create `workouts/catalog.ts`:

```ts
import { AUTHORED_WORKOUTS } from "@/workouts/catalog/index";
import type { RideInterval, Workout, WorkoutSegment } from "@/workouts/types";

export const CATALOG_ID_PREFIX = "catalog:";

/**
 * The compact form catalog JSON is authored in. Durations are seconds and
 * targets are % of FTP — there is deliberately no watts key, so a catalog
 * workout cannot be authored against absolute power.
 */
export interface AuthoredInterval {
  sec: number;
  pct: number;
  to?: number; // ramp end, % of FTP
  rpm?: number;
}

export interface AuthoredRepeat {
  reps: number;
  children: AuthoredInterval[];
}

export type AuthoredSegment = AuthoredInterval | AuthoredRepeat;

export interface AuthoredWorkout {
  slug: string;
  name: string;
  description: string;
  segments: AuthoredSegment[];
}

const isRepeat = (segment: AuthoredSegment): segment is AuthoredRepeat =>
  (segment as AuthoredRepeat).children !== undefined;

const toInterval = (authored: AuthoredInterval, id: string): RideInterval => ({
  id,
  duration: authored.sec,
  powerValue: authored.pct,
  powerEndValue: authored.to,
  powerType: "percent",
  targetRpm: authored.rpm,
});

/** Expand the authoring format into a full `Workout` with generated ids. */
export function normalizeAuthored(authored: AuthoredWorkout): Workout {
  const segments: WorkoutSegment[] = authored.segments.map((segment, index) => {
    const segmentId = `${authored.slug}-s${index}`;

    if (isRepeat(segment)) {
      return {
        kind: "repeat",
        id: segmentId,
        reps: segment.reps,
        children: segment.children.map((child, childIndex) =>
          toInterval(child, `${segmentId}-c${childIndex}`)
        ),
      };
    }

    return {
      kind: "interval",
      id: segmentId,
      interval: toInterval(segment, `${segmentId}-i`),
    };
  });

  return {
    id: `${CATALOG_ID_PREFIX}${authored.slug}`,
    name: authored.name,
    description: authored.description,
    segments,
    source: "catalog",
  };
}

/**
 * Normalize and validate a list of authored workouts, dropping any that fail.
 *
 * A malformed workout must not blank the Library — the test suite is what
 * catches a bad seed workout before it ships, and this is the runtime net
 * behind it. Exported so the skip path is testable without a bad JSON fixture
 * in the shipped catalog.
 */
export function loadAuthored(authored: AuthoredWorkout[]): Workout[] {
  const loaded: Workout[] = [];

  for (const entry of authored) {
    const workout = normalizeAuthored(entry);
    const { ok, errors } = validateWorkout(workout);

    if (!ok) {
      console.warn(
        `Skipping invalid catalog workout "${entry.slug}": ${errors
          .map((e) => e.message)
          .join(", ")}`
      );
      continue;
    }

    loaded.push(workout);
  }

  return loaded;
}

/**
 * The bundled library. Async and Promise-returning despite being synchronous
 * today — this is the seam a remote catalog would replace, and swapping it
 * changes only this file.
 */
export async function loadCatalog(): Promise<Workout[]> {
  return loadAuthored(AUTHORED_WORKOUTS);
}
```

Add the validation import at the top of `workouts/catalog.ts`:

```ts
import { validateWorkout } from "@/workouts/validate";
```

- [ ] **Step 6: Allow JSON imports under TypeScript**

`expo/tsconfig.base` sets `resolveJsonModule: true`, so no change is needed. Confirm by running:

Run: `npx tsc --noEmit`
Expected: no errors. If `resolveJsonModule` is reported as off, add `"resolveJsonModule": true` to `compilerOptions` in `tsconfig.json` and re-run.

- [ ] **Step 7: Run test to verify it passes**

Run: `npx jest workouts/__tests__/catalog-test.ts`
Expected: PASS — 14 tests.

- [ ] **Step 8: Commit**

```bash
git add workouts/catalog.ts workouts/catalog/ workouts/__tests__/catalog-test.ts
git commit -m "feat: add catalog authoring format, loader and six seed workouts"
```

---

## Task 9: Complete the seed catalog

**Files:**
- Create: six more JSON files under `workouts/catalog/`
- Modify: `workouts/catalog/index.ts`
- Modify: `workouts/__tests__/catalog-test.ts` (add the coverage test)

**Interfaces:**
- Consumes: `loadCatalog` (Task 8), `deriveMetadata` (Task 4), `FILTERABLE_ZONES` (Task 3).
- Produces: no new exports. The catalog now holds twelve workouts, at least two per filterable type.

This is the test that keeps the Library from shipping a filter chip that returns nothing.

- [ ] **Step 1: Write the failing coverage test**

Add these imports to the top of `workouts/__tests__/catalog-test.ts`:

```ts
import { deriveMetadata } from "@/workouts/derive";
import { FILTERABLE_ZONES } from "@/workouts/zones";
```

Then append to the existing `describe("loadCatalog")` block:

```ts
  it("classifies every workout as the type its filename implies", async () => {
    const expected: Record<string, string> = {
      "catalog:long-meadow": "endurance",
      "catalog:backroads": "endurance",
      "catalog:rolling-country": "tempo",
      "catalog:steady-freight": "tempo",
      "catalog:antelope": "sweetSpot",
      "catalog:foothills": "sweetSpot",
      "catalog:iron-gate": "threshold",
      "catalog:long-bridge": "threshold",
      "catalog:sky-ladder": "vo2max",
      "catalog:thin-air": "vo2max",
      "catalog:match-book": "anaerobic",
      "catalog:firecracker": "anaerobic",
    };

    for (const workout of await loadCatalog()) {
      expect({ id: workout.id, type: deriveMetadata(workout, 250).primaryType }).toEqual({
        id: workout.id,
        type: expected[workout.id],
      });
    }
  });

  it("offers at least two workouts for every filter chip", async () => {
    const catalog = await loadCatalog();

    for (const zone of FILTERABLE_ZONES) {
      const matching = catalog.filter((w) => deriveMetadata(w, 250).primaryType === zone);
      expect({ zone, count: matching.length >= 2 }).toEqual({ zone, count: true });
    }
  });

  it("spreads the catalog across short, medium and long rides", async () => {
    const durations = (await loadCatalog()).map(
      (w) => deriveMetadata(w, 250).totalDurationSec
    );
    expect(Math.min(...durations)).toBeLessThanOrEqual(1800);
    expect(Math.max(...durations)).toBeGreaterThanOrEqual(5400);
  });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest workouts/__tests__/catalog-test.ts`
Expected: FAIL — the coverage test reports `{ zone: "endurance", count: false }`, because only one workout exists per type.

- [ ] **Step 3: Write the six remaining workouts**

Create `workouts/catalog/backroads.json`:

```json
{
  "slug": "backroads",
  "name": "Backroads",
  "description": "Ninety minutes of steady aerobic work. The long ride that fits in a weekday.",
  "segments": [
    { "sec": 600, "pct": 45, "to": 65 },
    { "sec": 4500, "pct": 70 },
    { "sec": 300, "pct": 50 }
  ]
}
```

Create `workouts/catalog/steady-freight.json`:

```json
{
  "slug": "steady-freight",
  "name": "Steady Freight",
  "description": "Two thirteen-minute tempo blocks in forty-five minutes. Unglamorous and effective.",
  "segments": [
    { "sec": 480, "pct": 45, "to": 70 },
    { "reps": 2, "children": [{ "sec": 780, "pct": 82 }, { "sec": 180, "pct": 55 }] },
    { "sec": 300, "pct": 50 }
  ]
}
```

Create `workouts/catalog/foothills.json`:

```json
{
  "slug": "foothills",
  "name": "Foothills",
  "description": "Three fifteen-minute sweet spot climbs. Long enough to hurt, short enough to repeat.",
  "segments": [
    { "sec": 720, "pct": 45, "to": 75 },
    { "reps": 3, "children": [{ "sec": 900, "pct": 90 }, { "sec": 300, "pct": 55 }] },
    { "sec": 180, "pct": 50 }
  ]
}
```

Create `workouts/catalog/long-bridge.json`:

```json
{
  "slug": "long-bridge",
  "name": "Long Bridge",
  "description": "Two twelve-minute efforts just under threshold. A shorter way into the same work.",
  "segments": [
    { "sec": 600, "pct": 45, "to": 75 },
    { "reps": 2, "children": [{ "sec": 720, "pct": 98 }, { "sec": 240, "pct": 55 }] },
    { "sec": 180, "pct": 50 }
  ]
}
```

Create `workouts/catalog/thin-air.json`:

```json
{
  "slug": "thin-air",
  "name": "Thin Air",
  "description": "Five three-minute efforts above threshold with equal rest. Hard from the first one.",
  "segments": [
    { "sec": 720, "pct": 45, "to": 80 },
    { "reps": 5, "children": [{ "sec": 180, "pct": 118 }, { "sec": 180, "pct": 50 }] },
    { "sec": 180, "pct": 50 }
  ]
}
```

Create `workouts/catalog/firecracker.json`:

```json
{
  "slug": "firecracker",
  "name": "Firecracker",
  "description": "Eight one-minute maximal efforts with three minutes to recover. Go all in on each.",
  "segments": [
    { "sec": 600, "pct": 45, "to": 80 },
    { "reps": 8, "children": [{ "sec": 60, "pct": 140 }, { "sec": 180, "pct": 50 }] },
    { "sec": 180, "pct": 50 }
  ]
}
```

- [ ] **Step 4: Extend the manifest**

Replace `workouts/catalog/index.ts` with:

```ts
import antelope from "./antelope.json";
import backroads from "./backroads.json";
import firecracker from "./firecracker.json";
import foothills from "./foothills.json";
import ironGate from "./iron-gate.json";
import longBridge from "./long-bridge.json";
import longMeadow from "./long-meadow.json";
import matchBook from "./match-book.json";
import rollingCountry from "./rolling-country.json";
import skyLadder from "./sky-ladder.json";
import steadyFreight from "./steady-freight.json";
import thinAir from "./thin-air.json";

import type { AuthoredWorkout } from "@/workouts/catalog";

export const AUTHORED_WORKOUTS: AuthoredWorkout[] = [
  longMeadow,
  backroads,
  rollingCountry,
  steadyFreight,
  antelope,
  foothills,
  ironGate,
  longBridge,
  skyLadder,
  thinAir,
  matchBook,
  firecracker,
] as AuthoredWorkout[];
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npx jest workouts/__tests__/catalog-test.ts`
Expected: PASS — 17 tests. Every workout classifies as its intended type, every chip has at least two workouts, and durations span 30 to 90 minutes.

- [ ] **Step 6: Commit**

```bash
git add workouts/catalog/ workouts/__tests__/catalog-test.ts
git commit -m "feat: complete the seed catalog with two workouts per type"
```

---

## Task 10: Firestore persistence

**Files:**
- Create: `services/workouts.ts`
- Test: `services/__tests__/workouts-test.ts`

**Interfaces:**
- Consumes: `Workout` from `@/workouts/types`.
- Produces:
  - `listUserWorkouts(): Promise<Workout[]>`
  - `getUserWorkout(id: string): Promise<Workout | null>`
  - `saveUserWorkout(workout: Workout): Promise<string>`
  - `deleteUserWorkout(id: string): Promise<void>`
  - `newWorkoutId(): string`
  - `currentUid(): string`

`newWorkoutId` lives here rather than in `/workouts` because it is impure — it is the `newId` generator that Task 6's `duplicateWorkout` takes as a parameter, and the builder uses it for new segments. `currentUid` is the `authorUid` the builder stamps on a duplicate.

Note the single-quote string style in `/services`.

- [ ] **Step 1: Write the failing test**

Create `services/__tests__/workouts-test.ts`:

```ts
import {
  currentUid,
  deleteUserWorkout,
  getUserWorkout,
  listUserWorkouts,
  newWorkoutId,
  saveUserWorkout,
} from '@/services/workouts';
import type { Workout } from '@/workouts/types';

const mockSet = jest.fn(() => Promise.resolve());
const mockDelete = jest.fn(() => Promise.resolve());
const mockDocGet = jest.fn();
const mockCollectionGet = jest.fn();
const mockCurrentUser = { uid: 'test-uid' } as { uid: string } | null;

jest.mock('@react-native-firebase/auth', () => ({
  getAuth: jest.fn(() => ({ currentUser: mockCurrentUser })),
}));

jest.mock('@react-native-firebase/firestore', () => {
  const workoutDoc = (id: string) => ({
    id,
    set: mockSet,
    delete: mockDelete,
    get: mockDocGet,
  });
  const workoutsCollection = {
    doc: jest.fn((id?: string) => workoutDoc(id ?? 'generated-id')),
    get: mockCollectionGet,
  };
  const userDoc = { collection: jest.fn(() => workoutsCollection) };
  const usersCollection = { doc: jest.fn(() => userDoc) };
  const firestore: any = jest.fn(() => ({ collection: jest.fn(() => usersCollection) }));
  firestore.FieldValue = { serverTimestamp: jest.fn(() => 'SERVER_TIMESTAMP') };
  return { __esModule: true, default: firestore };
});

const workout = (overrides: Partial<Workout> = {}): Workout => ({
  id: 'w1',
  name: 'Antelope (copy)',
  description: '',
  source: 'user',
  segments: [
    {
      kind: 'interval',
      id: 's0',
      interval: { id: 'i0', duration: 600, powerValue: 60, powerType: 'percent' },
    },
  ],
  ...overrides,
});

beforeEach(() => {
  jest.clearAllMocks();
});

describe('saveUserWorkout', () => {
  it('writes to the workout id it was given', async () => {
    const id = await saveUserWorkout(workout());
    expect(id).toBe('w1');
  });

  it('generates an id when the workout has none', async () => {
    const id = await saveUserWorkout(workout({ id: '' }));
    expect(id).toBe('generated-id');
  });

  it('merges rather than overwriting', async () => {
    await saveUserWorkout(workout());
    expect(mockSet).toHaveBeenCalledWith(expect.anything(), { merge: true });
  });

  it('stamps updatedAt with the server timestamp', async () => {
    await saveUserWorkout(workout());
    expect(mockSet.mock.calls[0][0]).toMatchObject({ updatedAt: 'SERVER_TIMESTAMP' });
  });

  it('stores the authored segments verbatim', async () => {
    await saveUserWorkout(workout());
    expect(mockSet.mock.calls[0][0]).toMatchObject({ segments: workout().segments });
  });

  it('never writes an undefined field', async () => {
    await saveUserWorkout(workout({ authorUid: undefined }));
    const written = mockSet.mock.calls[0][0] as Record<string, unknown>;
    expect(Object.values(written).every((v) => v !== undefined)).toBe(true);
  });
});

describe('listUserWorkouts', () => {
  it('maps each document to a workout carrying its own id', async () => {
    mockCollectionGet.mockResolvedValue({
      docs: [{ id: 'a', data: () => ({ name: 'A', segments: [] }) }],
    });
    const result = await listUserWorkouts();
    expect(result).toEqual([
      expect.objectContaining({ id: 'a', name: 'A', source: 'user' }),
    ]);
  });

  it('returns an empty list when the rider has no workouts', async () => {
    mockCollectionGet.mockResolvedValue({ docs: [] });
    expect(await listUserWorkouts()).toEqual([]);
  });
});

describe('getUserWorkout', () => {
  it('returns the workout when the document exists', async () => {
    mockDocGet.mockResolvedValue({
      exists: () => true,
      id: 'w1',
      data: () => ({ name: 'A', segments: [] }),
    });
    expect(await getUserWorkout('w1')).toMatchObject({ id: 'w1', name: 'A' });
  });

  it('returns null when the document is missing', async () => {
    mockDocGet.mockResolvedValue({ exists: () => false });
    expect(await getUserWorkout('nope')).toBeNull();
  });
});

describe('deleteUserWorkout', () => {
  it('deletes the document', async () => {
    await deleteUserWorkout('w1');
    expect(mockDelete).toHaveBeenCalled();
  });
});

describe('newWorkoutId', () => {
  it('returns a different id each call', () => {
    expect(newWorkoutId()).not.toBe(newWorkoutId());
  });
});

describe('currentUid', () => {
  it('returns the signed-in uid', () => {
    expect(currentUid()).toBe('test-uid');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest services/__tests__/workouts-test.ts`
Expected: FAIL — "Cannot find module '@/services/workouts'".

- [ ] **Step 3: Write the implementation**

Create `services/workouts.ts`:

```ts
import { getAuth } from '@react-native-firebase/auth';
import firestore from '@react-native-firebase/firestore';

import type { Workout } from '@/workouts/types';

const workoutsCollection = () => {
  const user = getAuth().currentUser;
  if (!user) throw new Error('User not authenticated');

  return firestore().collection('users').doc(user.uid).collection('workouts');
};

/** Impure id generator. `/workouts` is pure, so callers inject this. */
export const newWorkoutId = (): string =>
  `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export const currentUid = (): string => {
  const user = getAuth().currentUser;
  if (!user) throw new Error('User not authenticated');

  return user.uid;
};

const fromDoc = (id: string, data: Record<string, unknown>): Workout =>
  ({
    ...data,
    id,
    source: 'user',
  }) as Workout;

export const listUserWorkouts = async (): Promise<Workout[]> => {
  const snapshot = await workoutsCollection().get();
  return snapshot.docs.map((doc) => fromDoc(doc.id, doc.data() as Record<string, unknown>));
};

export const getUserWorkout = async (id: string): Promise<Workout | null> => {
  const doc = await workoutsCollection().doc(id).get();
  if (!doc.exists()) return null;

  return fromDoc(id, doc.data() as Record<string, unknown>);
};

export const saveUserWorkout = async (workout: Workout): Promise<string> => {
  const collection = workoutsCollection();
  const ref = workout.id ? collection.doc(workout.id) : collection.doc();

  // Firestore rejects undefined values, so authorUid is only written when set.
  const payload: Record<string, unknown> = {
    name: workout.name,
    description: workout.description,
    segments: workout.segments,
    source: 'user',
    updatedAt: firestore.FieldValue.serverTimestamp(),
  };
  if (workout.authorUid !== undefined) payload.authorUid = workout.authorUid;

  await ref.set(payload, { merge: true });

  return ref.id;
};

export const deleteUserWorkout = async (id: string): Promise<void> => {
  await workoutsCollection().doc(id).delete();
};
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest services/__tests__/workouts-test.ts`
Expected: PASS — 13 tests.

- [ ] **Step 5: Run the whole suite**

Run: `npx jest`
Expected: PASS — every `game/`, `workouts/`, `components/` and `services/` suite.

- [ ] **Step 6: Commit**

```bash
git add services/workouts.ts services/__tests__/workouts-test.ts
git commit -m "feat: persist rider-authored workouts to Firestore"
```

---

## Task 11: Workouts tab

**Files:**
- Create: `components/WorkoutCard.tsx`, `app/(tabs)/workouts.tsx`
- Delete: `app/(tabs)/build.tsx`
- Modify: `app/(tabs)/_layout.tsx:43-49` (swap the Build tab for Workouts)
- Modify: `app/(tabs)/index.tsx:79` (repoint the "Build a Ride" button)
- Test: `components/__tests__/WorkoutCard-test.tsx`

**Interfaces:**
- Consumes: `loadCatalog` (Task 8); `listUserWorkouts` (Task 10); `deriveMetadata` (Task 4); `WorkoutProfileChart` (Task 7); `expandWorkout` (Task 2); `FILTERABLE_ZONES` (Task 3); `getUserProfile` from `@/services/firestore`.
- Produces: `WorkoutCard` (`{ workout, ftp, onPress }`), `ZONE_LABELS`, `formatDuration(sec): string`.

`build.tsx` is deleted in this task, not edited. Its interval-row layout, `formatTime`/`parseTime` helpers, and watts/percent toggle are reproduced in full in Task 13's `app/workout/edit.tsx`, so nothing is lost — and it is in git history regardless.

- [ ] **Step 1: Write the failing test**

Create `components/__tests__/WorkoutCard-test.tsx`:

```tsx
import { render } from "@testing-library/react-native";
import React from "react";

import { formatDuration, WorkoutCard } from "@/components/WorkoutCard";
import type { Workout } from "@/workouts/types";

const workout: Workout = {
  id: "catalog:antelope",
  name: "Antelope",
  description: "Two twenty-minute sweet spot blocks.",
  source: "catalog",
  segments: [
    {
      kind: "repeat",
      id: "s0",
      reps: 2,
      children: [
        { id: "c0", duration: 1200, powerValue: 90, powerType: "percent" },
        { id: "c1", duration: 240, powerValue: 55, powerType: "percent" },
      ],
    },
  ],
};

describe("formatDuration", () => {
  it.each([
    [1800, "30m"],
    [3600, "1h"],
    [4500, "1h 15m"],
    [5400, "1h 30m"],
  ])("formats %i seconds as %s", (sec, expected) => {
    expect(formatDuration(sec)).toBe(expected);
  });
});

describe("WorkoutCard", () => {
  it("shows the workout name", () => {
    const { getByText } = render(<WorkoutCard workout={workout} ftp={250} onPress={jest.fn()} />);
    expect(getByText("Antelope")).toBeTruthy();
  });

  it("shows the derived duration and type", () => {
    const { getByText } = render(<WorkoutCard workout={workout} ftp={250} onPress={jest.fn()} />);
    expect(getByText("48m")).toBeTruthy();
    expect(getByText("Sweet Spot")).toBeTruthy();
  });

  it("shows the derived TSS", () => {
    const { getByTestId } = render(
      <WorkoutCard workout={workout} ftp={250} onPress={jest.fn()} />
    );
    expect(getByTestId("workout-card-tss").props.children).toMatch(/TSS/);
  });

  it("renders a profile preview", () => {
    const { getByTestId } = render(
      <WorkoutCard workout={workout} ftp={250} onPress={jest.fn()} />
    );
    expect(getByTestId("workout-profile-chart")).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest components/__tests__/WorkoutCard-test.tsx`
Expected: FAIL — "Cannot find module '@/components/WorkoutCard'".

- [ ] **Step 3: Write the card**

Create `components/WorkoutCard.tsx`:

```tsx
import React, { useMemo } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { ThemedText } from "@/components/ThemedText";
import { WorkoutProfileChart } from "@/components/WorkoutProfileChart";
import { useThemeColor } from "@/hooks/useThemeColor";
import { deriveMetadata } from "@/workouts/derive";
import { expandWorkout } from "@/workouts/expand";
import type { Workout } from "@/workouts/types";
import type { Zone } from "@/workouts/zones";

export const ZONE_LABELS: Record<Zone, string> = {
  recovery: "Recovery",
  endurance: "Endurance",
  tempo: "Tempo",
  sweetSpot: "Sweet Spot",
  threshold: "Threshold",
  vo2max: "VO2 Max",
  anaerobic: "Anaerobic",
};

export function formatDuration(totalSec: number): string {
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.round((totalSec % 3600) / 60);

  if (hours === 0) return `${minutes}m`;
  if (minutes === 0) return `${hours}h`;
  return `${hours}h ${minutes}m`;
}

interface Props {
  workout: Workout;
  ftp: number;
  onPress: () => void;
}

export function WorkoutCard({ workout, ftp, onPress }: Props) {
  const borderColor = useThemeColor({ light: "#eee", dark: "#333" }, "icon");
  const meta = useMemo(() => deriveMetadata(workout, ftp), [workout, ftp]);
  const intervals = useMemo(() => expandWorkout(workout), [workout]);

  return (
    <Pressable
      onPress={onPress}
      testID={`workout-card-${workout.id}`}
      style={({ pressed }) => [styles.card, { borderColor, opacity: pressed ? 0.7 : 1 }]}
    >
      <ThemedText type="defaultSemiBold" style={styles.name}>
        {workout.name}
      </ThemedText>

      <View style={styles.statsRow}>
        <ThemedText style={styles.stat}>{formatDuration(meta.totalDurationSec)}</ThemedText>
        <ThemedText style={styles.stat}>{ZONE_LABELS[meta.primaryType]}</ThemedText>
        <ThemedText style={styles.stat} testID="workout-card-tss">
          {`${Math.round(meta.tss)} TSS`}
        </ThemedText>
      </View>

      <WorkoutProfileChart intervals={intervals} ftp={ftp} height={56} width={300} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    gap: 8,
    marginBottom: 12,
  },
  name: {
    fontSize: 17,
  },
  statsRow: {
    flexDirection: "row",
    gap: 16,
  },
  stat: {
    fontSize: 13,
    opacity: 0.7,
  },
});

export default WorkoutCard;
```

- [ ] **Step 4: Run the card test**

Run: `npx jest components/__tests__/WorkoutCard-test.tsx`
Expected: PASS — 8 tests.

- [ ] **Step 5: Write the tab screen**

Create `app/(tabs)/workouts.tsx`:

```tsx
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import React, { useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ThemedText } from "@/components/ThemedText";
import { ThemedView } from "@/components/ThemedView";
import { WorkoutCard, ZONE_LABELS } from "@/components/WorkoutCard";
import { useThemeColor } from "@/hooks/useThemeColor";
import { getUserProfile } from "@/services/firestore";
import { listUserWorkouts } from "@/services/workouts";
import { loadCatalog } from "@/workouts/catalog";
import { deriveMetadata } from "@/workouts/derive";
import type { Workout } from "@/workouts/types";
import { FILTERABLE_ZONES, type Zone } from "@/workouts/zones";

const DURATION_FILTERS = [
  { label: "Any", maxSec: Infinity },
  { label: "< 45m", maxSec: 2700 },
  { label: "< 1h", maxSec: 3600 },
  { label: "< 1h 30m", maxSec: 5400 },
];

type Tab = "library" | "mine";

export default function WorkoutsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const tintColor = useThemeColor({}, "tint");
  const borderColor = useThemeColor({ light: "#eee", dark: "#333" }, "icon");

  const [tab, setTab] = useState<Tab>("library");
  const [zone, setZone] = useState<Zone | null>(null);
  const [durationIndex, setDurationIndex] = useState(0);

  const { data: profile } = useQuery({ queryKey: ["userProfile"], queryFn: getUserProfile });
  const ftp = profile?.ftp || 200;

  const catalog = useQuery({ queryKey: ["catalog"], queryFn: loadCatalog, staleTime: Infinity });
  const mine = useQuery({ queryKey: ["userWorkouts"], queryFn: listUserWorkouts });

  const source: Workout[] = (tab === "library" ? catalog.data : mine.data) ?? [];

  const visible = useMemo(() => {
    if (tab === "mine") return source;

    const maxSec = DURATION_FILTERS[durationIndex].maxSec;

    return source.filter((workout) => {
      const meta = deriveMetadata(workout, ftp);
      if (meta.totalDurationSec > maxSec) return false;
      return zone === null || meta.primaryType === zone;
    });
  }, [source, tab, zone, durationIndex, ftp]);

  const open = (workout: Workout) =>
    router.push({ pathname: "/workout/[id]", params: { id: workout.id } });

  return (
    <ThemedView style={[styles.container, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <ThemedText type="title">Workouts</ThemedText>
      </View>

      <View style={[styles.segmented, { borderColor }]}>
        {(["library", "mine"] as Tab[]).map((value) => (
          <Pressable
            key={value}
            testID={`tab-${value}`}
            onPress={() => setTab(value)}
            style={[styles.segment, tab === value && { backgroundColor: tintColor + "22" }]}
          >
            <ThemedText style={tab === value ? { color: tintColor } : undefined}>
              {value === "library" ? "Library" : "My Workouts"}
            </ThemedText>
          </Pressable>
        ))}
      </View>

      {tab === "library" ? (
        <View style={styles.filters}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            {DURATION_FILTERS.map((filter, index) => (
              <Pressable
                key={filter.label}
                onPress={() => setDurationIndex(index)}
                style={[styles.chip, { borderColor }, durationIndex === index && { borderColor: tintColor }]}
              >
                <ThemedText style={styles.chipText}>{filter.label}</ThemedText>
              </Pressable>
            ))}
          </ScrollView>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            {FILTERABLE_ZONES.map((value) => (
              <Pressable
                key={value}
                testID={`zone-chip-${value}`}
                onPress={() => setZone(zone === value ? null : value)}
                style={[styles.chip, { borderColor }, zone === value && { borderColor: tintColor }]}
              >
                <ThemedText style={styles.chipText}>{ZONE_LABELS[value]}</ThemedText>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ) : null}

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
        {tab === "mine" && mine.isPending ? <ActivityIndicator /> : null}

        {tab === "mine" && mine.isError ? (
          <Pressable style={styles.emptyState} onPress={() => mine.refetch()}>
            <ThemedText style={styles.emptyText}>
              Could not load your workouts. Tap to retry.
            </ThemedText>
          </Pressable>
        ) : null}

        {visible.length === 0 && !mine.isPending && !mine.isError ? (
          <View style={styles.emptyState}>
            <ThemedText style={styles.emptyText}>
              {tab === "mine"
                ? "No workouts yet. Build one, or duplicate one from the library."
                : "No workouts match those filters."}
            </ThemedText>
          </View>
        ) : null}

        {visible.map((workout) => (
          <WorkoutCard key={workout.id} workout={workout} ftp={ftp} onPress={() => open(workout)} />
        ))}
      </ScrollView>

      <Pressable
        testID="new-workout"
        style={[styles.fab, { backgroundColor: tintColor, bottom: insets.bottom + 76 }]}
        onPress={() => router.push("/workout/edit")}
      >
        <ThemedText style={styles.fabText}>+</ThemedText>
      </Pressable>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { paddingHorizontal: 24, paddingVertical: 16, alignItems: "center" },
  segmented: {
    flexDirection: "row",
    marginHorizontal: 24,
    borderWidth: 1,
    borderRadius: 12,
    overflow: "hidden",
  },
  segment: { flex: 1, alignItems: "center", paddingVertical: 10 },
  filters: { gap: 8, paddingTop: 12 },
  chipRow: { gap: 8, paddingHorizontal: 24 },
  chip: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 6 },
  chipText: { fontSize: 13 },
  scroll: { flex: 1, marginTop: 12 },
  scrollContent: { paddingHorizontal: 24, paddingBottom: 120 },
  emptyState: { paddingVertical: 60, alignItems: "center" },
  emptyText: { opacity: 0.5, textAlign: "center" },
  fab: {
    position: "absolute",
    right: 24,
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
  },
  fabText: { fontSize: 28, color: "#000", lineHeight: 32 },
});
```

- [ ] **Step 6: Swap the tab**

In `app/(tabs)/_layout.tsx`, replace the `build` `Tabs.Screen` block (lines 43–49) with:

```tsx
      <Tabs.Screen
        name="workouts"
        options={{
          title: 'Workouts',
          tabBarIcon: ({ color }) => <IconSymbol size={28} name="building.fill" color={color} />,
        }}
      />
```

- [ ] **Step 7: Repoint the Home button and delete the old screen**

In `app/(tabs)/index.tsx` line 79, change `onPress={() => router.push('/build')}` to:

```tsx
            onPress={() => router.push('/workouts')}
          >
            <ThemedText type="defaultSemiBold">Workouts</ThemedText>
```

Then delete the old builder screen:

```bash
git rm app/\(tabs\)/build.tsx
```

- [ ] **Step 8: Verify the app compiles and the suite passes**

Run: `npx tsc --noEmit && npx jest`
Expected: no type errors; all suites pass. A `router.push("/workout/[id]")` type error here is expected until Task 12 creates that route — if `tsc` reports it, continue to Task 12 and re-run this check there.

- [ ] **Step 9: Commit**

```bash
git add components/WorkoutCard.tsx components/__tests__/WorkoutCard-test.tsx "app/(tabs)/workouts.tsx" "app/(tabs)/_layout.tsx" "app/(tabs)/index.tsx"
git commit -m "feat: replace Build tab with segmented Workouts library"
```

---

## Task 12: Workout detail screen

**Files:**
- Create: `app/workout/[id].tsx`, `workouts/resolve.ts`
- Modify: `app/_layout.tsx:58` (register the `workout` route group)
- Test: `workouts/__tests__/resolve-test.ts`

**Interfaces:**
- Consumes: `loadCatalog`, `CATALOG_ID_PREFIX` (Task 8); `getUserWorkout` (Task 10); `deriveMetadata` (Task 4); `expandWorkout` (Task 2); `WorkoutProfileChart` (Task 7); `ZONE_LABELS`, `formatDuration` (Task 11).
- Produces: `isCatalogId(id: string): boolean`, `resolveWorkout(id: string): Promise<Workout | null>`.

The id-routing logic is pulled into `workouts/resolve.ts` so it can be tested without rendering a screen. It imports `services/workouts`, so it is the one module in `/workouts` that touches I/O — keep it thin and keep the rest pure.

- [ ] **Step 1: Write the failing test**

Create `workouts/__tests__/resolve-test.ts`:

```ts
import { isCatalogId, resolveWorkout } from "@/workouts/resolve";

const mockGetUserWorkout = jest.fn();

jest.mock("@/services/workouts", () => ({
  getUserWorkout: (id: string) => mockGetUserWorkout(id),
}));

beforeEach(() => {
  jest.clearAllMocks();
});

describe("isCatalogId", () => {
  it("recognises a catalog id", () => {
    expect(isCatalogId("catalog:antelope")).toBe(true);
  });

  it("rejects a rider workout id", () => {
    expect(isCatalogId("m5k2j9abc")).toBe(false);
  });
});

describe("resolveWorkout", () => {
  it("reads a catalog id from the bundled catalog without touching Firestore", async () => {
    const workout = await resolveWorkout("catalog:antelope");
    expect(workout?.name).toBe("Antelope");
    expect(mockGetUserWorkout).not.toHaveBeenCalled();
  });

  it("returns null for an unknown catalog slug", async () => {
    expect(await resolveWorkout("catalog:nope")).toBeNull();
  });

  it("reads any other id from Firestore", async () => {
    mockGetUserWorkout.mockResolvedValue({ id: "w1", name: "Mine" });
    expect(await resolveWorkout("w1")).toMatchObject({ name: "Mine" });
    expect(mockGetUserWorkout).toHaveBeenCalledWith("w1");
  });

  it("returns null when Firestore has no such workout", async () => {
    mockGetUserWorkout.mockResolvedValue(null);
    expect(await resolveWorkout("gone")).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest workouts/__tests__/resolve-test.ts`
Expected: FAIL — "Cannot find module '@/workouts/resolve'".

- [ ] **Step 3: Write the resolver**

Create `workouts/resolve.ts`:

```ts
import { getUserWorkout } from "@/services/workouts";
import { CATALOG_ID_PREFIX, loadCatalog } from "@/workouts/catalog";
import type { Workout } from "@/workouts/types";

export const isCatalogId = (id: string): boolean => id.startsWith(CATALOG_ID_PREFIX);

/** Route a workout id to the bundled catalog or to Firestore. */
export async function resolveWorkout(id: string): Promise<Workout | null> {
  if (isCatalogId(id)) {
    const catalog = await loadCatalog();
    return catalog.find((workout) => workout.id === id) ?? null;
  }

  return getUserWorkout(id);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest workouts/__tests__/resolve-test.ts`
Expected: PASS — 6 tests.

- [ ] **Step 5: Write the detail screen**

Create `app/workout/[id].tsx`:

```tsx
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useMemo } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ThemedText } from "@/components/ThemedText";
import { ThemedView } from "@/components/ThemedView";
import { WorkoutProfileChart } from "@/components/WorkoutProfileChart";
import { formatDuration, ZONE_LABELS } from "@/components/WorkoutCard";
import { useThemeColor } from "@/hooks/useThemeColor";
import { getUserProfile } from "@/services/firestore";
import { deleteUserWorkout } from "@/services/workouts";
import { deriveMetadata } from "@/workouts/derive";
import { expandWorkout } from "@/workouts/expand";
import { isCatalogId, resolveWorkout } from "@/workouts/resolve";

export default function WorkoutDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const tintColor = useThemeColor({}, "tint");
  const borderColor = useThemeColor({ light: "#eee", dark: "#333" }, "icon");

  const { data: profile } = useQuery({ queryKey: ["userProfile"], queryFn: getUserProfile });
  const ftp = profile?.ftp || 200;

  const { data: workout, isPending } = useQuery({
    queryKey: ["userWorkout", id],
    queryFn: () => resolveWorkout(id),
    enabled: Boolean(id),
  });

  const remove = useMutation({
    mutationFn: () => deleteUserWorkout(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["userWorkouts"] });
      router.back();
    },
    onError: () => Alert.alert("Could not delete", "Check your connection and try again."),
  });

  const intervals = useMemo(() => (workout ? expandWorkout(workout) : []), [workout]);
  const meta = useMemo(() => (workout ? deriveMetadata(workout, ftp) : null), [workout, ftp]);

  if (isPending) {
    return (
      <ThemedView style={[styles.container, styles.centered, { paddingTop: insets.top }]}>
        <ActivityIndicator />
      </ThemedView>
    );
  }

  if (!workout || !meta) {
    return (
      <ThemedView style={[styles.container, styles.centered, { paddingTop: insets.top }]}>
        <ThemedText>That workout no longer exists.</ThemedText>
        <Pressable onPress={() => router.back()} style={[styles.button, { borderColor }]}>
          <ThemedText>Back</ThemedText>
        </Pressable>
      </ThemedView>
    );
  }

  const fromCatalog = isCatalogId(workout.id);

  const confirmDelete = () =>
    Alert.alert("Delete workout", `Delete "${workout.name}"?`, [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => remove.mutate() },
    ]);

  return (
    <ThemedView style={[styles.container, { paddingTop: insets.top }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <ThemedText type="title">{workout.name}</ThemedText>
        <ThemedText style={styles.description}>{workout.description}</ThemedText>

        <WorkoutProfileChart intervals={intervals} ftp={ftp} height={140} width={320} />

        <View style={styles.statsRow}>
          <Stat label="Duration" value={formatDuration(meta.totalDurationSec)} />
          <Stat label="IF" value={meta.intensityFactor.toFixed(2)} />
          <Stat label="TSS" value={String(Math.round(meta.tss))} />
          <Stat label="Type" value={ZONE_LABELS[meta.primaryType]} />
        </View>

        <View style={styles.segmentList}>
          {intervals.map((interval) => (
            <View key={interval.id} style={[styles.segmentRow, { borderColor }]}>
              <ThemedText style={styles.segmentText}>
                {formatDuration(interval.duration)}
              </ThemedText>
              <ThemedText style={styles.segmentText}>
                {interval.powerEndValue === undefined
                  ? `${interval.powerValue}${interval.powerType === "percent" ? "%" : "W"}`
                  : `${interval.powerValue} → ${interval.powerEndValue}${
                      interval.powerType === "percent" ? "%" : "W"
                    }`}
              </ThemedText>
            </View>
          ))}
        </View>
      </ScrollView>

      <View style={[styles.actions, { paddingBottom: insets.bottom + 16 }]}>
        <Pressable
          testID="start-ride"
          style={[styles.button, { backgroundColor: tintColor }]}
          onPress={() =>
            router.push({ pathname: "/ride", params: { workoutId: workout.id } })
          }
        >
          <ThemedText style={styles.primaryButtonText}>Start Ride</ThemedText>
        </Pressable>

        {fromCatalog ? (
          <Pressable
            testID="duplicate-and-edit"
            style={[styles.button, { borderColor }]}
            onPress={() =>
              router.push({ pathname: "/workout/edit", params: { duplicateFrom: workout.id } })
            }
          >
            <ThemedText>Duplicate & Edit</ThemedText>
          </Pressable>
        ) : (
          <View style={styles.ownerActions}>
            <Pressable
              testID="edit-workout"
              style={[styles.button, styles.halfButton, { borderColor }]}
              onPress={() =>
                router.push({ pathname: "/workout/edit", params: { id: workout.id } })
              }
            >
              <ThemedText>Edit</ThemedText>
            </Pressable>
            <Pressable
              testID="delete-workout"
              style={[styles.button, styles.halfButton, { borderColor }]}
              onPress={confirmDelete}
            >
              <ThemedText>Delete</ThemedText>
            </Pressable>
          </View>
        )}
      </View>
    </ThemedView>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <ThemedText style={styles.statLabel}>{label}</ThemedText>
      <ThemedText type="defaultSemiBold">{value}</ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  centered: { alignItems: "center", justifyContent: "center", gap: 16 },
  content: { padding: 24, gap: 16, paddingBottom: 40 },
  description: { opacity: 0.7 },
  statsRow: { flexDirection: "row", justifyContent: "space-between" },
  stat: { alignItems: "flex-start" },
  statLabel: { fontSize: 12, opacity: 0.6, marginBottom: 2 },
  segmentList: { gap: 6 },
  segmentRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  segmentText: { fontSize: 14 },
  actions: { paddingHorizontal: 24, gap: 12 },
  button: {
    height: 52,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  halfButton: { flex: 1 },
  ownerActions: { flexDirection: "row", gap: 12 },
  primaryButtonText: { color: "#000", fontWeight: "600" },
});
```

- [ ] **Step 6: Register the route**

In `app/_layout.tsx`, add a screen entry after the `ride` line (line 58):

```tsx
          <Stack.Screen name="workout/[id]" options={{ headerShown: true, headerTitle: 'Workout', headerStyle: { backgroundColor: '#fff' }, headerTintColor: '#000' }} />
          <Stack.Screen name="workout/edit" options={{ headerShown: true, headerTitle: 'Edit Workout', headerStyle: { backgroundColor: '#fff' }, headerTintColor: '#000' }} />
```

- [ ] **Step 7: Verify**

Run: `npx tsc --noEmit && npx jest`
Expected: no type errors; all suites pass.

- [ ] **Step 8: Commit**

```bash
git add workouts/resolve.ts workouts/__tests__/resolve-test.ts app/workout/ app/_layout.tsx
git commit -m "feat: add workout detail screen with start, duplicate and delete"
```

---

## Task 13: Builder — intervals, chart and save

**Files:**
- Create: `app/workout/edit.tsx`, `workouts/edit.ts`
- Test: `workouts/__tests__/edit-test.ts`

**Interfaces:**
- Consumes: `Workout`, `WorkoutSegment`, `RideInterval` (Task 1); `validateWorkout` (Task 5); `duplicateWorkout` (Task 6); `newWorkoutId`, `saveUserWorkout` (Task 10); `resolveWorkout` (Task 12); `WorkoutProfileChart` (Task 7); `deriveMetadata`, `expandWorkout`.
- Produces, from `@/workouts/edit`:
  - `emptyWorkout(newId: () => string): Workout`
  - `addInterval(workout, newId): Workout`
  - `updateInterval(workout, intervalId, patch: Partial<RideInterval>): Workout`
  - `removeInterval(workout, intervalId): Workout`
  - `moveSegment(workout, segmentId, direction: "up" | "down"): Workout`
  - `DEFAULT_INTERVAL_SEC` (300), `DEFAULT_INTERVAL_PCT` (65)

All editing operations are pure functions over `Workout`, tested without a screen. The screen holds one `Workout` in state and calls them. Task 14 adds `addRepeat`, `addIntervalToBlock`, `updateRepeat`, `removeSegment` and `moveChild` to the same module.

- [ ] **Step 1: Write the failing test**

Create `workouts/__tests__/edit-test.ts`:

```ts
import {
  addInterval,
  emptyWorkout,
  moveSegment,
  removeInterval,
  updateInterval,
} from "@/workouts/edit";
import { ride, seg, workout } from "@/workouts/testing/helpers";

const counter = () => {
  let n = 0;
  return () => `new${n++}`;
};

describe("emptyWorkout", () => {
  it("starts with no segments and a default name", () => {
    const created = emptyWorkout(counter());
    expect(created.segments).toEqual([]);
    expect(created.name).toBe("New Workout");
    expect(created.source).toBe("user");
  });
});

describe("addInterval", () => {
  it("appends an interval segment at the top level", () => {
    const result = addInterval(workout([]), counter());
    expect(result.segments).toHaveLength(1);
    expect(result.segments[0].kind).toBe("interval");
  });

  it("gives the new interval a sensible default", () => {
    const [only] = addInterval(workout([]), counter()).segments;
    if (only.kind !== "interval") throw new Error("expected an interval segment");
    expect(only.interval.duration).toBe(300);
    expect(only.interval.powerValue).toBe(65);
    expect(only.interval.powerType).toBe("percent");
  });

  it("keeps existing segments", () => {
    const result = addInterval(workout([seg("s0", ride(600, 50))]), counter());
    expect(result.segments).toHaveLength(2);
  });

  it("does not mutate the input", () => {
    const original = workout([]);
    addInterval(original, counter());
    expect(original.segments).toHaveLength(0);
  });
});

describe("updateInterval", () => {
  it("patches the matching interval", () => {
    const target = ride(600, 50);
    const result = updateInterval(workout([seg("s0", target)]), target.id, { duration: 900 });
    const [only] = result.segments;
    if (only.kind !== "interval") throw new Error("expected an interval segment");
    expect(only.interval.duration).toBe(900);
    expect(only.interval.powerValue).toBe(50);
  });

  it("leaves other intervals alone", () => {
    const a = ride(600, 50);
    const b = ride(300, 90);
    const result = updateInterval(workout([seg("s0", a), seg("s1", b)]), a.id, { duration: 60 });
    const second = result.segments[1];
    if (second.kind !== "interval") throw new Error("expected an interval segment");
    expect(second.interval.duration).toBe(300);
  });
});

describe("removeInterval", () => {
  it("drops the segment holding that interval", () => {
    const target = ride(600, 50);
    const result = removeInterval(workout([seg("s0", target), seg("s1", ride(300, 90))]), target.id);
    expect(result.segments).toHaveLength(1);
  });
});

describe("moveSegment", () => {
  it("moves a segment up", () => {
    const w = workout([seg("s0", ride(600, 50)), seg("s1", ride(300, 90))]);
    expect(moveSegment(w, "s1", "up").segments.map((s) => s.id)).toEqual(["s1", "s0"]);
  });

  it("moves a segment down", () => {
    const w = workout([seg("s0", ride(600, 50)), seg("s1", ride(300, 90))]);
    expect(moveSegment(w, "s0", "down").segments.map((s) => s.id)).toEqual(["s1", "s0"]);
  });

  it("is a no-op at the top edge", () => {
    const w = workout([seg("s0", ride(600, 50)), seg("s1", ride(300, 90))]);
    expect(moveSegment(w, "s0", "up").segments.map((s) => s.id)).toEqual(["s0", "s1"]);
  });

  it("is a no-op at the bottom edge", () => {
    const w = workout([seg("s0", ride(600, 50)), seg("s1", ride(300, 90))]);
    expect(moveSegment(w, "s1", "down").segments.map((s) => s.id)).toEqual(["s0", "s1"]);
  });

  it("is a no-op for an unknown id", () => {
    const w = workout([seg("s0", ride(600, 50))]);
    expect(moveSegment(w, "missing", "up").segments.map((s) => s.id)).toEqual(["s0"]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest workouts/__tests__/edit-test.ts`
Expected: FAIL — "Cannot find module '@/workouts/edit'".

- [ ] **Step 3: Write the edit operations**

Create `workouts/edit.ts`:

```ts
import type { RideInterval, Workout, WorkoutSegment } from "@/workouts/types";

/** Defaults for a freshly added interval: five minutes of endurance riding. */
export const DEFAULT_INTERVAL_SEC = 300;
export const DEFAULT_INTERVAL_PCT = 65;

export function emptyWorkout(newId: () => string): Workout {
  return {
    id: newId(),
    name: "New Workout",
    description: "",
    segments: [],
    source: "user",
  };
}

const newInterval = (newId: () => string): RideInterval => ({
  id: newId(),
  duration: DEFAULT_INTERVAL_SEC,
  powerValue: DEFAULT_INTERVAL_PCT,
  powerType: "percent",
});

/** Append an interval. Task 14 adds the `blockId` path for repeat blocks. */
export function addInterval(workout: Workout, newId: () => string): Workout {
  const segment: WorkoutSegment = {
    kind: "interval",
    id: newId(),
    interval: newInterval(newId),
  };

  return { ...workout, segments: [...workout.segments, segment] };
}

export function updateInterval(
  workout: Workout,
  intervalId: string,
  patch: Partial<RideInterval>
): Workout {
  const patchInterval = (interval: RideInterval): RideInterval =>
    interval.id === intervalId ? { ...interval, ...patch } : interval;

  return {
    ...workout,
    segments: workout.segments.map((segment) =>
      segment.kind === "interval"
        ? { ...segment, interval: patchInterval(segment.interval) }
        : { ...segment, children: segment.children.map(patchInterval) }
    ),
  };
}

export function removeInterval(workout: Workout, intervalId: string): Workout {
  return {
    ...workout,
    segments: workout.segments
      .map((segment) =>
        segment.kind === "interval"
          ? segment
          : { ...segment, children: segment.children.filter((c) => c.id !== intervalId) }
      )
      .filter(
        (segment) => segment.kind !== "interval" || segment.interval.id !== intervalId
      ),
  };
}

export function moveSegment(
  workout: Workout,
  segmentId: string,
  direction: "up" | "down"
): Workout {
  const index = workout.segments.findIndex((segment) => segment.id === segmentId);
  const target = direction === "up" ? index - 1 : index + 1;

  if (index === -1 || target < 0 || target >= workout.segments.length) return workout;

  const segments = [...workout.segments];
  [segments[index], segments[target]] = [segments[target], segments[index]];

  return { ...workout, segments };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest workouts/__tests__/edit-test.ts`
Expected: PASS — 13 tests.

- [ ] **Step 5: Write the builder screen**

Create `app/workout/edit.tsx`. The interval row layout, `formatTime`/`parseTime` helpers, and the watts/percent toggle are carried over from the deleted `app/(tabs)/build.tsx`.

```tsx
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useMemo, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ThemedText } from "@/components/ThemedText";
import { ThemedView } from "@/components/ThemedView";
import { WorkoutProfileChart } from "@/components/WorkoutProfileChart";
import { formatDuration } from "@/components/WorkoutCard";
import { useThemeColor } from "@/hooks/useThemeColor";
import { getUserProfile } from "@/services/firestore";
import { currentUid, newWorkoutId, saveUserWorkout } from "@/services/workouts";
import { deriveMetadata } from "@/workouts/derive";
import { duplicateWorkout } from "@/workouts/duplicate";
import {
  addInterval,
  emptyWorkout,
  moveSegment,
  removeInterval,
  updateInterval,
} from "@/workouts/edit";
import { expandWorkout } from "@/workouts/expand";
import { resolveWorkout } from "@/workouts/resolve";
import type { RideInterval, Workout } from "@/workouts/types";
import { validateWorkout } from "@/workouts/validate";

const formatTime = (seconds: number) => {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
};

const parseTime = (text: string): number => {
  if (!text) return 0;
  const parts = text.split(":");
  if (parts.length === 2) {
    return (parseInt(parts[0]) || 0) * 60 + (parseInt(parts[1]) || 0);
  }
  return parseInt(text) || 0;
};

export default function WorkoutEditScreen() {
  const { id, duplicateFrom } = useLocalSearchParams<{ id?: string; duplicateFrom?: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const tintColor = useThemeColor({}, "tint");
  const borderColor = useThemeColor({ light: "#eee", dark: "#333" }, "icon");
  const textColor = useThemeColor({}, "text");

  const { data: profile } = useQuery({ queryKey: ["userProfile"], queryFn: getUserProfile });
  const ftp = profile?.ftp || 200;

  const [workout, setWorkout] = useState<Workout>(() => emptyWorkout(newWorkoutId));
  const [dirty, setDirty] = useState(false);

  const sourceId = id ?? duplicateFrom;

  const { data: loaded } = useQuery({
    queryKey: ["userWorkout", sourceId],
    queryFn: () => resolveWorkout(sourceId as string),
    enabled: Boolean(sourceId),
  });

  useEffect(() => {
    if (!loaded) return;
    setWorkout(
      duplicateFrom ? duplicateWorkout(loaded, currentUid(), newWorkoutId) : loaded
    );
  }, [loaded, duplicateFrom]);

  const intervals = useMemo(() => expandWorkout(workout), [workout]);
  const meta = useMemo(() => deriveMetadata(workout, ftp), [workout, ftp]);
  const validation = useMemo(() => validateWorkout(workout), [workout]);

  const apply = (next: Workout) => {
    setWorkout(next);
    setDirty(true);
  };

  const save = useMutation({
    mutationFn: () => saveUserWorkout(workout),
    onSuccess: (savedId) => {
      queryClient.invalidateQueries({ queryKey: ["userWorkouts"] });
      queryClient.invalidateQueries({ queryKey: ["userWorkout", savedId] });
      setDirty(false);
      router.back();
    },
    onError: () =>
      Alert.alert("Could not save", "Your changes are still here. Check your connection."),
  });

  const goBack = () => {
    if (!dirty) return router.back();
    Alert.alert("Discard changes?", "This workout has unsaved changes.", [
      { text: "Keep editing", style: "cancel" },
      { text: "Discard", style: "destructive", onPress: () => router.back() },
    ]);
  };

  const errorFor = (segmentId: string) =>
    validation.errors.find((error) => error.path === segmentId)?.message;

  return (
    <ThemedView style={[styles.container, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Pressable onPress={goBack} testID="back">
          <Ionicons name="chevron-back" size={28} color={textColor} />
        </Pressable>
        <TextInput
          testID="workout-name"
          style={[styles.nameInput, { color: textColor }]}
          value={workout.name}
          onChangeText={(name) => apply({ ...workout, name })}
        />
      </View>

      <WorkoutProfileChart intervals={intervals} ftp={ftp} height={100} width={320} />

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
        {workout.segments.map((segment, index) => {
          if (segment.kind !== "interval") return null;
          return (
            <IntervalRow
              key={segment.id}
              interval={segment.interval}
              error={errorFor(segment.id)}
              borderColor={borderColor}
              textColor={textColor}
              tintColor={tintColor}
              canMoveUp={index > 0}
              canMoveDown={index < workout.segments.length - 1}
              onMove={(direction) => apply(moveSegment(workout, segment.id, direction))}
              onChange={(patch) => apply(updateInterval(workout, segment.interval.id, patch))}
              onDelete={() => apply(removeInterval(workout, segment.interval.id))}
            />
          );
        })}

        <Pressable
          testID="add-interval"
          style={[styles.addButton, { borderColor: textColor }]}
          onPress={() => apply(addInterval(workout, newWorkoutId))}
        >
          <ThemedText type="subtitle">Add Interval</ThemedText>
        </Pressable>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
        <View style={styles.summary}>
          <Summary label="Total" value={formatDuration(meta.totalDurationSec)} />
          <Summary label="IF" value={meta.intensityFactor.toFixed(2)} />
          <Summary label="TSS" value={String(Math.round(meta.tss))} />
        </View>

        <Pressable
          testID="save-workout"
          disabled={!validation.ok || save.isPending}
          onPress={() => save.mutate()}
          style={[
            styles.saveButton,
            { backgroundColor: tintColor, opacity: validation.ok ? 1 : 0.4 },
          ]}
        >
          <ThemedText style={styles.saveText}>Save</ThemedText>
        </Pressable>
      </View>
    </ThemedView>
  );
}

function Summary({ label, value }: { label: string; value: string }) {
  return (
    <View>
      <ThemedText style={styles.summaryLabel}>{label}</ThemedText>
      <ThemedText type="defaultSemiBold">{value}</ThemedText>
    </View>
  );
}

interface RowProps {
  interval: RideInterval;
  error?: string;
  borderColor: string;
  textColor: string;
  tintColor: string;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMove: (direction: "up" | "down") => void;
  onChange: (patch: Partial<RideInterval>) => void;
  onDelete: () => void;
}

function IntervalRow({
  interval,
  error,
  borderColor,
  textColor,
  tintColor,
  canMoveUp,
  canMoveDown,
  onMove,
  onChange,
  onDelete,
}: RowProps) {
  return (
    <View style={styles.row} testID={`interval-row-${interval.id}`}>
      <View style={styles.reorder}>
        <Pressable onPress={() => onMove("up")} disabled={!canMoveUp} style={{ opacity: canMoveUp ? 1 : 0.2 }}>
          <Ionicons name="arrow-up" size={20} color={textColor} />
        </Pressable>
        <Pressable onPress={() => onMove("down")} disabled={!canMoveDown} style={{ opacity: canMoveDown ? 1 : 0.2 }}>
          <Ionicons name="arrow-down" size={20} color={textColor} />
        </Pressable>
      </View>

      <View style={styles.values}>
        <TextInput
          testID={`duration-${interval.id}`}
          style={[styles.valueInput, { color: textColor }]}
          value={formatTime(interval.duration)}
          onChangeText={(text) => onChange({ duration: parseTime(text) })}
          keyboardType="numbers-and-punctuation"
        />

        <View style={styles.powerRow}>
          <TextInput
            testID={`power-${interval.id}`}
            style={[styles.valueInput, { color: textColor }]}
            value={interval.powerValue.toString()}
            onChangeText={(text) => onChange({ powerValue: parseInt(text) || 0 })}
            keyboardType="numeric"
          />
          <Pressable
            onPress={() =>
              onChange({ powerType: interval.powerType === "watts" ? "percent" : "watts" })
            }
          >
            <ThemedText style={[styles.powerToggle, { color: tintColor }]}>
              {interval.powerType === "watts" ? "W" : "%"}
            </ThemedText>
          </Pressable>
        </View>

        <TextInput
          testID={`rpm-${interval.id}`}
          style={[styles.valueInput, { color: textColor }]}
          value={interval.targetRpm?.toString() ?? ""}
          placeholder="--"
          placeholderTextColor="#999"
          onChangeText={(text) =>
            onChange({ targetRpm: text === "" ? undefined : parseInt(text) || undefined })
          }
          keyboardType="numeric"
        />
      </View>

      <Pressable onPress={onDelete} style={[styles.deleteButton, { borderColor }]} testID={`delete-${interval.id}`}>
        <ThemedText>-</ThemedText>
      </Pressable>

      {error ? <ThemedText style={styles.error}>{error}</ThemedText> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  nameInput: { flex: 1, fontSize: 22, fontWeight: "600" },
  scroll: { flex: 1, marginTop: 12 },
  scrollContent: { paddingHorizontal: 24, paddingBottom: 40 },
  row: { marginBottom: 20, flexDirection: "row", alignItems: "center", flexWrap: "wrap" },
  reorder: { width: 30, alignItems: "center" },
  values: { flex: 1, flexDirection: "row", justifyContent: "space-around", alignItems: "center" },
  valueInput: { fontSize: 20, textAlign: "center", padding: 8, minWidth: 60 },
  powerRow: { flexDirection: "row", alignItems: "center" },
  powerToggle: { fontSize: 16, marginLeft: 2 },
  deleteButton: {
    width: 36,
    height: 36,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  error: { width: "100%", marginTop: 4, fontSize: 12, color: "#D63B4A" },
  addButton: {
    height: 56,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 8,
  },
  footer: { paddingHorizontal: 24, gap: 12 },
  summary: { flexDirection: "row", gap: 32 },
  summaryLabel: { fontSize: 12, opacity: 0.6 },
  saveButton: { height: 52, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  saveText: { color: "#000", fontWeight: "600" },
});
```

- [ ] **Step 6: Verify**

Run: `npx tsc --noEmit && npx jest`
Expected: no type errors; all suites pass.

- [ ] **Step 7: Commit**

```bash
git add workouts/edit.ts workouts/__tests__/edit-test.ts app/workout/edit.tsx
git commit -m "feat: add workout builder with live profile chart and validation"
```

---

## Task 14: Builder — repeat blocks and ramps

**Files:**
- Modify: `workouts/edit.ts` (append the block operations)
- Modify: `workouts/__tests__/edit-test.ts` (append the block tests)
- Modify: `app/workout/edit.tsx` (render blocks, selection, ramp toggle)

**Interfaces:**
- Consumes: everything from Task 13.
- Produces:
  - `addRepeat(workout, newId): Workout` — appends an empty block with `reps: 2`
  - `addIntervalToBlock(workout, blockId, newId): Workout`
  - `updateRepeat(workout, blockId, patch: { reps?: number }): Workout`
  - `removeSegment(workout, segmentId): Workout`
  - `moveChild(workout, blockId, intervalId, direction: "up" | "down"): Workout`
  - `DEFAULT_REPS` (2)

- [ ] **Step 1: Write the failing test**

Append to `workouts/__tests__/edit-test.ts`:

```ts
import {
  addIntervalToBlock,
  addRepeat,
  moveChild,
  removeSegment,
  updateRepeat,
} from "@/workouts/edit";
import { repeat } from "@/workouts/testing/helpers";

describe("addRepeat", () => {
  it("appends an empty block with two reps", () => {
    const result = addRepeat(workout([]), counter());
    const [only] = result.segments;
    if (only.kind !== "repeat") throw new Error("expected a repeat block");
    expect(only.reps).toBe(2);
    expect(only.children).toEqual([]);
  });
});

describe("addIntervalToBlock", () => {
  it("appends a child to the named block", () => {
    const withBlock = addRepeat(workout([]), counter());
    const blockId = withBlock.segments[0].id;
    const result = addIntervalToBlock(withBlock, blockId, counter());
    const [only] = result.segments;
    if (only.kind !== "repeat") throw new Error("expected a repeat block");
    expect(only.children).toHaveLength(1);
    expect(only.children[0].powerValue).toBe(65);
  });

  it("leaves other segments untouched", () => {
    const w = workout([seg("s0", ride(600, 50)), repeat("s1", 2, [])]);
    const result = addIntervalToBlock(w, "s1", counter());
    expect(result.segments[0]).toEqual(w.segments[0]);
  });

  it("is a no-op for an unknown block id", () => {
    const w = workout([repeat("s0", 2, [])]);
    expect(addIntervalToBlock(w, "missing", counter())).toEqual(w);
  });
});

describe("updateRepeat", () => {
  it("changes the rep count", () => {
    const w = workout([repeat("s0", 2, [ride(120, 100)])]);
    const block = updateRepeat(w, "s0", { reps: 5 }).segments[0];
    if (block.kind !== "repeat") throw new Error("expected a repeat block");
    expect(block.reps).toBe(5);
  });

  it("leaves children alone", () => {
    const w = workout([repeat("s0", 2, [ride(120, 100)])]);
    const block = updateRepeat(w, "s0", { reps: 5 }).segments[0];
    if (block.kind !== "repeat") throw new Error("expected a repeat block");
    expect(block.children).toHaveLength(1);
  });
});

describe("removeSegment", () => {
  it("drops a whole repeat block including its children", () => {
    const w = workout([seg("s0", ride(600, 50)), repeat("s1", 3, [ride(120, 100)])]);
    expect(removeSegment(w, "s1").segments.map((s) => s.id)).toEqual(["s0"]);
  });
});

describe("moveChild", () => {
  it("reorders within its own block", () => {
    const a = ride(120, 100);
    const b = ride(60, 50);
    const w = workout([repeat("s0", 2, [a, b])]);
    const block = moveChild(w, "s0", b.id, "up").segments[0];
    if (block.kind !== "repeat") throw new Error("expected a repeat block");
    expect(block.children.map((c) => c.id)).toEqual([b.id, a.id]);
  });

  it("is a no-op at the block's edge", () => {
    const a = ride(120, 100);
    const b = ride(60, 50);
    const w = workout([repeat("s0", 2, [a, b])]);
    const block = moveChild(w, "s0", a.id, "up").segments[0];
    if (block.kind !== "repeat") throw new Error("expected a repeat block");
    expect(block.children.map((c) => c.id)).toEqual([a.id, b.id]);
  });

  it("never moves a child out of its block", () => {
    const a = ride(120, 100);
    const w = workout([seg("s0", ride(600, 50)), repeat("s1", 2, [a])]);
    const result = moveChild(w, "s1", a.id, "up");
    expect(result.segments.map((s) => s.id)).toEqual(["s0", "s1"]);
  });
});

describe("updateInterval on a ramp", () => {
  it("sets powerEndValue", () => {
    const target = ride(600, 45);
    const result = updateInterval(workout([seg("s0", target)]), target.id, {
      powerEndValue: 75,
    });
    const [only] = result.segments;
    if (only.kind !== "interval") throw new Error("expected an interval segment");
    expect(only.interval.powerEndValue).toBe(75);
  });

  it("clears powerEndValue back to a constant interval", () => {
    const target = ride(600, 45, 75);
    const result = updateInterval(workout([seg("s0", target)]), target.id, {
      powerEndValue: undefined,
    });
    const [only] = result.segments;
    if (only.kind !== "interval") throw new Error("expected an interval segment");
    expect(only.interval.powerEndValue).toBeUndefined();
  });

  it("patches a child inside a repeat block", () => {
    const child = ride(120, 100);
    const result = updateInterval(workout([repeat("s0", 3, [child])]), child.id, {
      powerValue: 110,
    });
    const block = result.segments[0];
    if (block.kind !== "repeat") throw new Error("expected a repeat block");
    expect(block.children[0].powerValue).toBe(110);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest workouts/__tests__/edit-test.ts`
Expected: FAIL — `addRepeat` is not exported from `@/workouts/edit`.

- [ ] **Step 3: Append the block operations**

Add to `workouts/edit.ts`:

```ts
export const DEFAULT_REPS = 2;

export function addRepeat(workout: Workout, newId: () => string): Workout {
  const segment: WorkoutSegment = {
    kind: "repeat",
    id: newId(),
    reps: DEFAULT_REPS,
    children: [],
  };

  return { ...workout, segments: [...workout.segments, segment] };
}

export function addIntervalToBlock(
  workout: Workout,
  blockId: string,
  newId: () => string
): Workout {
  return {
    ...workout,
    segments: workout.segments.map((segment) =>
      segment.kind === "repeat" && segment.id === blockId
        ? { ...segment, children: [...segment.children, newInterval(newId)] }
        : segment
    ),
  };
}

export function updateRepeat(
  workout: Workout,
  blockId: string,
  patch: { reps?: number }
): Workout {
  return {
    ...workout,
    segments: workout.segments.map((segment) =>
      segment.kind === "repeat" && segment.id === blockId
        ? { ...segment, ...patch }
        : segment
    ),
  };
}

export function removeSegment(workout: Workout, segmentId: string): Workout {
  return {
    ...workout,
    segments: workout.segments.filter((segment) => segment.id !== segmentId),
  };
}

/** Reorder a child inside its own block. Children never cross a block boundary. */
export function moveChild(
  workout: Workout,
  blockId: string,
  intervalId: string,
  direction: "up" | "down"
): Workout {
  return {
    ...workout,
    segments: workout.segments.map((segment) => {
      if (segment.kind !== "repeat" || segment.id !== blockId) return segment;

      const index = segment.children.findIndex((child) => child.id === intervalId);
      const target = direction === "up" ? index - 1 : index + 1;

      if (index === -1 || target < 0 || target >= segment.children.length) return segment;

      const children = [...segment.children];
      [children[index], children[target]] = [children[target], children[index]];

      return { ...segment, children };
    }),
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest workouts/__tests__/edit-test.ts`
Expected: PASS — 26 tests.

- [ ] **Step 5: Render blocks in the builder**

In `app/workout/edit.tsx`, add the imports:

```tsx
import {
  addIntervalToBlock,
  addRepeat,
  moveChild,
  removeSegment,
  updateRepeat,
} from "@/workouts/edit";
```

Add selection state below `const [dirty, setDirty] = useState(false);`:

```tsx
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
```

Replace the `workout.segments.map(...)` body in the `ScrollView` with:

```tsx
        {workout.segments.map((segment, index) => {
          const canMoveUp = index > 0;
          const canMoveDown = index < workout.segments.length - 1;

          if (segment.kind === "interval") {
            return (
              <IntervalRow
                key={segment.id}
                interval={segment.interval}
                error={errorFor(segment.id)}
                borderColor={borderColor}
                textColor={textColor}
                tintColor={tintColor}
                canMoveUp={canMoveUp}
                canMoveDown={canMoveDown}
                onMove={(direction) => apply(moveSegment(workout, segment.id, direction))}
                onChange={(patch) => apply(updateInterval(workout, segment.interval.id, patch))}
                onDelete={() => apply(removeInterval(workout, segment.interval.id))}
              />
            );
          }

          const selected = selectedBlockId === segment.id;
          const blockSec = segment.children.reduce((acc, c) => acc + c.duration, 0);

          return (
            <View
              key={segment.id}
              testID={`repeat-block-${segment.id}`}
              style={[styles.block, { borderColor: selected ? tintColor : borderColor }]}
            >
              <Pressable
                testID={`repeat-header-${segment.id}`}
                onPress={() => setSelectedBlockId(selected ? null : segment.id)}
                style={styles.blockHeader}
              >
                <View style={styles.reorder}>
                  <Pressable onPress={() => apply(moveSegment(workout, segment.id, "up"))} disabled={!canMoveUp} style={{ opacity: canMoveUp ? 1 : 0.2 }}>
                    <Ionicons name="arrow-up" size={20} color={textColor} />
                  </Pressable>
                  <Pressable onPress={() => apply(moveSegment(workout, segment.id, "down"))} disabled={!canMoveDown} style={{ opacity: canMoveDown ? 1 : 0.2 }}>
                    <Ionicons name="arrow-down" size={20} color={textColor} />
                  </Pressable>
                </View>

                <TextInput
                  testID={`reps-${segment.id}`}
                  style={[styles.repsInput, { color: textColor }]}
                  value={segment.reps.toString()}
                  onChangeText={(text) =>
                    apply(updateRepeat(workout, segment.id, { reps: parseInt(text) || 0 }))
                  }
                  keyboardType="numeric"
                />
                <ThemedText style={styles.blockSummary}>
                  {`× · ${formatDuration(blockSec * segment.reps)}`}
                </ThemedText>

                <Pressable
                  onPress={() => apply(removeSegment(workout, segment.id))}
                  style={[styles.deleteButton, { borderColor }]}
                  testID={`delete-block-${segment.id}`}
                >
                  <ThemedText>-</ThemedText>
                </Pressable>
              </Pressable>

              {errorFor(segment.id) ? (
                <ThemedText style={styles.error}>{errorFor(segment.id)}</ThemedText>
              ) : null}

              {selected
                ? segment.children.map((child, childIndex) => (
                    <IntervalRow
                      key={child.id}
                      interval={child}
                      borderColor={borderColor}
                      textColor={textColor}
                      tintColor={tintColor}
                      canMoveUp={childIndex > 0}
                      canMoveDown={childIndex < segment.children.length - 1}
                      onMove={(direction) => apply(moveChild(workout, segment.id, child.id, direction))}
                      onChange={(patch) => apply(updateInterval(workout, child.id, patch))}
                      onDelete={() => apply(removeInterval(workout, child.id))}
                    />
                  ))
                : null}
            </View>
          );
        })}
```

Replace the single "Add Interval" button with the two-button row. "Add Interval" targets the selected block when there is one, and the top level otherwise:

```tsx
        <View style={styles.addRow}>
          <Pressable
            testID="add-interval"
            style={[styles.addButton, { borderColor: textColor }]}
            onPress={() =>
              apply(
                selectedBlockId
                  ? addIntervalToBlock(workout, selectedBlockId, newWorkoutId)
                  : addInterval(workout, newWorkoutId)
              )
            }
          >
            <ThemedText type="subtitle">
              {selectedBlockId ? "Add to Repeat" : "Add Interval"}
            </ThemedText>
          </Pressable>

          <Pressable
            testID="add-repeat"
            style={[styles.addButton, { borderColor: textColor }]}
            onPress={() => {
              const next = addRepeat(workout, newWorkoutId);
              apply(next);
              setSelectedBlockId(next.segments[next.segments.length - 1].id);
            }}
          >
            <ThemedText type="subtitle">Add Repeat</ThemedText>
          </Pressable>
        </View>
```

Add the ramp control to `IntervalRow`, after the existing `powerRow` `View`:

```tsx
        <Pressable
          testID={`ramp-toggle-${interval.id}`}
          onPress={() =>
            onChange({
              powerEndValue:
                interval.powerEndValue === undefined ? interval.powerValue : undefined,
            })
          }
        >
          <ThemedText style={[styles.powerToggle, { color: tintColor }]}>
            {interval.powerEndValue === undefined ? "→" : "×"}
          </ThemedText>
        </Pressable>

        {interval.powerEndValue !== undefined ? (
          <TextInput
            testID={`power-end-${interval.id}`}
            style={[styles.valueInput, { color: textColor }]}
            value={interval.powerEndValue.toString()}
            onChangeText={(text) => onChange({ powerEndValue: parseInt(text) || 0 })}
            keyboardType="numeric"
          />
        ) : null}
```

Add the new styles to the `StyleSheet.create` call:

```tsx
  block: { borderWidth: 1, borderRadius: 14, padding: 12, marginBottom: 20 },
  blockHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  repsInput: { fontSize: 20, padding: 8, minWidth: 44, textAlign: "center" },
  blockSummary: { flex: 1, fontSize: 14, opacity: 0.7 },
  addRow: { flexDirection: "row", gap: 12 },
```

and change `addButton` to `{ flex: 1, height: 56, borderRadius: 16, borderWidth: 1, alignItems: "center", justifyContent: "center", marginTop: 8 }`.

- [ ] **Step 6: Verify**

Run: `npx tsc --noEmit && npx jest`
Expected: no type errors; all suites pass.

- [ ] **Step 7: Commit**

```bash
git add workouts/edit.ts workouts/__tests__/edit-test.ts app/workout/edit.tsx
git commit -m "feat: author repeat blocks and ramps in the workout builder"
```

---

## Task 15: Start Ride handoff

**Files:**
- Create: `workouts/handoff.ts`
- Modify: `app/ride.tsx` (read the `workoutId` param, pass the intervals to `useRideSession`)
- Test: `workouts/__tests__/handoff-test.ts`

**Interfaces:**
- Consumes: `expandWorkout`, `resolveWatts` (Task 2); `resolveWorkout` (Task 12).
- Produces: `loadRideIntervals(workoutId: string): Promise<RideInterval[] | null>`, `flattenRampsToMean(intervals: RideInterval[]): RideInterval[]`.

This is the entire contract with the gamification layer: a flat `RideInterval[]`. The gamification layer has already landed — `hooks/useRideSession.ts` exposes `useRideSession(lastTick, intervals = DEFAULT_WORKOUT)` and resolves FTP internally, so this task only has to pass the loaded intervals into that existing parameter. `game/defaultWorkout.ts` describes itself as the plan a ride falls back to "until the Build screen hands one over"; this task is that handover.

**Ramps resolve to their mean here.** The gamification `Landmark` carries a single scalar `targetWatts`, and a ramp has no single value. Mean is right for warmups and cooldowns, which the crack detector never evaluates. It understates a ramp test — a known gap, recorded in the spec's Open Decisions.

- [ ] **Step 1: Write the failing test**

Create `workouts/__tests__/handoff-test.ts`:

```ts
import { flattenRampsToMean, loadRideIntervals } from "@/workouts/handoff";
import { ride, seg, workout } from "@/workouts/testing/helpers";

const mockResolveWorkout = jest.fn();

jest.mock("@/workouts/resolve", () => ({
  resolveWorkout: (id: string) => mockResolveWorkout(id),
}));

beforeEach(() => {
  jest.clearAllMocks();
});

describe("flattenRampsToMean", () => {
  it("replaces a ramp with its mean target", () => {
    const [flat] = flattenRampsToMean([ride(600, 40, 80)]);
    expect(flat.powerValue).toBe(60);
    expect(flat.powerEndValue).toBeUndefined();
  });

  it("rounds a fractional mean", () => {
    const [flat] = flattenRampsToMean([ride(600, 45, 80)]);
    expect(flat.powerValue).toBe(63);
  });

  it("leaves a constant interval untouched", () => {
    const constant = ride(600, 70);
    expect(flattenRampsToMean([constant])).toEqual([constant]);
  });

  it("preserves duration and power type", () => {
    const [flat] = flattenRampsToMean([ride(600, 40, 80)]);
    expect(flat.duration).toBe(600);
    expect(flat.powerType).toBe("percent");
  });
});

describe("loadRideIntervals", () => {
  it("expands the workout and flattens its ramps", async () => {
    mockResolveWorkout.mockResolvedValue(
      workout([seg("s0", ride(600, 40, 80)), seg("s1", ride(300, 90))])
    );
    const intervals = await loadRideIntervals("catalog:antelope");
    expect(intervals?.map((i) => i.powerValue)).toEqual([60, 90]);
  });

  it("returns null for an unknown workout", async () => {
    mockResolveWorkout.mockResolvedValue(null);
    expect(await loadRideIntervals("gone")).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest workouts/__tests__/handoff-test.ts`
Expected: FAIL — "Cannot find module '@/workouts/handoff'".

- [ ] **Step 3: Write the handoff**

Create `workouts/handoff.ts`:

```ts
import { expandWorkout } from "@/workouts/expand";
import { resolveWorkout } from "@/workouts/resolve";
import type { RideInterval } from "@/workouts/types";

/**
 * Collapse each ramp to its mean target.
 *
 * The gamification layer's `Landmark` carries a single scalar `targetWatts`,
 * and a ramp has no single value. Mean is correct for warmups and cooldowns —
 * the only landmarks the crack detector skips anyway. It understates a ramp
 * test; subdividing instead was rejected because `detectEffortSets()` would
 * then see a run of bogus reps.
 */
export function flattenRampsToMean(intervals: RideInterval[]): RideInterval[] {
  return intervals.map((interval) => {
    if (interval.powerEndValue === undefined) return interval;

    const { powerEndValue, ...rest } = interval;

    return {
      ...rest,
      powerValue: Math.round((interval.powerValue + powerEndValue) / 2),
    };
  });
}

/** The whole contract with the gamification layer: a flat interval list. */
export async function loadRideIntervals(
  workoutId: string
): Promise<RideInterval[] | null> {
  const workout = await resolveWorkout(workoutId);
  if (!workout) return null;

  return flattenRampsToMean(expandWorkout(workout));
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest workouts/__tests__/handoff-test.ts`
Expected: PASS — 6 tests.

- [ ] **Step 5: Feed the workout into the ride session**

`app/ride.tsx` uses single quotes — match it.

Add these imports alongside the existing ones:

```tsx
import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { loadRideIntervals } from '@/workouts/handoff';
```

(`useRouter` is already imported from `expo-router`; add `useLocalSearchParams` to that same import rather than duplicating the line.)

Inside `RideScreen`, above the existing `const session = useRideSession(lastTick);`, add:

```tsx
  const { workoutId } = useLocalSearchParams<{ workoutId?: string }>();

  const { data: loadedIntervals } = useQuery({
    queryKey: ['rideIntervals', workoutId],
    queryFn: () => loadRideIntervals(workoutId as string),
    enabled: Boolean(workoutId),
  });
```

and change that call to:

```tsx
  const session = useRideSession(lastTick, loadedIntervals ?? undefined);
```

Passing `undefined` — not `null` or `[]` — is what preserves `DEFAULT_WORKOUT` as the fallback for a ride started without a `workoutId` (the Just Ride path) and while the query is still loading. Do not change `useRideSession`; its `intervals` parameter already exists for exactly this.

- [ ] **Step 6: Verify the whole feature**

Run: `npx tsc --noEmit && npx jest && npx expo lint`
Expected: no type errors, all suites pass, no new lint errors.

- [ ] **Step 7: Commit**

```bash
git add workouts/handoff.ts workouts/__tests__/handoff-test.ts app/ride.tsx
git commit -m "feat: hand a flat interval list to the ride screen"
```

---

## Task 16: Surface the FTP ramp test as a generated workout

**Files:**
- Modify: `workouts/types.ts` (add `mode`), `workouts/validate.ts`, `workouts/catalog.ts`, `workouts/resolve.ts`, `components/WorkoutCard.tsx`, `app/workout/[id].tsx`
- Test: extend `workouts/__tests__/validate-test.ts`, `workouts/__tests__/catalog-test.ts`, `workouts/__tests__/resolve-test.ts`

**Interfaces:**
- Consumes: `ftpRampWorkout` from `@/workouts/ftpRampWorkout`; `FTP_RAMP_WORKOUT_ID` from `@/game/ftpRamp`.
- Produces: `Workout.mode?: "ftpRamp"`; `isGeneratedWorkout(workout): boolean` from `@/workouts/types`.

**Why this task exists.** `workouts/ftpRampWorkout.ts` already exists on `main` and has **no consumers** — it is catalog-shaped (`id`, `name`, `description`, `source: "catalog"`) but carries `mode: "ftpRamp"` instead of `segments`, and its own docstring says the Library is what should deep-link to it. `app/ride.tsx` already reads a `mode` param and branches on `isFtpRamp`, and `game/ftpRamp.ts` already builds the intervals from a seed FTP at ride time. This task connects the two ends.

**The concept it introduces:** a **generated workout** — one whose intervals do not exist until ride time, so it has no `segments`, no profile chart, and no derived metadata. Everything that walks segments must branch on it.

- [ ] **Step 1: Write the failing tests**

Add to `workouts/__tests__/validate-test.ts`:

```ts
  it("accepts a generated workout with no segments", () => {
    const generated = workout([], { name: "FTP Ramp Test", mode: "ftpRamp", source: "catalog" });
    expect(validateWorkout(generated)).toEqual({ ok: true, errors: [] });
  });

  it("still requires a name on a generated workout", () => {
    const generated = workout([], { name: "", mode: "ftpRamp", source: "catalog" });
    expect(validateWorkout(generated).errors.map((e) => e.message)).toContain("Name is required");
  });

  it("still rejects an authored workout with no segments", () => {
    expect(codes(workout([]))).toContain("Workout needs at least one interval");
  });
```

Add to `workouts/__tests__/catalog-test.ts`, inside `describe("loadCatalog")`:

```ts
  it("includes the FTP ramp test", async () => {
    const ramp = (await loadCatalog()).find((w) => w.mode === "ftpRamp");
    expect(ramp?.name).toBe("FTP Ramp Test");
    expect(ramp?.segments).toEqual([]);
  });

  it("leaves every authored workout ungenerated", async () => {
    const authored = (await loadCatalog()).filter((w) => w.mode === undefined);
    expect(authored).toHaveLength(12);
  });
```

Add to `workouts/__tests__/resolve-test.ts`:

```ts
  it("resolves the FTP ramp by its own unprefixed id without touching Firestore", async () => {
    const ramp = await resolveWorkout("ftp-ramp");
    expect(ramp?.mode).toBe("ftpRamp");
    expect(mockGetUserWorkout).not.toHaveBeenCalled();
  });
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx jest workouts/__tests__/validate-test.ts workouts/__tests__/catalog-test.ts workouts/__tests__/resolve-test.ts`
Expected: FAIL — `mode` is not a property of `Workout`, the ramp is absent from the catalog, and `resolveWorkout("ftp-ramp")` falls through to Firestore.

- [ ] **Step 3: Add `mode` to the type**

In `workouts/types.ts`, add to `Workout`:

```ts
  /**
   * Set when the workout's intervals are generated at ride time rather than
   * authored. A generated workout has no `segments`, no profile, and no
   * derived metadata — the ride screen builds its intervals from the rider's
   * own numbers when the ride starts.
   */
  mode?: "ftpRamp";
```

and export the predicate every consumer branches on:

```ts
export const isGeneratedWorkout = (workout: Workout): boolean =>
  workout.mode !== undefined;
```

- [ ] **Step 4: Skip structural validation for generated workouts**

In `workouts/validate.ts`, after the name rules and before the segment loop, return early:

```ts
  // A generated workout has no segments by design; only the name rule applies.
  if (isGeneratedWorkout(workout)) {
    return { ok: errors.length === 0, errors };
  }
```

Import `isGeneratedWorkout` from `@/workouts/types`. Leave every other rule untouched — an *authored* workout with no segments must still be rejected.

- [ ] **Step 5: Put the ramp in the catalog**

In `workouts/catalog.ts`, import it and append it to the loaded list:

```ts
import { ftpRampWorkout } from "@/workouts/ftpRampWorkout";

const GENERATED_WORKOUTS: Workout[] = [{ ...ftpRampWorkout, segments: [] }];
```

and return `[...loadAuthored(AUTHORED_WORKOUTS), ...GENERATED_WORKOUTS]` from `loadCatalog()`.

The spread adds the empty `segments` the `Workout` type requires without editing `ftpRampWorkout.ts`, which another feature owns.

- [ ] **Step 6: Resolve it by id**

`ftpRampWorkout.id` is `"ftp-ramp"` — deliberately *not* `catalog:`-prefixed, because `game/ftpRamp.ts` uses that id for ride outcomes. Rather than special-casing the prefix, make `resolveWorkout` search the catalog by exact id first and fall through to Firestore only on a miss. In `workouts/resolve.ts`:

```ts
export async function resolveWorkout(id: string): Promise<Workout | null> {
  const catalog = await loadCatalog();
  const found = catalog.find((workout) => workout.id === id);
  if (found) return found;

  return isCatalogId(id) ? null : getUserWorkout(id);
}
```

This is more robust than prefix-matching: any catalog id resolves from the catalog whatever it looks like, and a `catalog:`-prefixed id that is missing still returns `null` rather than querying Firestore for it.

- [ ] **Step 7: Render it without a chart**

In `components/WorkoutCard.tsx`, return early for a generated workout — description in place of the derived stats row, and no `WorkoutProfileChart`:

```tsx
  if (isGeneratedWorkout(workout)) {
    return (
      <Pressable
        onPress={onPress}
        testID={`workout-card-${workout.id}`}
        style={({ pressed }) => [styles.card, { borderColor, opacity: pressed ? 0.7 : 1 }]}
      >
        <ThemedText type="defaultSemiBold" style={styles.name}>
          {workout.name}
        </ThemedText>
        <ThemedText style={styles.stat}>{workout.description}</ThemedText>
      </Pressable>
    );
  }
```

placed before the `deriveMetadata`/`expandWorkout` memos are used — keep the hooks themselves above the early return so hook order stays stable.

In `app/workout/[id].tsx`, do the same for the body (description, no chart, no stats row, no segment list) and route Start Ride by mode:

```tsx
          onPress={() =>
            router.push(
              isGeneratedWorkout(workout)
                ? { pathname: "/ride", params: { mode: workout.mode as string } }
                : { pathname: "/ride", params: { workoutId: workout.id } }
            )
          }
```

`app/ride.tsx` already reads the `mode` param and branches on `isFtpRamp`; do not change it.

Catalog workouts are read-only, so the ramp shows **Start Ride** only — no Duplicate & Edit, since there is nothing to edit.

**`mode` deliberately does not persist, and must not be made to.** Two existing functions drop it, and both are correct:

- `saveUserWorkout` (`services/workouts.ts`) writes an explicit field whitelist. Do **not** add `mode` to it.
- `duplicateWorkout` (`workouts/duplicate.ts`) returns an explicit field-by-field literal. Do **not** add `mode` to it.

A generated workout only ever exists as a bundled catalog entry: it is never duplicated (no Duplicate & Edit), never edited, and never saved. If you find yourself needing `mode` to survive a save, something upstream has gone wrong — stop and report it rather than widening the whitelist.

- [ ] **Step 8: Verify**

Run: `npm test && npm run typecheck`
Expected: all suites pass, no type errors.

- [ ] **Step 9: Commit**

Stage only the files this task touched — other sessions share this checkout and may have
unrelated uncommitted work in `app/`:

```bash
git add workouts/types.ts workouts/validate.ts workouts/catalog.ts workouts/resolve.ts \
        workouts/__tests__ components/WorkoutCard.tsx app/workout/
git commit -m "feat: surface the FTP ramp test as a generated workout"
```

---

## Manual verification

Automated tests cover the logic; these are the things only a running app shows.

- [ ] Open the app, tap the **Workouts** tab. The Library lists twelve workouts, each with a profile chart, duration, type, and TSS.
- [ ] Tap each of the six type chips. Every one returns at least two workouts.
- [ ] Tap a duration chip. The list narrows and the chips combine with the type filter.
- [ ] Open **Antelope**. The detail chart shows a long warmup ramp, two tall sweet-spot blocks, and a short cooldown.
- [ ] Tap **Duplicate & Edit**, change the name, hit **Save**. It appears under **My Workouts**; the original in the Library is unchanged.
- [ ] Reopen the copy. The repeat block is still a block — the two children are grouped, not eight loose rows.
- [ ] In the builder, tap **Add Repeat**, then **Add to Repeat** twice, set reps to 4. The chart shows eight blocks and the footer TSS rises.
- [ ] Tap the **→** on an interval, set an end power. The chart shows that block sloping.
- [ ] Clear the workout name. **Save** greys out; the name error shows.
- [ ] Press back with unsaved changes. The discard prompt appears.
- [ ] Turn off networking, force-quit, reopen. My Workouts still lists the saved workout from cache.
- [ ] Tap **Start Ride**. The ride screen opens and its stage follows the chosen workout, not `DEFAULT_WORKOUT`.
- [ ] Start a ride without a workout (the Just Ride path). It still falls back to `DEFAULT_WORKOUT`.
- [ ] The Library lists **FTP Ramp Test** with its description and no profile chart. Its detail screen offers Start Ride only, and starting it runs the ramp — not a twelve-workout catalog entry.

---

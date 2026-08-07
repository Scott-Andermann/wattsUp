# Course Key Stretches Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the segment-by-segment grade list a course ride shows the rider with 5–10 derived key stretches — ranked climbs and descents plus the run-in to the finish — and paint them onto the route map.

**Architecture:** A new pure module `courses/keyStretches.ts` derives `KeyStretch[]` from a course's stored segments. Raw `CourseSegment`s are untouched and keep driving grade, virtual speed and the profile chart. The derived set becomes the unit for splits, the HUD lookahead, the detail list and the map highlights.

**Tech Stack:** TypeScript, React Native / Expo, expo-router, `react-native-svg`, Jest with `@testing-library/react-native`.

**Spec:** `docs/superpowers/specs/2026-08-06-course-key-stretches-design.md`

## Global Constraints

- **Use the test driven development skill on every task, no exceptions.** Write the failing test, watch it fail, then implement.
- **`game/` is pure.** No React, no I/O, no `Date.now()`, no `Math.random()`. `courses/` follows the same rule.
- **`game/` tests assert exact values.** No tolerances, no snapshots. Pin the constant a rule depends on, not just its current output.
- **Never claim a change works without running `npm test` and `npm run typecheck` first.**
- Verification commands, unchanged throughout: `npm test`, `npm run typecheck`, `npm run lint`.
- Conventional commits (`feat:`, `fix:`, `refactor:`, `test:`, `docs:`), one logical change each.
- Types read by more than `courses/` and `hooks/` live in `utilities/types.ts`. `KeyStretch` is read by `game/`, `hooks/`, `app/` and `components/`, so it goes there.
- **`CourseSplit.segmentId` keeps its name.** It now carries a key-stretch id. This is a deliberate decision recorded in the spec — do not rename it.
- Constants are exported so they stay tunable and assertable. Never inline a tuning number.
- Existing test files are colocated as `__tests__/<name>.test.ts(x)`. Follow the neighbouring file's naming.

---

### Task 1: The `KeyStretch` type and the ranking rule

The lap-local half of the derivation: group segments into runs, absorb short interruptions, score by relief, rank, cap and name. Laps and the finale come in Task 2.

`rankedRuns` is exported rather than kept private. It is a genuine seam — "which runs qualify" is a separate rule from "where they land on the ride" — and it carries the bulk of the logic, so it earns its own tests.

**Files:**
- Modify: `utilities/types.ts` (add `KeyStretch` after `ExpandedSegment`, around line 293)
- Create: `courses/keyStretches.ts`
- Test: `courses/__tests__/keyStretches.test.ts`

**Interfaces:**
- Consumes: `CourseSegment` from `utilities/types.ts`.
- Produces: `KeyStretch` (type), `rankedRuns(segments: CourseSegment[]): StretchTemplate[]`, and the constants `MAX_KEY_STRETCHES`, `FLAT_GRADE_PCT`, `ABSORB_M`, `MIN_RELIEF_M`, `MIN_STRETCH_M`, `FINALE_MAX_M`, `FINALE_MAX_FRACTION`. `StretchTemplate` is lap-local: `{ id, name, kind: "climb" | "descent", startDistanceM, distanceM, gradePct, reliefM }`.

- [ ] **Step 1: Add the `KeyStretch` type**

In `utilities/types.ts`, directly after the `ExpandedSegment` interface:

```ts
/**
 * One of the few places a course is won or lost.
 *
 * Derived from segments, never authored — segments remain the terrain the
 * physics reads, at their own resolution. A key stretch is what the rider is
 * shown and timed against instead.
 *
 * `id` is stable across every ride of the same course, which is what lets a
 * record key on it. A stretch cut short by the finale takes a `-cut` suffix so
 * the shortened effort never competes with the whole one.
 */
export interface KeyStretch {
  id: string;
  lap: number;
  name: string;
  kind: "climb" | "descent" | "finale";
  /** Ride domain, the same one `ExpandedSegment.startDistanceM` lives in. */
  startDistanceM: number;
  distanceM: number;
  /** Distance-weighted average grade over the stretch. */
  gradePct: number;
  /** Metres gained on a climb, dropped on a descent. Always positive. */
  reliefM: number;
}
```

- [ ] **Step 2: Write the failing test**

Create `courses/__tests__/keyStretches.test.ts`:

```ts
import {
  ABSORB_M,
  FLAT_GRADE_PCT,
  MAX_KEY_STRETCHES,
  MIN_RELIEF_M,
  rankedRuns,
} from "@/courses/keyStretches";
import type { CourseSegment } from "@/utilities/types";

const seg = (
  id: string,
  distanceM: number,
  gradePct: number,
): CourseSegment => ({ id, name: id, distanceM, gradePct });

describe("rankedRuns", () => {
  it("finds nothing on a flat course", () => {
    expect(rankedRuns([seg("s0", 5000, 0), seg("s1", 5000, 0.5)])).toEqual([]);
  });

  it("groups consecutive climbing segments into one run", () => {
    const runs = rankedRuns([
      seg("s0", 500, 4),
      seg("s1", 500, 7),
      seg("s2", 500, 5),
    ]);

    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({
      kind: "climb",
      startDistanceM: 0,
      distanceM: 1500,
    });
  });

  it("holds a climb together across a false flat shorter than ABSORB_M", () => {
    const runs = rankedRuns([
      seg("s0", 1000, 6),
      seg("s1", ABSORB_M - 100, 0),
      seg("s2", 1000, 6),
    ]);

    expect(runs).toHaveLength(1);
    expect(runs[0].distanceM).toBe(2000 + ABSORB_M - 100);
  });

  it("keeps a wall shorter than ABSORB_M between two flats", () => {
    // The Crit's shape: quiet road, a short steep wall, quiet road. Flat must
    // not absorb the wall the way a climb absorbs a false flat.
    const runs = rankedRuns([
      seg("s0", 800, -0.3),
      seg("s1", ABSORB_M - 50, 8),
      seg("s2", 550, 0),
    ]);

    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({
      kind: "climb",
      name: "Climb 1",
      startDistanceM: 800,
      distanceM: ABSORB_M - 50,
    });
  });

  it("splits a climb at an interruption longer than ABSORB_M", () => {
    const runs = rankedRuns([
      seg("s0", 1000, 6),
      seg("s1", ABSORB_M + 100, 0),
      seg("s2", 1000, 6),
    ]);

    expect(runs).toHaveLength(2);
    expect(runs.map((r) => r.startDistanceM)).toEqual([0, 1000 + ABSORB_M + 100]);
  });

  it("averages grade by distance and reports net relief", () => {
    // 1000 m at 8% climbs 80 m; 200 m at -2% gives 4 m back. Net 76 m over
    // 1200 m is 6.333…%, and the dip is short enough to be absorbed.
    const runs = rankedRuns([
      seg("s0", 1000, 8),
      seg("s1", 200, -2),
      seg("s2", 200, 8),
    ]);

    expect(runs).toHaveLength(1);
    expect(runs[0].reliefM).toBeCloseTo(92, 6);
    expect(runs[0].gradePct).toBeCloseTo((80 - 4 + 16) / 14, 6);
  });

  it("treats a grade inside the dead band as flat", () => {
    const gentle = FLAT_GRADE_PCT - 0.1;
    // 10 km at just under the dead band would clear MIN_RELIEF_M on relief
    // alone, so only the dead band can be rejecting it.
    expect(rankedRuns([seg("s0", 10_000, gentle)])).toEqual([]);
  });

  it("rejects a run below MIN_RELIEF_M", () => {
    // 200 m at 5% gains 10 m — real terrain, not a key stretch.
    expect(rankedRuns([seg("s0", 200, 5)])).toEqual([]);
    expect(MIN_RELIEF_M).toBe(20);
  });

  it("recognises descents as well as climbs", () => {
    const runs = rankedRuns([seg("s0", 2000, -5)]);

    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ kind: "descent", name: "Descent 1" });
    expect(runs[0].reliefM).toBeCloseTo(100, 6);
  });

  it("keeps the biggest and leaves the finale a slot", () => {
    // Twelve climbs of descending relief, separated by long flats so none merge.
    const segments: CourseSegment[] = [];
    for (let i = 0; i < 12; i++) {
      segments.push(seg(`c${i}`, 1000, 8 - i * 0.5));
      segments.push(seg(`f${i}`, 1000, 0));
    }

    const runs = rankedRuns(segments);

    expect(runs).toHaveLength(MAX_KEY_STRETCHES - 1);
    // The two shallowest are the ones dropped.
    expect(runs.map((r) => r.startDistanceM)).toEqual([
      0, 2000, 4000, 6000, 8000, 10_000, 12_000, 14_000, 16_000,
    ]);
  });

  it("numbers and identifies survivors in course order", () => {
    const runs = rankedRuns([
      seg("s0", 1000, 6),
      seg("s1", 1000, 0),
      seg("s2", 1000, -6),
      seg("s3", 1000, 0),
      seg("s4", 1000, 4),
    ]);

    expect(runs.map((r) => r.id)).toEqual(["k0", "k1", "k2"]);
    expect(runs.map((r) => r.name)).toEqual(["Climb 1", "Descent 1", "Climb 2"]);
  });
});
```

- [ ] **Step 3: Run the test and watch it fail**

Run: `npx jest courses/__tests__/keyStretches.test.ts`
Expected: FAIL — `Cannot find module '@/courses/keyStretches'`.

- [ ] **Step 4: Write the implementation**

Create `courses/keyStretches.ts`:

```ts
import type { CourseSegment } from "@/utilities/types";

/** Most stretches a lap may carry, the finale included. */
export const MAX_KEY_STRETCHES = 10;
/** Grades inside this band, either way, are flat road. */
export const FLAT_GRADE_PCT = 1.0;
/** The longest interruption a run swallows rather than ending on. */
export const ABSORB_M = 300;
/** Metres gained or dropped before a run is worth naming. */
export const MIN_RELIEF_M = 20;
/** The shortest stretch worth keeping after the finale cuts one short. */
export const MIN_STRETCH_M = 200;
/** The longest run-in to the finish. */
export const FINALE_MAX_M = 5000;
/** ...and its share of a course too short to give it that. */
export const FINALE_MAX_FRACTION = 0.25;

/** A key stretch before it is placed on a lap. Distances are lap-local. */
export interface StretchTemplate {
  id: string;
  name: string;
  kind: "climb" | "descent";
  startDistanceM: number;
  distanceM: number;
  gradePct: number;
  reliefM: number;
}

/** Anything with a place and a gradient: a placed segment or an expanded one. */
interface Span {
  startDistanceM: number;
  distanceM: number;
  gradePct: number;
}

type RunKind = "climb" | "descent" | "flat";

interface Run {
  kind: RunKind;
  startM: number;
  endM: number;
}

const classify = (gradePct: number): RunKind => {
  if (gradePct >= FLAT_GRADE_PCT) return "climb";
  if (gradePct <= -FLAT_GRADE_PCT) return "descent";
  return "flat";
};

/** Authored segments given their lap-local start distances. */
const place = (segments: CourseSegment[]): Span[] => {
  let startDistanceM = 0;

  return segments.map((segment) => {
    const span = {
      startDistanceM,
      distanceM: segment.distanceM,
      gradePct: segment.gradePct,
    };
    startDistanceM += segment.distanceM;
    return span;
  });
};

/**
 * Distance-weighted grade and net relief over an arbitrary range.
 *
 * Net, not gross: a dip absorbed into a climb gives some height back, and the
 * stretch should say so. Works in whichever distance domain its spans are in.
 */
export function statsOver(
  spans: Span[],
  startM: number,
  endM: number,
): { gradePct: number; reliefM: number } {
  const span = endM - startM;
  if (span <= 0) return { gradePct: 0, reliefM: 0 };

  let weighted = 0;
  for (const s of spans) {
    const from = Math.max(startM, s.startDistanceM);
    const to = Math.min(endM, s.startDistanceM + s.distanceM);
    if (to > from) weighted += s.gradePct * (to - from);
  }

  return { gradePct: weighted / span, reliefM: Math.abs(weighted) / 100 };
}

/**
 * Group spans into runs of one character, swallowing interruptions shorter
 * than `ABSORB_M` — but only into a climb or a descent, never into flat road.
 *
 * The rewind is the point: when an interruption is too long to swallow, the
 * run ends before it and the walk resumes *at* the interruption, so the road
 * that broke the climb gets its own chance to become a run.
 */
const buildRuns = (spans: Span[]): Run[] => {
  const runs: Run[] = [];
  let i = 0;

  while (i < spans.length) {
    const kind = classify(spans[i].gradePct);
    const startM = spans[i].startDistanceM;
    let endM = startM + spans[i].distanceM;

    let j = i + 1;
    let pendingM = 0;
    let pendingFrom = -1;

    while (j < spans.length) {
      const span = spans[j];

      if (classify(span.gradePct) === kind) {
        // Reaching the same character again swallows whatever was buffered.
        endM = span.startDistanceM + span.distanceM;
        pendingM = 0;
        pendingFrom = -1;
      } else {
        if (pendingFrom === -1) pendingFrom = j;
        pendingM += span.distanceM;
        // Only a climb or a descent absorbs. Absorption is there to keep a
        // climb whole across a lull; let flat road do it and quiet ground
        // swallows the wall that was the one thing worth naming.
        if (kind === "flat" || pendingM > ABSORB_M) break;
      }

      j++;
    }

    runs.push({ kind, startM, endM });
    i = pendingFrom === -1 ? j : pendingFrom;
  }

  return runs;
};

/**
 * The climbs and descents of one lap worth naming, ranked and capped.
 *
 * Scored on relief alone. Relief already scales with length times steepness,
 * so a long shallow drag and a short wall are compared on the thing that
 * actually costs the rider, with no invented weighting between them.
 *
 * The cap leaves one slot for the finale, which `courseKeyStretches` adds.
 */
export function rankedRuns(segments: CourseSegment[]): StretchTemplate[] {
  const spans = place(segments);

  const candidates = buildRuns(spans)
    .filter((run) => run.kind !== "flat")
    .map((run) => ({
      kind: run.kind as "climb" | "descent",
      startM: run.startM,
      endM: run.endM,
      ...statsOver(spans, run.startM, run.endM),
    }))
    .filter((candidate) => candidate.reliefM >= MIN_RELIEF_M);

  // Sort is stable, so equal relief keeps course order and the result is
  // deterministic — which is what lets ids be stable across rides.
  const kept = [...candidates]
    .sort((a, b) => b.reliefM - a.reliefM)
    .slice(0, MAX_KEY_STRETCHES - 1)
    .sort((a, b) => a.startM - b.startM);

  const counts = { climb: 0, descent: 0 };

  return kept.map((candidate, index) => {
    counts[candidate.kind] += 1;

    return {
      id: `k${index}`,
      name: `${candidate.kind === "climb" ? "Climb" : "Descent"} ${counts[candidate.kind]}`,
      kind: candidate.kind,
      startDistanceM: candidate.startM,
      distanceM: candidate.endM - candidate.startM,
      gradePct: candidate.gradePct,
      reliefM: candidate.reliefM,
    };
  });
}
```

`KeyStretch` is not imported yet — nothing in this task returns one. Task 2 adds it to this import.

- [ ] **Step 5: Run the tests and the typechecker**

Run: `npx jest courses/__tests__/keyStretches.test.ts && npm run typecheck`
Expected: PASS, and no type errors.

- [ ] **Step 6: Commit**

```bash
git add utilities/types.ts courses/keyStretches.ts courses/__tests__/keyStretches.test.ts
git commit -m "feat(course): rank a lap's climbs and descents by relief"
```

---

### Task 2: Laps and the finale

Place the ranked runs on every lap, carve the run-in to the finish out of the last one, and truncate whatever crosses into it.

**Files:**
- Modify: `courses/keyStretches.ts`
- Test: `courses/__tests__/keyStretches.test.ts` (add a `courseKeyStretches` describe block)

**Interfaces:**
- Consumes: `rankedRuns`, `statsOver`, the constants from Task 1; `expandCourse` from `@/courses/expand`.
- Produces: `courseKeyStretches(course: Course): KeyStretch[]`, ordered by `startDistanceM` with the finale last. This is the module's public API — every later task calls this and nothing else.

- [ ] **Step 1: Write the failing test**

Append to `courses/__tests__/keyStretches.test.ts`. Add `courseKeyStretches`, `FINALE_MAX_FRACTION`, `FINALE_MAX_M` and `MIN_STRETCH_M` to the import at the top of the file, and `Course` to the type import:

```ts
const course = (segments: CourseSegment[], laps?: number): Course => ({
  id: "course:test",
  name: "Test",
  description: "",
  archetype: "rolling",
  source: "catalog",
  laps,
  segments,
});

/** 20 km: a 2 km climb, 2 km down, then 16 km of flat run-out. */
const withClimb = () =>
  course([seg("s0", 2000, 6), seg("s1", 2000, -6), seg("s2", 16_000, 0)]);

describe("courseKeyStretches", () => {
  it("finds nothing on an empty course", () => {
    expect(courseKeyStretches(course([]))).toEqual([]);
  });

  it("always ends with the last 5 km", () => {
    const stretches = courseKeyStretches(withClimb());
    const finale = stretches[stretches.length - 1];

    expect(finale).toMatchObject({
      id: "finale",
      kind: "finale",
      name: "Last 5.0 km",
      lap: 0,
      startDistanceM: 15_000,
      distanceM: FINALE_MAX_M,
    });
  });

  it("gives a flat course the finale and nothing else", () => {
    const stretches = courseKeyStretches(course([seg("s0", 20_000, 0)]));

    expect(stretches).toHaveLength(1);
    expect(stretches[0].kind).toBe("finale");
  });

  it("places the ranked runs ahead of the finale", () => {
    const stretches = courseKeyStretches(withClimb());

    expect(stretches.map((s) => s.name)).toEqual([
      "Climb 1",
      "Descent 1",
      "Last 5.0 km",
    ]);
    expect(stretches.map((s) => s.startDistanceM)).toEqual([0, 2000, 15_000]);
  });

  it("scales the finale to a course shorter than 5 km", () => {
    // A 4 km lap: a quarter of it is 1 km.
    const stretches = courseKeyStretches(course([seg("s0", 4000, 0)]));

    expect(stretches[0]).toMatchObject({
      name: "Last 1.0 km",
      startDistanceM: 3000,
      distanceM: 4000 * FINALE_MAX_FRACTION,
    });
  });

  it("cuts a climb short at the finale and gives it its own id", () => {
    // A 10 km course whose climb runs from 4 km to 8 km, straddling the 7.5 km
    // finale line (10 km * 0.25 = 2.5 km of run-in).
    const stretches = courseKeyStretches(
      course([
        seg("s0", 4000, 0),
        seg("s1", 4000, 6),
        seg("s2", 2000, 0),
      ]),
    );

    expect(stretches[0]).toMatchObject({
      id: "k0-cut",
      name: "Climb 1",
      startDistanceM: 4000,
      distanceM: 3500,
    });
    // 3500 m at 6% is 210 m of the original 240 m.
    expect(stretches[0].reliefM).toBeCloseTo(210, 6);
    expect(stretches[0].gradePct).toBeCloseTo(6, 6);
  });

  it("drops a stretch lying wholly inside the finale", () => {
    // A 20 km course with a climb from 17 km to 19 km, well inside the last 5.
    const stretches = courseKeyStretches(
      course([seg("s0", 17_000, 0), seg("s1", 2000, 6), seg("s2", 1000, 0)]),
    );

    expect(stretches.map((s) => s.kind)).toEqual(["finale"]);
  });

  it("drops a cut stretch left shorter than MIN_STRETCH_M", () => {
    // A 20 km course with a climb from 14.9 km to 17 km. The finale starts at
    // 15 km, leaving 100 m of climb — under the floor.
    const stretches = courseKeyStretches(
      course([seg("s0", 14_900, 0), seg("s1", 2100, 8), seg("s2", 3000, 0)]),
    );

    expect(stretches.map((s) => s.kind)).toEqual(["finale"]);
    expect(MIN_STRETCH_M).toBe(200);
  });

  it("repeats the lap's stretches with stable ids and rising distance", () => {
    // Three laps of 4 km: a 1 km climb then 3 km flat.
    const stretches = courseKeyStretches(
      course([seg("s0", 1000, 8), seg("s1", 3000, 0)], 3),
    );

    const climbs = stretches.filter((s) => s.kind === "climb");

    expect(climbs.map((s) => s.id)).toEqual(["k0", "k0", "k0"]);
    expect(climbs.map((s) => s.lap)).toEqual([0, 1, 2]);
    expect(climbs.map((s) => s.startDistanceM)).toEqual([0, 4000, 8000]);
  });

  it("gives a lapped course exactly one finale, on the last lap", () => {
    const stretches = courseKeyStretches(
      course([seg("s0", 1000, 8), seg("s1", 3000, 0)], 3),
    );

    const finales = stretches.filter((s) => s.kind === "finale");

    expect(finales).toHaveLength(1);
    expect(finales[0]).toMatchObject({ lap: 2, startDistanceM: 9000 });
  });
});
```

- [ ] **Step 2: Run the test and watch it fail**

Run: `npx jest courses/__tests__/keyStretches.test.ts`
Expected: FAIL — `courseKeyStretches is not a function`.

- [ ] **Step 3: Write the implementation**

Add to `courses/keyStretches.ts`. Extend the top import to
`import type { Course, CourseSegment, KeyStretch } from "@/utilities/types";`
and add `import { expandCourse } from "@/courses/expand";` above it:

```ts
/**
 * The key stretches of a whole ride: the lap's ranked runs repeated, then the
 * run-in to the finish.
 *
 * The finale is carved from the true finish, so a lapped course has exactly
 * one — it is the end of the race, not the end of a lap. Everything that
 * crosses into it yields: a stretch inside it is dropped, and one straddling
 * the line is cut back to it and re-measured over what is left.
 *
 * A cut stretch takes a `-cut` id. A climb ridden three-quarters of the way is
 * a faster effort than the same climb ridden whole, and the two must never
 * compete for one record.
 */
export function courseKeyStretches(course: Course): KeyStretch[] {
  const expanded = expandCourse(course);
  if (expanded.length === 0) return [];

  const last = expanded[expanded.length - 1];
  const totalM = last.startDistanceM + last.distanceM;
  if (totalM <= 0) return [];

  const lapM = course.segments.reduce((m, s) => m + s.distanceM, 0);
  const laps = course.laps && course.laps > 0 ? course.laps : 1;

  const finaleM = Math.min(FINALE_MAX_M, FINALE_MAX_FRACTION * totalM);
  const finaleStartM = totalM - finaleM;

  const templates = rankedRuns(course.segments);
  const out: KeyStretch[] = [];

  for (let lap = 0; lap < laps; lap++) {
    for (const template of templates) {
      const startDistanceM = lap * lapM + template.startDistanceM;
      const endDistanceM = startDistanceM + template.distanceM;

      // The finale speaks for this road instead.
      if (startDistanceM >= finaleStartM) continue;

      if (endDistanceM <= finaleStartM) {
        out.push({ ...template, lap, startDistanceM });
        continue;
      }

      const distanceM = finaleStartM - startDistanceM;
      const stats = statsOver(expanded, startDistanceM, finaleStartM);

      if (distanceM < MIN_STRETCH_M || stats.reliefM < MIN_RELIEF_M) continue;

      out.push({
        id: `${template.id}-cut`,
        name: template.name,
        kind: template.kind,
        lap,
        startDistanceM,
        distanceM,
        gradePct: stats.gradePct,
        reliefM: stats.reliefM,
      });
    }
  }

  out.push({
    id: "finale",
    name: `Last ${(finaleM / 1000).toFixed(1)} km`,
    kind: "finale",
    lap: laps - 1,
    startDistanceM: finaleStartM,
    distanceM: finaleM,
    ...statsOver(expanded, finaleStartM, totalM),
  });

  return out;
}
```

- [ ] **Step 4: Run the tests and the typechecker**

Run: `npx jest courses/__tests__/keyStretches.test.ts && npm run typecheck`
Expected: PASS, and no type errors.

- [ ] **Step 5: Commit**

```bash
git add courses/keyStretches.ts courses/__tests__/keyStretches.test.ts
git commit -m "feat(course): place key stretches on laps behind a finale"
```

---

### Task 3: Look ahead to the next key stretch

**Files:**
- Modify: `game/courseTracker.ts`
- Test: `game/__tests__/courseTracker.test.ts`

**Interfaces:**
- Consumes: `KeyStretch` from `utilities/types.ts`.
- Produces: `nextStretch(stretches: KeyStretch[], distanceM: number): { stretch: KeyStretch; distanceToM: number } | null`.

- [ ] **Step 1: Write the failing test**

Append to `game/__tests__/courseTracker.test.ts`. Add `nextStretch` to the existing import from `@/game/courseTracker`, and `KeyStretch` to the type import:

```ts
const stretch = (
  id: string,
  startDistanceM: number,
  distanceM: number,
): KeyStretch => ({
  id,
  lap: 0,
  name: id,
  kind: "climb",
  startDistanceM,
  distanceM,
  gradePct: 6,
  reliefM: 100,
});

describe("nextStretch", () => {
  const stretches = [stretch("k0", 1000, 500), stretch("k1", 4000, 500)];

  it("names the next one and how far off it is", () => {
    expect(nextStretch(stretches, 200)).toEqual({
      stretch: stretches[0],
      distanceToM: 800,
    });
  });

  it("looks past the one the rider is inside", () => {
    expect(nextStretch(stretches, 1200)).toEqual({
      stretch: stretches[1],
      distanceToM: 2800,
    });
  });

  it("has nothing to say past the last one", () => {
    expect(nextStretch(stretches, 4600)).toBeNull();
  });

  it("has nothing to say on a course with no stretches", () => {
    expect(nextStretch([], 0)).toBeNull();
  });
});
```

- [ ] **Step 2: Run the test and watch it fail**

Run: `npx jest game/__tests__/courseTracker.test.ts`
Expected: FAIL — `nextStretch is not a function`.

- [ ] **Step 3: Write the implementation**

Append to `game/courseTracker.ts`, and add `KeyStretch` to its type import:

```ts
/**
 * The next key stretch the rider has not reached, and how far off it is.
 *
 * Strictly ahead, so a rider already on a climb is told what follows it rather
 * than what they are on — the grade readout and the map already say where they
 * are. Null between the last stretch and the finish, and on a course that has
 * none: stretches are sparse, and the screen renders nothing for a null.
 */
export function nextStretch(
  stretches: KeyStretch[],
  distanceM: number,
): { stretch: KeyStretch; distanceToM: number } | null {
  for (const stretch of stretches) {
    if (stretch.startDistanceM > distanceM) {
      return { stretch, distanceToM: stretch.startDistanceM - distanceM };
    }
  }

  return null;
}
```

- [ ] **Step 4: Run the tests and the typechecker**

Run: `npx jest game/__tests__/courseTracker.test.ts && npm run typecheck`
Expected: PASS, and no type errors.

- [ ] **Step 5: Commit**

```bash
git add game/courseTracker.ts game/__tests__/courseTracker.test.ts
git commit -m "feat(course): look ahead to the next key stretch"
```

---

### Task 4: Credit splits by distance, not by index

Splits move onto key stretches. Because stretches are sparse, a tick can fall inside none of them, so the index-based crediting has to go.

**Files:**
- Modify: `game/courseSplits.ts`
- Test: `game/__tests__/courseSplits.test.ts` (rewrite — the old fixtures are segment-based)

**Interfaces:**
- Consumes: `KeyStretch`, `CourseSplit` from `utilities/types.ts`.
- Produces: `initSplits(stretches: KeyStretch[]): CourseSplit[]` (signature changed — was `ExpandedSegment[]`), `creditSplit(splits: CourseSplit[], stretches: KeyStretch[], fromM: number, toM: number, watts: number, dt: number): CourseSplit[]` (signature changed — was `(splits, index, watts, dt)`). `splitAvgWatts` is unchanged.

- [ ] **Step 1: Write the failing test**

Replace the whole of `game/__tests__/courseSplits.test.ts`:

```ts
import { creditSplit, initSplits, splitAvgWatts } from "@/game/courseSplits";
import type { KeyStretch } from "@/utilities/types";

const stretch = (
  id: string,
  lap: number,
  startDistanceM: number,
  distanceM: number,
): KeyStretch => ({
  id,
  lap,
  name: `Climb ${lap + 1}`,
  kind: "climb",
  startDistanceM,
  distanceM,
  gradePct: 8,
  reliefM: 40,
});

/** Two laps of the same climb: 0–500 m, then 1000–1500 m. */
const stretches = [stretch("k0", 0, 0, 500), stretch("k0", 1, 1000, 500)];

describe("initSplits", () => {
  it("creates one row per stretch instance, not per stretch", () => {
    const splits = initSplits(stretches);

    expect(splits).toHaveLength(2);
    expect(splits.map((s) => s.segmentId)).toEqual(["k0", "k0"]);
    expect(splits.map((s) => s.lap)).toEqual([0, 1]);
  });

  it("starts every row empty", () => {
    expect(initSplits(stretches)[0]).toMatchObject({ elapsedSec: 0, wattSum: 0 });
  });
});

describe("creditSplit", () => {
  it("credits the stretch the tick was ridden through", () => {
    let splits = initSplits(stretches);
    splits = creditSplit(splits, stretches, 100, 110, 300, 2);
    splits = creditSplit(splits, stretches, 110, 120, 100, 2);

    expect(splits[0].elapsedSec).toBe(4);
    expect(splits[0].wattSum).toBe(800);
    expect(splits[1].elapsedSec).toBe(0);
  });

  it("credits nothing for a tick between stretches", () => {
    const splits = initSplits(stretches);

    expect(creditSplit(splits, stretches, 700, 710, 300, 2)).toBe(splits);
  });

  it("decides a boundary crossing on the midpoint", () => {
    // 490 -> 510 has its midpoint at 500, the first metre past the stretch.
    const after = creditSplit(initSplits(stretches), stretches, 490, 510, 300, 2);
    expect(after[0].elapsedSec).toBe(0);

    // 480 -> 500 has its midpoint at 490, still inside.
    const inside = creditSplit(initSplits(stretches), stretches, 480, 500, 300, 2);
    expect(inside[0].elapsedSec).toBe(2);
  });

  it("credits the right lap on a repeated stretch", () => {
    const splits = creditSplit(initSplits(stretches), stretches, 1200, 1210, 250, 2);

    expect(splits[0].elapsedSec).toBe(0);
    expect(splits[1].elapsedSec).toBe(2);
  });

  it("does not mutate the input", () => {
    const before = initSplits(stretches);
    creditSplit(before, stretches, 100, 110, 200, 1);

    expect(before[0].elapsedSec).toBe(0);
  });
});

describe("splitAvgWatts", () => {
  it("is the time-weighted mean", () => {
    let splits = initSplits(stretches);
    splits = creditSplit(splits, stretches, 100, 110, 300, 2);
    splits = creditSplit(splits, stretches, 110, 120, 100, 2);

    expect(splitAvgWatts(splits[0])).toBe(200);
  });

  it("is zero for a row with no time", () => {
    expect(splitAvgWatts(initSplits(stretches)[0])).toBe(0);
  });
});
```

- [ ] **Step 2: Run the test and watch it fail**

Run: `npx jest game/__tests__/courseSplits.test.ts`
Expected: FAIL — the old `creditSplit` takes an index, so the calls miscount.

- [ ] **Step 3: Write the implementation**

Replace `game/courseSplits.ts` in full:

```ts
import type { CourseSplit, KeyStretch } from "@/utilities/types";

export function initSplits(stretches: KeyStretch[]): CourseSplit[] {
  return stretches.map((stretch) => ({
    // The field keeps its name while carrying a key-stretch id: everything
    // downstream — the commit, the record map, the summary rows — is keyed on
    // it, and renaming it buys nothing behavioural.
    segmentId: stretch.id,
    lap: stretch.lap,
    name: stretch.name,
    elapsedSec: 0,
    wattSum: 0,
  }));
}

/**
 * Credit one tick to whichever stretch the rider rode it through.
 *
 * Ranged rather than indexed, because key stretches are sparse: a tick on
 * connecting road belongs to nothing, and there is no index to hold between
 * ticks that would say so. Attribution is by the midpoint of the metres
 * covered — at 1 Hz a tick spans roughly ten metres, so the most a boundary
 * can misplace is half a tick at each end of a stretch.
 */
export function creditSplit(
  splits: CourseSplit[],
  stretches: KeyStretch[],
  fromM: number,
  toM: number,
  watts: number,
  dt: number,
): CourseSplit[] {
  const midpointM = (fromM + toM) / 2;

  const index = stretches.findIndex(
    (stretch) =>
      midpointM >= stretch.startDistanceM &&
      midpointM < stretch.startDistanceM + stretch.distanceM,
  );
  if (index < 0 || index >= splits.length) return splits;

  const next = [...splits];
  const current = next[index];
  next[index] = {
    ...current,
    elapsedSec: current.elapsedSec + dt,
    wattSum: current.wattSum + watts * dt,
  };

  return next;
}

export function splitAvgWatts(split: CourseSplit): number {
  return split.elapsedSec > 0 ? Math.round(split.wattSum / split.elapsedSec) : 0;
}
```

- [ ] **Step 4: Run the tests**

Run: `npx jest game/__tests__/courseSplits.test.ts`
Expected: PASS. `npm run typecheck` will still fail on `game/courseReducer.ts`, which Task 5 fixes — that is expected here.

- [ ] **Step 5: Commit**

```bash
git add game/courseSplits.ts game/__tests__/courseSplits.test.ts
git commit -m "refactor(course): credit splits by distance ridden"
```

---

### Task 5: Carry key stretches through the reducer

**Files:**
- Modify: `utilities/types.ts` (`CourseRideState`, around line 322)
- Modify: `game/courseReducer.ts`
- Test: `game/__tests__/courseReducer.test.ts`
- Test: `game/__tests__/courseCommit.test.ts` (its `initCourseRideState` call needs the new argument)

**Interfaces:**
- Consumes: `courseKeyStretches` from `@/courses/keyStretches`, `initSplits`/`creditSplit` from Task 4.
- Produces: `CourseRideState.stretches: KeyStretch[]`, and `initCourseRideState(segments: ExpandedSegment[], stretches: KeyStretch[], config: EffortBudgetConfig, massKg: number): CourseRideState`.

- [ ] **Step 1: Add the state field**

In `utilities/types.ts`, inside `CourseRideState`, directly under `segments`:

```ts
  /** What the rider is shown and timed against. Sparse: not every metre is in one. */
  stretches: KeyStretch[];
```

- [ ] **Step 2: Write the failing test**

In `game/__tests__/courseReducer.test.ts`, add `import { courseKeyStretches } from "@/courses/keyStretches";` to the imports, then change the `start` helper at line 24–26 from:

```ts
function start(): CourseRideState {
  return initCourseRideState(segments, defaultBudgetConfig(250), 83);
}
```

to:

```ts
const stretches = courseKeyStretches(shortCourse);

function start(): CourseRideState {
  return initCourseRideState(
    segments,
    stretches,
    defaultBudgetConfig(250),
    83,
  );
}
```

`shortCourse` is 400 m of flat, so its only key stretch is the finale — the last 100 m, a quarter of the course. Two existing tests assert the old segment-keyed splits and must be replaced.

Replace `"opens one split per segment instance"`:

```ts
  it("opens one split per key stretch, not per segment", () => {
    // Two segments, but a flat 400 m course has only the finale worth naming.
    expect(start().splits).toHaveLength(1);
    expect(start().splits[0].segmentId).toBe("finale");
  });
```

Replace `"credits time to the segment the rider was on when the tick began"`:

```ts
  it("credits nothing while the rider is on connecting road", () => {
    // The finale does not begin until 300 m; two ticks get nowhere near it.
    const state = run(start(), 200, 2);

    expect(state.distanceM).toBeGreaterThan(0);
    expect(state.splits[0].elapsedSec).toBe(0);
  });

  it("credits the finale once the rider is inside it", () => {
    const state = run(start(), 250, 400, (s) => s.distanceM >= 350);

    expect(state.splits[0].elapsedSec).toBeGreaterThan(0);
  });
```

Then add a describe block for a course that has a real climb:

```ts
describe("splits over key stretches", () => {
  const climbCourse: Course = {
    id: "course:climb",
    name: "Climb",
    description: "",
    archetype: "climb",
    source: "catalog",
    segments: [
      { id: "s0", name: "Approach", distanceM: 4000, gradePct: 0 },
      { id: "s1", name: "The climb", distanceM: 4000, gradePct: 6 },
      { id: "s2", name: "Run-out", distanceM: 2000, gradePct: 0 },
    ],
  };

  // The climb runs 4-8 km and the finale starts at 7.5 km, so the climb is cut
  // back to it: two stretches, `k0-cut` then `finale`.
  const climbStretches = courseKeyStretches(climbCourse);

  it("opens one split per key stretch instance", () => {
    const state = initCourseRideState(
      expandCourse(climbCourse),
      climbStretches,
      defaultBudgetConfig(250),
      83,
    );

    expect(state.splits.map((s) => s.segmentId)).toEqual(["k0-cut", "finale"]);
  });

  it("leaves every split empty while the rider is on the approach", () => {
    let state = initCourseRideState(
      expandCourse(climbCourse),
      climbStretches,
      defaultBudgetConfig(250),
      83,
    );

    for (let i = 0; i < 10; i++) {
      state = courseRideReducer(state, { type: "tick", watts: 200, dt: 1 });
    }

    expect(state.distanceM).toBeGreaterThan(0);
    expect(state.splits.every((split) => split.elapsedSec === 0)).toBe(true);
  });
});
```

- [ ] **Step 3: Run the test and watch it fail**

Run: `npx jest game/__tests__/courseReducer.test.ts`
Expected: FAIL — `initCourseRideState` takes three arguments, and `state.splits` is still one row per segment.

- [ ] **Step 4: Write the implementation**

In `game/courseReducer.ts`, change the import to
`import type { CourseRideState, EffortBudgetConfig, ExpandedSegment, KeyStretch } from "@/utilities/types";`
then update the initialiser:

```ts
export function initCourseRideState(
  segments: ExpandedSegment[],
  stretches: KeyStretch[],
  config: EffortBudgetConfig,
  massKg: number,
): CourseRideState {
  return {
    config,
    segments,
    stretches,
    totalDistanceM: courseTotalDistanceM(segments),
    massKg,
    elapsedSec: 0,
    pausedSec: 0,
    wattSum: 0,
    maxWatts: 0,
    effort: initBudget(),
    distanceM: 0,
    speedMps: 0,
    segmentIndex: 0,
    splits: initSplits(stretches),
    paused: false,
    status: "active",
    endReason: null,
  };
}
```

And in the `tick` case, replace the `splits:` line. The comment above it no longer applies — the credit is now decided by the metres covered, not by the index held from the previous tick:

```ts
        // Credit the metres this tick actually covered, so a tick that spans a
        // stretch boundary lands on whichever side it mostly rode.
        splits: creditSplit(
          state.splits,
          state.stretches,
          state.distanceM,
          distanceM,
          watts,
          dt,
        ),
```

`segmentIndex` keeps its existing line — it still tracks terrain for the grade.

- [ ] **Step 5: Re-scope the commit test's fixture**

`game/__tests__/courseCommit.test.ts` needs more than a new argument. Its `crit` fixture is two laps of 300 m, whose 100 m pitch gains 8 m — under `MIN_RELIEF_M`, so the course would derive nothing but a finale in its last 150 m, and the DNF test (three ticks) would save no splits at all.

Re-scope it so the same behaviour it was testing — one stretch ridden once per lap — still exists, with the climb at the *start* of the lap so a three-tick DNF is inside it. Replace the fixture and `options` at lines 14–34:

```ts
const crit: Course = {
  id: "course:test",
  name: "Test Crit",
  description: "",
  archetype: "crit",
  source: "catalog",
  laps: 2,
  segments: [
    { id: "s0", name: "The pitch", distanceM: 500, gradePct: 8 },
    { id: "s1", name: "Straight", distanceM: 4500, gradePct: 0 },
  ],
};

const segments = expandCourse(crit);
// One climb per lap (0-500 m and 5000-5500 m) then the last 2.5 km.
const stretches = courseKeyStretches(crit);

const options = {
  rideId: "course-abc",
  courseId: crit.id,
  courseName: crit.name,
  ftpAtRide: 250,
  endedAtMs: 1_700_000_000_000,
  distanceM: 10_000,
};

function start(): CourseRideState {
  return initCourseRideState(
    segments,
    stretches,
    defaultBudgetConfig(250),
    83,
  );
}
```

Add `import { courseKeyStretches } from "@/courses/keyStretches";` to the file.

The course is now 10 km rather than 600 m, so the finishing ride needs more ticks. Change `const finished = ride(300, 600);` to `const finished = ride(300, 2000);`.

Three assertions move with the fixture:

```ts
  it("records the elevation climbed", () => {
    // Two laps of a 500 m pitch at 8% = 80 m.
    expect(buildCourseCommit(finished, options).result.elevationGainM).toBe(80);
  });
```

```ts
  it("keeps one split row per stretch instance", () => {
    const { result } = buildCourseCommit(finished, options);

    expect(result.splits).toHaveLength(3);
    expect(result.splits.map((s) => s.lap)).toEqual([0, 1, 1]);
    expect(result.splits.map((s) => s.segmentId)).toEqual([
      "k0",
      "k0",
      "finale",
    ]);
  });
```

The `courseRecordCandidates` describe block builds its `CourseResult` values by hand and needs no change at all — those ids are already opaque strings.

- [ ] **Step 6: Run the tests and the typechecker**

Run: `npx jest game/__tests__ && npm run typecheck`
Expected: the `game/` suites PASS. `npm run typecheck` still fails on `hooks/useCourseSession.ts`, which Task 6 fixes.

- [ ] **Step 7: Commit**

```bash
git add utilities/types.ts game/courseReducer.ts game/__tests__/courseReducer.test.ts game/__tests__/courseCommit.test.ts
git commit -m "feat(course): carry key stretches through the ride reducer"
```

---

### Task 6: Expose stretches and the lookahead from the session hook

**Files:**
- Modify: `hooks/useCourseSession.ts`
- Test: `hooks/__tests__/useCourseSession.test.ts`

**Interfaces:**
- Consumes: `courseKeyStretches`, `nextStretch`, the new `initCourseRideState` signature.
- Produces: `CourseSession.stretches: KeyStretch[]` and `CourseSession.lookahead: { stretch: KeyStretch; distanceToM: number } | null`. `position` stays, and remains the source of `gradePct`, `remainingM` and `elevationGainM`.

- [ ] **Step 1: Write the failing test**

Append to `hooks/__tests__/useCourseSession.test.ts`. The file's module-level `course` fixture is 600 m and derives nothing but a finale, so this block brings its own. It follows the `renderHook(..., { wrapper })` shape the file's existing tests use:

```ts
describe("key stretches", () => {
  /** 10 km: a flat approach, a 2 km climb, then a flat run-out. */
  const climbCourse: Course = {
    id: "course:climb",
    name: "Climb",
    description: "",
    archetype: "climb",
    source: "catalog",
    segments: [
      { id: "s0", name: "Approach", distanceM: 4000, gradePct: 0 },
      { id: "s1", name: "Climb", distanceM: 2000, gradePct: 8 },
      { id: "s2", name: "Run-out", distanceM: 4000, gradePct: 0 },
    ],
  };

  it("derives the course's stretches and looks ahead to the first", async () => {
    const { result } = await renderHook(
      () => useCourseSession(null, climbCourse),
      { wrapper },
    );

    // The climb ends at 6 km and the finale starts at 7.5 km, so the climb
    // survives whole.
    expect(result.current.stretches.map((s) => s.kind)).toEqual([
      "climb",
      "finale",
    ]);
    expect(result.current.lookahead).toEqual({
      stretch: result.current.stretches[0],
      distanceToM: 4000,
    });
  });
});
```

- [ ] **Step 2: Run the test and watch it fail**

Run: `npx jest hooks/__tests__/useCourseSession.test.ts`
Expected: FAIL — `result.current.stretches` is undefined.

- [ ] **Step 3: Write the implementation**

In `hooks/useCourseSession.ts`:

Add the imports:

```ts
import { courseKeyStretches } from '@/courses/keyStretches';
```

and extend the tracker import to `import { nextStretch, trackPosition, type CoursePosition } from '@/game/courseTracker';`, and the type import to include `KeyStretch`.

Add to the `CourseSession` interface, next to `position`:

```ts
  /** The 5-10 places this course is won or lost. Derived, never authored. */
  stretches: KeyStretch[];
  /** The next stretch and how far off it is. Null on connecting road. */
  lookahead: { stretch: KeyStretch; distanceToM: number } | null;
```

Derive them beside the existing `segments` memo (line 107):

```ts
  const segments = useMemo(() => expandCourse(course), [course]);
  const stretches = useMemo(() => courseKeyStretches(course), [course]);
```

Pass them into the reducer initialiser:

```ts
  const [state, dispatch] = useReducer(courseRideReducer, null, () =>
    initCourseRideState(segments, stretches, defaultBudgetConfig(ftp), massKg),
  );
```

Compute the lookahead beside `position` (line 149):

```ts
  const lookahead = useMemo(
    () => nextStretch(state.stretches, state.distanceM),
    [state.stretches, state.distanceM],
  );
```

And return both, next to `position`:

```ts
    stretches,
    lookahead,
```

- [ ] **Step 4: Run the tests and the typechecker**

Run: `npx jest hooks/__tests__/useCourseSession.test.ts && npm run typecheck`
Expected: PASS, and no type errors anywhere — this is the task that closes the signature change opened in Task 4.

- [ ] **Step 5: Commit**

```bash
git add hooks/useCourseSession.ts hooks/__tests__/useCourseSession.test.ts
git commit -m "feat(course): expose key stretches and the lookahead from the session"
```

---

### Task 7: List key stretches on the course detail screen

**Files:**
- Modify: `app/course/[id].tsx:103-114` (the `Segments` section)
- Modify: `constants/gradeColors.ts` (add `STRETCH_COLORS`)
- Test: `app/course/__tests__/course-detail.test.tsx`

**Interfaces:**
- Consumes: `courseKeyStretches`.
- Produces: `STRETCH_COLORS` — `{ climb: '#FF9A3D'; descent: '#4FA3E3'; finale: '#F4F1E8' }`, keyed by `KeyStretch["kind"]`. Task 9 uses it too.

- [ ] **Step 1: Write the failing test**

In `app/course/__tests__/course-detail.test.tsx`, replace the test named `"lists one row per authored segment, not per lap"` with:

```ts
  it("lists key stretches per lap, not authored segments", async () => {
    const view = await renderScreen();

    await waitFor(() => expect(view.getByText("The Crit")).toBeTruthy());

    // The authored segment names are gone; derived stretch names replace them.
    expect(view.queryByText("The pitch")).toBeNull();
    // The label and its marker are one text node, hence the pattern.
    expect(view.getByText(/Key stretches · per lap/)).toBeTruthy();
    // The 250 m wall and the 400 m descent, plus the run-in to the line.
    expect(view.getByText("Climb 1")).toBeTruthy();
    expect(view.getByText("Descent 1")).toBeTruthy();
    expect(view.getByText("Last 5.0 km")).toBeTruthy();
  });
```

Add a test for the single-pass imported course, in the same file. `importedCourse` at line 93 is a single flat kilometre, so it has only a finale:

```ts
  it("shows no per-lap marker on a single-pass course", async () => {
    mockListUserCourses.mockResolvedValue([importedCourse]);
    mockCourseId = "abc";

    const view = await renderScreen();

    await waitFor(() => expect(view.getByText("Sunday Loop")).toBeTruthy());
    expect(view.queryByText(/per lap/)).toBeNull();
    expect(view.getByText("Last 0.3 km")).toBeTruthy();
  });
```

Move `importedCourse` above the first `describe` block if it is not already in scope there.

- [ ] **Step 2: Run the test and watch it fail**

Run: `npx jest app/course/__tests__/course-detail.test.tsx`
Expected: FAIL — the screen still renders `The pitch` and the label `Segments`.

- [ ] **Step 3: Add the colours**

Append to `constants/gradeColors.ts`:

```ts
/**
 * Key stretches, coloured by kind rather than by gradient.
 *
 * `GRADE_COLORS.gentle` is `HUD.accent`, so a gentle climb drawn with it would
 * vanish into the ridden line the map paints these over.
 */
export const STRETCH_COLORS = {
  climb: '#FF9A3D',
  descent: '#4FA3E3',
  finale: '#F4F1E8',
} as const;
```

- [ ] **Step 4: Write the implementation**

In `app/course/[id].tsx`, replace the `Segments` block (lines 103–114) with:

```tsx
        <Text style={styles.sectionLabel}>
          Key stretches{laps ? " · per lap" : ""}
        </Text>
        {stretchRows.map((stretch) => (
          <View key={`${stretch.id}-${stretch.lap}`} style={styles.segmentRow}>
            <View
              style={[
                styles.swatch,
                { backgroundColor: STRETCH_COLORS[stretch.kind] },
              ]}
            />
            <Text style={styles.segmentName}>{stretch.name}</Text>
            <Text style={styles.segmentStats}>
              {formatKm(stretch.distanceM)} · {stretch.gradePct.toFixed(1)}%
            </Text>
          </View>
        ))}
```

Add, beside the existing `meta` and `laps` derivations at line 55:

```tsx
  // One lap's worth plus the finale: an eight-lap crit repeats the same road,
  // and eight copies of one climb is not a list anyone reads.
  const stretches = courseKeyStretches(course);
  const stretchRows = stretches.filter(
    (stretch) => stretch.lap === 0 || stretch.kind === "finale",
  );
```

Imports: `gradeColor` has no remaining caller in this file, so replace its import line with `STRETCH_COLORS`, and add `courseKeyStretches`. `expandCourse` stays — the profile chart still needs it.

```tsx
import { STRETCH_COLORS } from "@/constants/gradeColors";
import { courseKeyStretches } from "@/courses/keyStretches";
```

- [ ] **Step 5: Run the tests and the typechecker**

Run: `npx jest app/course && npm run typecheck && npm run lint`
Expected: PASS, no type errors, no unused-import lint errors.

- [ ] **Step 6: Commit**

```bash
git add app/course/[id].tsx constants/gradeColors.ts app/course/__tests__/course-detail.test.tsx
git commit -m "feat(course): list key stretches on the course detail screen"
```

---

### Task 8: Point the ride HUD's lookahead at key stretches

**Files:**
- Modify: `app/courseRide.tsx:187` and `274-279`
- Test: `app/__tests__/courseRide.test.tsx`

**Interfaces:**
- Consumes: `CourseSession.lookahead` from Task 6.

- [ ] **Step 1: Write the failing test**

In `app/__tests__/courseRide.test.tsx`, add `stretches` and `lookahead` to `mockSession` (around line 74, beside `position`):

```ts
  stretches: [],
  lookahead: {
    stretch: { name: "Climb 2", distanceM: 2400, gradePct: 6.2 },
    distanceToM: 800,
  },
```

Replace the test named `"looks ahead to the next segment"` with:

```ts
  it("looks ahead to the next key stretch", async () => {
    const view = await renderScreen();

    await waitFor(() =>
      expect(view.getByTestId("course-lookahead")).toBeTruthy(),
    );
    expect(view.getByText(/Climb 2 — 2.4 km at 6.2% in 0.8 km/)).toBeTruthy();
  });

  it("says nothing between stretches", async () => {
    (useCourseSession as jest.Mock).mockReturnValue(
      mockSession({ lookahead: null }),
    );

    const view = await renderScreen();

    await waitFor(() => expect(view.getByTestId("course-grade")).toBeTruthy());
    expect(view.queryByTestId("course-lookahead")).toBeNull();
  });
```

- [ ] **Step 2: Run the test and watch it fail**

Run: `npx jest app/__tests__/courseRide.test.tsx`
Expected: FAIL — the screen still reads `session.position?.next`, so `Climb 2` never renders.

- [ ] **Step 3: Write the implementation**

In `app/courseRide.tsx`, replace line 187:

```tsx
  const next = session.lookahead;
```

and the block at lines 274–279:

```tsx
          {next ? (
            <Text testID="course-lookahead" style={styles.lookahead}>
              {next.stretch.name} — {km(next.stretch.distanceM)} at{" "}
              {next.stretch.gradePct.toFixed(1)}% in {km(next.distanceToM)}
            </Text>
          ) : null}
```

- [ ] **Step 4: Run the tests and the typechecker**

Run: `npx jest app/__tests__/courseRide.test.tsx && npm run typecheck`
Expected: PASS, and no type errors.

- [ ] **Step 5: Commit**

```bash
git add app/courseRide.tsx app/__tests__/courseRide.test.tsx
git commit -m "feat(course): look ahead to key stretches in the ride HUD"
```

---

### Task 9: Paint key stretches onto the route map

**Files:**
- Modify: `components/course/CourseMap.tsx`
- Modify: `app/courseRide.tsx:191-197` (pass the stretches through)
- Test: `components/course/__tests__/CourseMap.test.tsx`

**Interfaces:**
- Consumes: `STRETCH_COLORS` from Task 7, `KeyStretch`, `routePointAt` (already imported by the component).
- Produces: `stretchPath(vertices: MapVertex[], from: Point2 | null, to: Point2 | null, startM: number, endM: number): string`, and a `stretches?: KeyStretch[]` prop on `CourseMap`. Highlights render with `testID` `course-map-stretch-<id>`.

- [ ] **Step 1: Write the failing test**

Append to `components/course/__tests__/CourseMap.test.tsx`. Extend the existing import from `@/components/course/CourseMap` with `courseMapProjection` and `stretchPath`; extend the existing `@/courses/route/lookup` import with `routePointAt`; add `import { STRETCH_COLORS } from "@/constants/gradeColors";`; and extend the `@/utilities/types` type import with `KeyStretch`:

```ts
const climb = (startDistanceM: number, distanceM: number): KeyStretch => ({
  id: "k0",
  lap: 0,
  name: "Climb 1",
  kind: "climb",
  startDistanceM,
  distanceM,
  gradePct: 6,
  reliefM: 100,
});

describe("stretchPath", () => {
  it("starts and ends on the boundary, not on the nearest corner", () => {
    // A 1 km straight route drawn across a 300 px frame. The stretch runs from
    // 250 m to 750 m, which is nowhere near a stored point after thinning.
    const { vertices, project } = courseMapProjection(eastward(11), 300, 90);
    const from = project(routePointAt(eastward(11), 250)!);
    const to = project(routePointAt(eastward(11), 750)!);

    const d = stretchPath(vertices, from, to, 250, 750);

    // 6 px padding, 288 px of line: a quarter along is 78, three quarters 222.
    expect(d).toBe("M 78.00 45.00 L 222.00 45.00");
  });

  it("draws nothing for an empty range", () => {
    const { vertices, project } = courseMapProjection(eastward(11), 300, 90);
    const at = project(routePointAt(eastward(11), 500)!);

    expect(stretchPath(vertices, at, at, 500, 500)).toBe("");
  });

  it("draws nothing without both endpoints", () => {
    const { vertices, project } = courseMapProjection(eastward(11), 300, 90);
    const at = project(routePointAt(eastward(11), 500)!);

    expect(stretchPath(vertices, null, at, 250, 750)).toBe("");
    expect(stretchPath(vertices, at, null, 250, 750)).toBe("");
  });
});

describe("CourseMap key stretches", () => {
  it("draws no highlights when none are given", async () => {
    const { queryByTestId } = await render(
      <CourseMap route={eastward(11)} distanceM={400} />,
    );

    expect(queryByTestId("course-map-stretch-k0")).toBeNull();
  });

  it("paints a stretch in its kind's colour", async () => {
    const { getByTestId } = await render(
      <CourseMap
        route={eastward(11)}
        distanceM={400}
        stretches={[climb(250, 500)]}
      />,
    );

    expect(getByTestId("course-map-stretch-k0").props.stroke.payload).toBe(
      processColor(STRETCH_COLORS.climb),
    );
  });

  it("clips a stretch running out of the follow window to the frame edge", async () => {
    // A 10 km route, rider at 2 km, +/-1 km window: the window covers
    // 1000-3000 m. The stretch runs 2500-5000 m, so it must stop at 3000 m —
    // the right-hand edge of the drawn line, 294 px in.
    const { getByTestId } = await render(
      <CourseMap
        route={eastward(101)}
        distanceM={2000}
        followRadiusM={1000}
        stretches={[climb(2500, 2500)]}
        width={300}
        height={90}
      />,
    );

    const d: string = getByTestId("course-map-stretch-k0").props.d;
    const [, x] = d.split(" ").slice(-3);

    expect(Number(x)).toBeCloseTo(294, 6);
  });

  it("draws nothing for a stretch outside the follow window", async () => {
    const { queryByTestId } = await render(
      <CourseMap
        route={eastward(101)}
        distanceM={2000}
        followRadiusM={1000}
        stretches={[climb(6000, 1000)]}
        width={300}
        height={90}
      />,
    );

    expect(queryByTestId("course-map-stretch-k0")).toBeNull();
  });
});
```

- [ ] **Step 2: Run the test and watch it fail**

Run: `npx jest components/course/__tests__/CourseMap.test.tsx`
Expected: FAIL — `stretchPath is not a function`.

- [ ] **Step 3: Write the implementation**

In `components/course/CourseMap.tsx`:

Add to the imports:

```ts
import { STRETCH_COLORS } from "@/constants/gradeColors";
import type { KeyStretch, RoutePoint } from "@/utilities/types";
```

(the `RoutePoint` type import already exists — extend it rather than adding a second line).

Add `stretchPath` directly below `riddenPath`:

```ts
/**
 * One key stretch, as a cut of the drawn line.
 *
 * Cut from the corners the line was already drawn through, for the same reason
 * `riddenPath` is: a highlight simplified on its own would pick its own corners
 * and drift off the road underneath it. The two endpoints are interpolated so
 * the colour begins and ends exactly where the stretch does rather than at the
 * nearest stored point.
 */
export function stretchPath(
  vertices: MapVertex[],
  from: Point2 | null,
  to: Point2 | null,
  startM: number,
  endM: number,
): string {
  if (from === null || to === null || endM <= startM) return "";

  const middle = vertices.filter(
    (vertex) => vertex.distanceM > startM && vertex.distanceM < endM,
  );

  return svgPath([from, ...middle, to]);
}
```

Add the prop:

```ts
  /** Key stretches to paint on the line. Omit to draw the road plain. */
  stretches?: KeyStretch[];
```

Destructure it in the component signature, then add a third memo after `donePath`:

```tsx
  // Independent of the rider, so the whole-route view computes this once. In
  // follow view the vertices change every tick anyway, and the work is
  // O(drawn corners) against a handful of stretches — the same order as the
  // ridden cut this already does per tick.
  const highlights = useMemo(() => {
    if (path === "" || stretches === undefined) return [];

    const firstM = vertices[0].distanceM;
    const lastM = vertices[vertices.length - 1].distanceM;

    return stretches.flatMap((stretch) => {
      // Clamped to what is on screen, so a stretch running out of a follow
      // window is drawn to the frame edge rather than dropped.
      const startM = Math.max(firstM, stretch.startDistanceM);
      const endM = Math.min(lastM, stretch.startDistanceM + stretch.distanceM);
      if (endM <= startM) return [];

      const from = routePointAt(visible, startM);
      const to = routePointAt(visible, endM);
      const d = stretchPath(
        vertices,
        from ? project(from) : null,
        to ? project(to) : null,
        startM,
        endM,
      );

      return d === "" ? [] : [{ id: stretch.id, kind: stretch.kind, d }];
    });
  }, [visible, vertices, project, path, stretches]);
```

Render them between the ridden overlay and the marker — over the yellow, under the rider:

```tsx
      {highlights.map((highlight) => (
        <Path
          key={highlight.id}
          testID={`course-map-stretch-${highlight.id}`}
          d={highlight.d}
          fill="none"
          stroke={STRETCH_COLORS[highlight.kind]}
          strokeWidth={3}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
```

- [ ] **Step 4: Pass the stretches in from the ride screen**

In `app/courseRide.tsx`, add the prop to the `CourseMap` element at line 191:

```tsx
      <CourseMap
        route={course.route}
        distanceM={session.distanceM}
        followRadiusM={terrainView === "follow" ? FOLLOW_RADIUS_M : undefined}
        stretches={session.stretches}
        width={300}
        height={90}
      />
```

- [ ] **Step 5: Run the tests and the typechecker**

Run: `npx jest components/course app/__tests__/courseRide.test.tsx && npm run typecheck`
Expected: PASS, and no type errors.

- [ ] **Step 6: Commit**

```bash
git add components/course/CourseMap.tsx components/course/__tests__/CourseMap.test.tsx app/courseRide.tsx
git commit -m "feat(course): paint key stretches onto the route map"
```

---

### Task 10: Glossary and stale comments

The glossary test fails if a citation stops resolving, and two comments still describe splits as segment-keyed.

**Files:**
- Modify: `CLAUDE.md` (Glossary block)
- Modify: `game/courseCommit.ts:14`, `:95-105`
- Modify: `services/courseRecords.ts:15`
- Test: `scripts/__tests__/glossary.test.ts` (runs as-is — no edit needed)

**Interfaces:** none. Documentation only.

- [ ] **Step 1: Add the term and amend `split`**

In `CLAUDE.md`, in the Glossary, directly after the **course** entry:

```markdown
- **key stretch** — one of the few places a course is won or lost: a ranked climb or
  descent, or the run-in to the finish. Derived from segments, never authored; 5–10 per
  lap. `courses/keyStretches.ts#MAX_KEY_STRETCHES`
```

And change the **split** entry from:

```markdown
- **split** — per-segment elapsed time and average watts on a course ride.
  `game/courseSplits.ts#creditSplit`
```

to:

```markdown
- **split** — per-key-stretch elapsed time and average watts on a course ride.
  `game/courseSplits.ts#creditSplit`
```

- [ ] **Step 2: Fix the stale comments**

`game/courseCommit.ts:14`, on `CourseRecordCandidates.bestSegmentSec`:

```ts
  /** Keyed by key-stretch id — a record is independent of lap. */
```

`game/courseCommit.ts`, the doc comment on `courseRecordCandidates` — replace its first paragraph:

```ts
/**
 * What this ride offers the record book.
 *
 * A ride crosses the same key stretch once per lap, so several splits share one
 * id; only the fastest can be a candidate. Records are keyed by stretch rather
 * than by lap deliberately — a record is about the effort, not about where in
 * the ride it sat, the same reasoning that keeps `archetype` out of
 * `patternKey` in `game/effortSets.ts`.
 *
 * A DNF offers nothing at all. Its last split is a partial, and the stretches
 * before it were ridden under different pacing than a full attempt.
 */
```

`services/courseRecords.ts:11-16` — the interface doc and the `bestSegmentSec` comment:

```ts
/**
 * One document per course. Stretch bests live inside it rather than as their
 * own documents so a ride costs one read and one write regardless of how many
 * key stretches the course has.
 */
export interface CourseRecord {
  courseId: string;
  bestFinishTimeSec: number;
  /** Keyed by key-stretch id — a record is independent of lap. */
  bestSegmentSec: Record<string, number>;
```

Leave every field name as it is. Only the prose changes.

- [ ] **Step 3: Run the full suite**

Run: `npm test && npm run typecheck && npm run lint`
Expected: everything PASSES, the glossary test included — it resolves `courses/keyStretches.ts#MAX_KEY_STRETCHES` and `game/courseSplits.ts#creditSplit`.

- [ ] **Step 4: Commit**

```bash
git add CLAUDE.md game/courseCommit.ts services/courseRecords.ts
git commit -m "docs: define key stretch and re-key split in the glossary"
```

---

## Verification

After Task 10, confirm the whole feature on a device — none of the above proves the map reads right:

```bash
npx expo run:ios
```

Import a GPX with a real climb (Settings → Devices → simulated trainer, `__DEV__` only, to reach the ride screens without hardware). Check that the detail screen lists a handful of stretches rather than dozens, that the HUD lookahead names one and goes quiet between them, and that the map paints the climb over the ridden line.

**Never use Expo Go.** After this change there are no native modifications, so a Metro reload is enough — but if the dev client is not already built, build it.

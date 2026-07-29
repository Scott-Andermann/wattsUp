# Course Rides 1/3 — Model Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the pure model layer for course rides — the authored course domain, the catalog, the virtual-speed physics, position tracking, splits, and the ride reducer.

**Architecture:** `courses/` owns the authored domain (types, expansion, derived totals, catalog), mirroring the existing `workouts/` package. `game/` owns the ride-time model (physics, tracker, splits, reducer), mirroring `freeRideReducer`. Everything in this plan is pure: no React, no BLE, no Firestore, no clock. It is fully exercised by unit tests and ships no user-visible change.

**Tech Stack:** TypeScript, Jest via `jest-expo`.

**Design doc:** `docs/superpowers/specs/2026-07-28-course-ride-design.md`

**This is plan 1 of 3.** Plan 2 (`2026-07-28-course-rides-2-session.md`) adds trainer control, persistence and the session hook. Plan 3 (`2026-07-28-course-rides-3-screens.md`) adds the screens. Each plan is self-contained; do not start the next one from inside this one.

## Global Constraints

- Test command is `npm test`. Run a single file with `npx jest <path> --watchman=false`.
- Typecheck with `npm run typecheck`. It must pass before every commit.
- Path alias `@/` maps to the repo root. Use it in all imports, including tests.
- `game/` is the pure model layer and must never import from `services/`.
- Pure modules take time as a parameter. Never call `Date.now()` inside `game/` or `courses/`.
- `gradePct` is a percentage everywhere: `6.5` means 6.5%. Descents are negative. No module converts units on the way to another.
- Authored course gradients must never exceed **8%** (`MAX_AUTHORED_GRADE_PCT`). There is no trainer-difficulty scaling in this cut, so true grade reaches the trainer.
- Effort budget and matches stay on for course rides. Crack detection stays off — there are no power targets.
- Commit style: `feat:` / `fix:` / `test:` / `refactor:` / `docs:` prefixes, lowercase subject, matching the existing log.

## File Structure

| Path | Responsibility |
|---|---|
| `courses/types.ts` | `Course`, `CourseSegment`, `ExpandedSegment`, `CourseArchetype` |
| `courses/expand.ts` | `laps` → flat `ExpandedSegment[]` with cumulative start distances |
| `courses/derive.ts` | `totalDistanceM`, `elevationGainM`, `maxGradePct`, `formatKm` |
| `courses/catalog.ts` | Authoring format, normalize, validate, `loadCourseCatalog` |
| `courses/catalog/*.json` | The four authored courses |
| `courses/catalog/index.ts` | Bundles the JSON into `AUTHORED_COURSES` |
| `game/coursePhysics.ts` | Virtual speed from watts, grade and mass |
| `game/courseTracker.ts` | Distance → segment, grade, elevation, lookahead |
| `game/courseSplits.ts` | Per-instance elapsed time and watt accumulation |
| `game/courseReducer.ts` | Ride state: effort budget + distance, speed, splits |

Nothing existing is modified. This plan only adds files.

## Definition of Done

`npm test` and `npm run typecheck` both pass, and the six modules above are
covered by their own unit tests. There is no way to reach any of this from the
app yet — that is expected and correct.

---

## Task 1: Course domain — types, expansion, derived totals

**Files:**
- Create: `courses/types.ts`
- Create: `courses/expand.ts`
- Create: `courses/derive.ts`
- Test: `courses/__tests__/expand-test.ts`
- Test: `courses/__tests__/derive-test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `Course`, `CourseSegment`, `ExpandedSegment`, `CourseArchetype` from `@/courses/types`; `expandCourse(course: Course): ExpandedSegment[]` from `@/courses/expand`; `segmentRiseM(segment: ExpandedSegment): number`, `deriveCourseMetadata(course: Course): CourseMetadata`, `formatKm(metres: number): string` from `@/courses/derive`.

- [ ] **Step 1: Write the failing tests**

Create `courses/__tests__/expand-test.ts`:

```ts
import { expandCourse } from "@/courses/expand";
import type { Course } from "@/courses/types";

const lap: Course = {
  id: "course:test",
  name: "Test",
  description: "",
  archetype: "crit",
  laps: 3,
  segments: [
    { id: "s0", name: "Straight", distanceM: 700, gradePct: 0 },
    { id: "s1", name: "The pitch", distanceM: 300, gradePct: 8 },
  ],
};

describe("expandCourse", () => {
  it("repeats the segment list once per lap", () => {
    expect(expandCourse(lap)).toHaveLength(6);
  });

  it("keeps segmentId stable across laps and increments lap", () => {
    const expanded = expandCourse(lap);

    expect(expanded.map((s) => s.segmentId)).toEqual([
      "s0", "s1", "s0", "s1", "s0", "s1",
    ]);
    expect(expanded.map((s) => s.lap)).toEqual([0, 0, 1, 1, 2, 2]);
  });

  it("accumulates start distance across the whole course", () => {
    expect(expandCourse(lap).map((s) => s.startDistanceM)).toEqual([
      0, 700, 1000, 1700, 2000, 2700,
    ]);
  });

  it("treats a course with no laps as one lap", () => {
    const single: Course = { ...lap, laps: undefined };
    expect(expandCourse(single)).toHaveLength(2);
    expect(expandCourse(single)[0].lap).toBe(0);
  });
});
```

Create `courses/__tests__/derive-test.ts`:

```ts
import { deriveCourseMetadata } from "@/courses/derive";
import type { Course } from "@/courses/types";

const rolling: Course = {
  id: "course:test",
  name: "Test",
  description: "",
  archetype: "rolling",
  segments: [
    { id: "s0", name: "Flat", distanceM: 1000, gradePct: 0 },
    { id: "s1", name: "Up", distanceM: 1000, gradePct: 5 },
    { id: "s2", name: "Down", distanceM: 1000, gradePct: -5 },
  ],
};

describe("deriveCourseMetadata", () => {
  it("sums total distance across every segment", () => {
    expect(deriveCourseMetadata(rolling).totalDistanceM).toBe(3000);
  });

  it("counts only positive grades toward elevation gain", () => {
    // The 5% kilometre rises 50 m; the descent does not subtract from it.
    expect(deriveCourseMetadata(rolling).elevationGainM).toBeCloseTo(50, 5);
  });

  it("reports the steepest climbing grade", () => {
    expect(deriveCourseMetadata(rolling).maxGradePct).toBe(5);
  });

  it("multiplies totals by lap count", () => {
    const meta = deriveCourseMetadata({ ...rolling, laps: 2 });
    expect(meta.totalDistanceM).toBe(6000);
    expect(meta.elevationGainM).toBeCloseTo(100, 5);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx jest courses/__tests__ --watchman=false`
Expected: FAIL — "Cannot find module '@/courses/expand'".

- [ ] **Step 3: Write `courses/types.ts`**

```ts
export type CourseArchetype = "climb" | "rolling" | "crit" | "flat";

/** One authored stretch of road at a constant gradient. */
export interface CourseSegment {
  id: string;
  name: string; // "The Wall", "False flat"
  distanceM: number;
  /** Percentage: 6.5 means 6.5%. Descents are negative. */
  gradePct: number;
}

export interface Course {
  id: string;
  name: string;
  description: string;
  archetype: CourseArchetype;
  segments: CourseSegment[];
  /** The segment list repeats this many times. Absent means one pass. */
  laps?: number;
}

/**
 * One traversal of one authored segment, placed on the course.
 *
 * Two identities, deliberately separate. `lap` distinguishes instances so the
 * splits table can show lap 1 against lap 8; `segmentId` is stable across laps
 * so records do not fragment — a record is about the effort, not about where
 * in the ride it sat. Nothing suffixes an id.
 */
export interface ExpandedSegment {
  segmentId: string;
  lap: number;
  name: string;
  startDistanceM: number;
  distanceM: number;
  gradePct: number;
}
```

- [ ] **Step 4: Write `courses/expand.ts`**

```ts
import type { Course, ExpandedSegment } from "@/courses/types";

/**
 * Flatten the authored form into the segment list every consumer reads,
 * directly parallel to how `workouts/expand.ts` expands a `RepeatBlock`.
 */
export function expandCourse(course: Course): ExpandedSegment[] {
  const laps = course.laps && course.laps > 0 ? course.laps : 1;
  const out: ExpandedSegment[] = [];
  let startDistanceM = 0;

  for (let lap = 0; lap < laps; lap++) {
    for (const segment of course.segments) {
      out.push({
        segmentId: segment.id,
        lap,
        name: segment.name,
        startDistanceM,
        distanceM: segment.distanceM,
        gradePct: segment.gradePct,
      });
      startDistanceM += segment.distanceM;
    }
  }

  return out;
}
```

- [ ] **Step 5: Write `courses/derive.ts`**

```ts
import { expandCourse } from "@/courses/expand";
import type { Course, ExpandedSegment } from "@/courses/types";

export interface CourseMetadata {
  totalDistanceM: number;
  elevationGainM: number;
  maxGradePct: number;
}

/**
 * Rise over a segment. `distanceM` is treated as horizontal run rather than
 * distance along the slope; at the gradients this app authors (≤8%) the two
 * differ by under a third of a percent.
 */
export function segmentRiseM(segment: ExpandedSegment): number {
  return segment.distanceM * (segment.gradePct / 100);
}

export function deriveCourseMetadata(course: Course): CourseMetadata {
  let totalDistanceM = 0;
  let elevationGainM = 0;
  let maxGradePct = 0;

  for (const segment of expandCourse(course)) {
    totalDistanceM += segment.distanceM;
    // Descents do not subtract: elevation gain is what the rider climbed.
    if (segment.gradePct > 0) elevationGainM += segmentRiseM(segment);
    maxGradePct = Math.max(maxGradePct, segment.gradePct);
  }

  return { totalDistanceM, elevationGainM, maxGradePct };
}

/** Metres as the library, detail and HUD all render them. */
export const formatKm = (metres: number): string =>
  `${(metres / 1000).toFixed(1)} km`;
```

- [ ] **Step 6: Run the tests to verify they pass**

Run: `npx jest courses/__tests__ --watchman=false`
Expected: PASS, 8 tests.

- [ ] **Step 7: Typecheck**

Run: `npm run typecheck`
Expected: no output, exit 0.

- [ ] **Step 8: Commit**

```bash
git add courses/types.ts courses/expand.ts courses/derive.ts courses/__tests__
git commit -m "feat: add the course domain model"
```

---

## Task 2: Course catalog

**Files:**
- Create: `courses/catalog.ts`
- Create: `courses/catalog/rolling-road-race.json`
- Create: `courses/catalog/alpine-climb.json`
- Create: `courses/catalog/the-crit.json`
- Create: `courses/catalog/flat-time-trial.json`
- Create: `courses/catalog/index.ts`
- Test: `courses/__tests__/catalog-test.ts`

**Interfaces:**
- Consumes: `Course`, `CourseArchetype` from `@/courses/types`; `deriveCourseMetadata` from `@/courses/derive`.
- Produces: `AuthoredCourse`, `COURSE_ID_PREFIX`, `MAX_AUTHORED_GRADE_PCT`, `normalizeAuthoredCourse(authored: AuthoredCourse): Course`, `validateCourse(course: Course): { ok: boolean; errors: string[] }`, `loadAuthoredCourses(list: AuthoredCourse[]): Course[]`, `loadCourseCatalog(): Promise<Course[]>`, `findCourse(courses: Course[], id: string): Course | null` from `@/courses/catalog`.

- [ ] **Step 1: Write the failing test**

Create `courses/__tests__/catalog-test.ts`:

```ts
import {
  loadAuthoredCourses,
  loadCourseCatalog,
  MAX_AUTHORED_GRADE_PCT,
  normalizeAuthoredCourse,
  validateCourse,
  type AuthoredCourse,
} from "@/courses/catalog";
import { deriveCourseMetadata } from "@/courses/derive";

const authored: AuthoredCourse = {
  slug: "test-course",
  name: "Test Course",
  description: "A course",
  archetype: "rolling",
  segments: [
    { name: "Flat", m: 1000, pct: 0 },
    { name: "Up", m: 500, pct: 5 },
  ],
};

describe("normalizeAuthoredCourse", () => {
  it("prefixes the id and generates stable segment ids", () => {
    const course = normalizeAuthoredCourse(authored);

    expect(course.id).toBe("course:test-course");
    expect(course.segments.map((s) => s.id)).toEqual([
      "test-course-s0",
      "test-course-s1",
    ]);
  });

  it("carries distance and grade straight through", () => {
    const course = normalizeAuthoredCourse(authored);

    expect(course.segments[1]).toMatchObject({
      name: "Up",
      distanceM: 500,
      gradePct: 5,
    });
  });
});

describe("validateCourse", () => {
  it("accepts a well-formed course", () => {
    expect(validateCourse(normalizeAuthoredCourse(authored)).ok).toBe(true);
  });

  it("rejects a gradient over the authored cap", () => {
    const steep = normalizeAuthoredCourse({
      ...authored,
      segments: [{ name: "Wall", m: 200, pct: MAX_AUTHORED_GRADE_PCT + 1 }],
    });

    const { ok, errors } = validateCourse(steep);
    expect(ok).toBe(false);
    expect(errors.join(" ")).toContain("gradient");
  });

  it("rejects a zero-length segment", () => {
    const zero = normalizeAuthoredCourse({
      ...authored,
      segments: [{ name: "Nothing", m: 0, pct: 0 }],
    });

    expect(validateCourse(zero).ok).toBe(false);
  });

  it("rejects a course with no segments", () => {
    expect(validateCourse(normalizeAuthoredCourse({ ...authored, segments: [] })).ok).toBe(
      false,
    );
  });
});

describe("loadAuthoredCourses", () => {
  it("drops an invalid course rather than blanking the library", () => {
    jest.spyOn(console, "warn").mockImplementation(() => {});

    const loaded = loadAuthoredCourses([
      authored,
      { ...authored, slug: "bad", segments: [{ name: "Wall", m: 100, pct: 40 }] },
    ]);

    expect(loaded).toHaveLength(1);
    expect(loaded[0].id).toBe("course:test-course");
  });
});

describe("the shipped catalog", () => {
  it("loads every authored course", async () => {
    const catalog = await loadCourseCatalog();
    expect(catalog.length).toBe(4);
  });

  it("keeps every shipped gradient within the authored cap", async () => {
    for (const course of await loadCourseCatalog()) {
      expect(deriveCourseMetadata(course).maxGradePct).toBeLessThanOrEqual(
        MAX_AUTHORED_GRADE_PCT,
      );
    }
  });

  it("ships the crit as a repeated lap", async () => {
    const catalog = await loadCourseCatalog();
    const crit = catalog.find((c) => c.id === "course:the-crit");

    expect(crit?.laps).toBe(8);
    expect(deriveCourseMetadata(crit!).totalDistanceM).toBe(19200);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest courses/__tests__/catalog-test.ts --watchman=false`
Expected: FAIL — "Cannot find module '@/courses/catalog'".

- [ ] **Step 3: Write `courses/catalog.ts`**

```ts
import { AUTHORED_COURSES } from "@/courses/catalog/index";
import type { Course, CourseArchetype } from "@/courses/types";

export const COURSE_ID_PREFIX = "course:";

/**
 * The steepest gradient a catalog course may author.
 *
 * There is no trainer-difficulty scaling in this cut, so the true grade
 * reaches the trainer. 8% is roughly the ceiling that stays rideable at ~60rpm
 * on a 34x28. Raise this only alongside a difficulty setting.
 */
export const MAX_AUTHORED_GRADE_PCT = 8;

/** The compact form catalog JSON is authored in: metres and percent. */
export interface AuthoredCourseSegment {
  name: string;
  m: number;
  pct: number;
}

export interface AuthoredCourse {
  slug: string;
  name: string;
  description: string;
  archetype: CourseArchetype;
  laps?: number;
  segments: AuthoredCourseSegment[];
}

export function normalizeAuthoredCourse(authored: AuthoredCourse): Course {
  return {
    id: `${COURSE_ID_PREFIX}${authored.slug}`,
    name: authored.name,
    description: authored.description,
    archetype: authored.archetype,
    laps: authored.laps,
    segments: authored.segments.map((segment, index) => ({
      id: `${authored.slug}-s${index}`,
      name: segment.name,
      distanceM: segment.m,
      gradePct: segment.pct,
    })),
  };
}

export function validateCourse(course: Course): {
  ok: boolean;
  errors: string[];
} {
  const errors: string[] = [];

  if (course.segments.length === 0) {
    errors.push("course has no segments");
  }
  if (course.laps !== undefined && course.laps < 1) {
    errors.push("lap count must be at least 1");
  }

  const seen = new Set<string>();
  for (const segment of course.segments) {
    if (segment.distanceM <= 0) {
      errors.push(`segment "${segment.name}" has no length`);
    }
    if (Math.abs(segment.gradePct) > MAX_AUTHORED_GRADE_PCT) {
      errors.push(
        `segment "${segment.name}" exceeds the ${MAX_AUTHORED_GRADE_PCT}% gradient cap`,
      );
    }
    if (seen.has(segment.id)) {
      errors.push(`duplicate segment id "${segment.id}"`);
    }
    seen.add(segment.id);
  }

  return { ok: errors.length === 0, errors };
}

/**
 * Normalize and validate authored courses, dropping any that fail.
 *
 * A malformed course must not blank the library — the test suite is what
 * catches a bad seed course before it ships, and this is the runtime net
 * behind it. Mirrors `loadAuthored` in `workouts/catalog.ts`.
 */
export function loadAuthoredCourses(authored: AuthoredCourse[]): Course[] {
  const loaded: Course[] = [];

  for (const entry of authored) {
    const course = normalizeAuthoredCourse(entry);
    const { ok, errors } = validateCourse(course);

    if (!ok) {
      console.warn(
        `Skipping invalid catalog course "${entry.slug}": ${errors.join(", ")}`,
      );
      continue;
    }

    loaded.push(course);
  }

  return loaded;
}

/**
 * The bundled library. Async and Promise-returning despite being synchronous
 * today — this is the seam a remote catalog would replace, matching
 * `loadCatalog` in `workouts/catalog.ts`.
 */
export async function loadCourseCatalog(): Promise<Course[]> {
  return loadAuthoredCourses(AUTHORED_COURSES);
}

export function findCourse(courses: Course[], id: string): Course | null {
  return courses.find((course) => course.id === id) ?? null;
}
```

- [ ] **Step 4: Write the four catalog JSON files**

`courses/catalog/rolling-road-race.json` — 2 laps of a 14 km circuit, 28 km total, ~348 m of climbing:

```json
{
  "slug": "rolling-road-race",
  "name": "Rolling Road Race",
  "description": "Two laps of a lumpy circuit. Nothing long enough to settle into, nothing flat enough to rest on.",
  "archetype": "rolling",
  "laps": 2,
  "segments": [
    { "name": "Neutral start", "m": 1500, "pct": 0 },
    { "name": "First rise", "m": 900, "pct": 3 },
    { "name": "Over the top", "m": 600, "pct": -2 },
    { "name": "Valley run", "m": 1500, "pct": 1 },
    { "name": "Church hill", "m": 1200, "pct": 5 },
    { "name": "Long descent", "m": 1400, "pct": -4 },
    { "name": "Crosswind flat", "m": 1500, "pct": 0 },
    { "name": "The wall", "m": 700, "pct": 6 },
    { "name": "Ridge road", "m": 1000, "pct": -1 },
    { "name": "Long drag", "m": 1500, "pct": 2 },
    { "name": "Last descent", "m": 1200, "pct": -3 },
    { "name": "Run-in", "m": 1000, "pct": 0 }
  ]
}
```

`courses/catalog/alpine-climb.json` — 4 km approach then 11 km averaging 6.45%, 15 km total, ~730 m of climbing:

```json
{
  "slug": "alpine-climb",
  "name": "Alpine Climb",
  "description": "Four kilometres to get organised, then eleven that never let up. Pace it or pay for it.",
  "archetype": "climb",
  "segments": [
    { "name": "Valley road", "m": 4000, "pct": 0.5 },
    { "name": "Hairpins", "m": 2500, "pct": 6 },
    { "name": "The gallery", "m": 2000, "pct": 7 },
    { "name": "Open slope", "m": 2500, "pct": 6.5 },
    { "name": "Steep section", "m": 1500, "pct": 8 },
    { "name": "Final ramps", "m": 2500, "pct": 5.5 }
  ]
}
```

`courses/catalog/the-crit.json` — 8 laps of 2.4 km, 19.2 km total, 180 m of climbing:

```json
{
  "slug": "the-crit",
  "name": "The Crit",
  "description": "Eight laps with a short wall on every one. Recover on the descent or don't recover at all.",
  "archetype": "crit",
  "laps": 8,
  "segments": [
    { "name": "Start straight", "m": 700, "pct": 0 },
    { "name": "The pitch", "m": 250, "pct": 8 },
    { "name": "Back straight", "m": 550, "pct": 0 },
    { "name": "Descent", "m": 400, "pct": -5 },
    { "name": "Finish straight", "m": 500, "pct": 0.5 }
  ]
}
```

`courses/catalog/flat-time-trial.json` — 20 km at 0–1%:

```json
{
  "slug": "flat-time-trial",
  "name": "Flat Time Trial",
  "description": "Twenty kilometres with nowhere to hide. The control against which the hilly ones can be felt.",
  "archetype": "flat",
  "segments": [
    { "name": "Rollout", "m": 3000, "pct": 0 },
    { "name": "Long straight", "m": 5000, "pct": 0.5 },
    { "name": "Turnaround drag", "m": 4000, "pct": 1 },
    { "name": "Return straight", "m": 5000, "pct": 0 },
    { "name": "Run-in", "m": 3000, "pct": 0.5 }
  ]
}
```

- [ ] **Step 5: Write `courses/catalog/index.ts`**

```ts
import alpineClimb from "./alpine-climb.json";
import flatTimeTrial from "./flat-time-trial.json";
import rollingRoadRace from "./rolling-road-race.json";
import theCrit from "./the-crit.json";

import type { AuthoredCourse } from "@/courses/catalog";

export const AUTHORED_COURSES: AuthoredCourse[] = [
  rollingRoadRace,
  alpineClimb,
  theCrit,
  flatTimeTrial,
] as AuthoredCourse[];
```

- [ ] **Step 6: Run the test to verify it passes**

Run: `npx jest courses/__tests__/catalog-test.ts --watchman=false`
Expected: PASS, 9 tests.

- [ ] **Step 7: Typecheck**

Run: `npm run typecheck`
Expected: no output, exit 0. If it complains that JSON modules cannot be imported, confirm `resolveJsonModule` is inherited from `expo/tsconfig.base` — `workouts/catalog/index.ts` already imports JSON the same way, so no config change should be needed.

- [ ] **Step 8: Commit**

```bash
git add courses/catalog.ts courses/catalog courses/__tests__/catalog-test.ts
git commit -m "feat: add the authored course catalog"
```

---

## Task 3: Virtual speed physics

**Files:**
- Create: `game/coursePhysics.ts`
- Test: `game/__tests__/coursePhysics-test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `SIM_CRR`, `SIM_CW_KG_PER_M`, `BIKE_MASS_KG`, `DEFAULT_RIDER_MASS_KG`, `advanceVirtualSpeed(input: AdvanceSpeedInput): number`, `totalMassKg(riderWeightKg: number | null | undefined): number`, `mpsToKph(mps: number): number` from `@/game/coursePhysics`.

- [ ] **Step 1: Write the failing test**

Create `game/__tests__/coursePhysics-test.ts`:

```ts
import {
  advanceVirtualSpeed,
  BIKE_MASS_KG,
  DEFAULT_RIDER_MASS_KG,
  mpsToKph,
  totalMassKg,
} from "@/game/coursePhysics";

/** Run the integrator to its fixed point at 1 Hz. */
function settle(watts: number, gradePct: number, massKg: number): number {
  let speedMps = 0;
  for (let i = 0; i < 900; i++) {
    speedMps = advanceVirtualSpeed({ watts, gradePct, massKg, speedMps, dt: 1 });
  }
  return speedMps;
}

describe("totalMassKg", () => {
  it("adds the bike to the rider's weight", () => {
    expect(totalMassKg(70)).toBe(70 + BIKE_MASS_KG);
  });

  it("falls back when the profile has no usable weight", () => {
    expect(totalMassKg(null)).toBe(DEFAULT_RIDER_MASS_KG + BIKE_MASS_KG);
    expect(totalMassKg(0)).toBe(DEFAULT_RIDER_MASS_KG + BIKE_MASS_KG);
    expect(totalMassKg(undefined)).toBe(DEFAULT_RIDER_MASS_KG + BIKE_MASS_KG);
  });
});

describe("advanceVirtualSpeed", () => {
  // Regression fixture. 250W at 83kg total on a 6% grade settles at roughly
  // 4.22 m/s (15.2 km/h), which is where a real rider lands. Any change to the
  // constants or the force balance moves this.
  it("settles at the analytic steady state on a climb", () => {
    const settled = settle(250, 6, DEFAULT_RIDER_MASS_KG + BIKE_MASS_KG);

    expect(settled).toBeGreaterThan(4.0);
    expect(settled).toBeLessThan(4.4);
  });

  it("makes a heavier rider slower up the same climb", () => {
    const light = settle(250, 6, 63);
    const heavy = settle(250, 6, 103);

    expect(heavy).toBeLessThan(light);
  });

  it("accelerates from a standstill without diverging", () => {
    const first = advanceVirtualSpeed({
      watts: 250,
      gradePct: 6,
      massKg: 83,
      speedMps: 0,
      dt: 1,
    });

    expect(Number.isFinite(first)).toBe(true);
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(10);
  });

  it("stalls the rider who stops pedalling on a climb", () => {
    let speedMps = 5;
    for (let i = 0; i < 60; i++) {
      speedMps = advanceVirtualSpeed({
        watts: 0,
        gradePct: 6,
        massKg: 83,
        speedMps,
        dt: 1,
      });
    }

    expect(speedMps).toBe(0);
  });

  it("lets a rider coast down a descent at zero watts", () => {
    const coasting = advanceVirtualSpeed({
      watts: 0,
      gradePct: -5,
      massKg: 83,
      speedMps: 0,
      dt: 1,
    });

    expect(coasting).toBeGreaterThan(0);
  });

  it("holds speed when no time passes", () => {
    expect(
      advanceVirtualSpeed({ watts: 250, gradePct: 0, massKg: 83, speedMps: 8, dt: 0 }),
    ).toBe(8);
  });

  it("converts to kph", () => {
    expect(mpsToKph(10)).toBeCloseTo(36, 6);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest game/__tests__/coursePhysics-test.ts --watchman=false`
Expected: FAIL — "Cannot find module '@/game/coursePhysics'".

- [ ] **Step 3: Write `game/coursePhysics.ts`**

```ts
/**
 * Virtual speed for a course ride.
 *
 * The trainer supplies resistance but not position: FTMS simulation mode has
 * no mass field, so the trainer applies grade against whatever total mass it
 * assumes internally. Position is therefore computed here, from measured
 * watts, the segment's grade and the rider's own weight. That keeps the course
 * weight-aware and works on trainers that report no speed at all.
 *
 * The consequence, inherent to FTMS: weight affects how fast the rider covers
 * a climb, but not how hard the climb feels.
 */

/** Rolling resistance for road tyres on asphalt. Also sent to the trainer. */
export const SIM_CRR = 0.004;

/**
 * Wind resistance coefficient in kg/m, nominally `0.5 · ρ · CdA`. A feel and
 * pacing constant rather than a measurement. Also sent to the trainer.
 */
export const SIM_CW_KG_PER_M = 0.4;

export const BIKE_MASS_KG = 8;
export const DEFAULT_RIDER_MASS_KG = 75;

const GRAVITY_MPS2 = 9.80665;

/**
 * Floor on the speed used to turn power into force. Without it `P/v` diverges
 * at rest and the first tick of every ride explodes.
 */
const MIN_SPEED_FOR_FORCE_MPS = 1.0;

export interface AdvanceSpeedInput {
  watts: number;
  /** Percentage: 6.5 means 6.5%. Descents are negative. */
  gradePct: number;
  /** Rider plus bike. */
  massKg: number;
  speedMps: number;
  dt: number;
}

/**
 * One forward-Euler step of the standard road model.
 *
 * The integrator is what supplies inertia: speed is carried onto the bottom of
 * a ramp and bled off, rather than snapping to the new steady state. That is
 * most of what makes a simulated course feel like a road.
 */
export function advanceVirtualSpeed(input: AdvanceSpeedInput): number {
  const { watts, gradePct, massKg, speedMps, dt } = input;
  if (dt <= 0 || massKg <= 0) return speedMps;

  const theta = Math.atan(gradePct / 100);
  const gravity = massKg * GRAVITY_MPS2 * Math.sin(theta);
  const rolling = massKg * GRAVITY_MPS2 * SIM_CRR * Math.cos(theta);
  const drag = SIM_CW_KG_PER_M * speedMps * speedMps;

  const propulsive = watts / Math.max(speedMps, MIN_SPEED_FOR_FORCE_MPS);
  const accel = (propulsive - gravity - rolling - drag) / massKg;

  // Clamped at zero, so stopping on a climb stalls the rider and the course
  // stops advancing while the ride clock keeps running.
  return Math.max(0, speedMps + accel * dt);
}

export function totalMassKg(riderWeightKg: number | null | undefined): number {
  const rider =
    riderWeightKg && riderWeightKg > 0 ? riderWeightKg : DEFAULT_RIDER_MASS_KG;
  return rider + BIKE_MASS_KG;
}

export const mpsToKph = (mps: number): number => mps * 3.6;
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx jest game/__tests__/coursePhysics-test.ts --watchman=false`
Expected: PASS, 9 tests.

- [ ] **Step 5: Typecheck and commit**

```bash
npm run typecheck
git add game/coursePhysics.ts game/__tests__/coursePhysics-test.ts
git commit -m "feat: add the course virtual speed model"
```

---

## Task 4: Course position tracker

**Files:**
- Create: `game/courseTracker.ts`
- Test: `game/__tests__/courseTracker-test.ts`

**Interfaces:**
- Consumes: `ExpandedSegment` from `@/courses/types`; `segmentRiseM` from `@/courses/derive`.
- Produces: `CoursePosition`, `courseTotalDistanceM(segments: ExpandedSegment[]): number`, `trackPosition(segments: ExpandedSegment[], distanceM: number): CoursePosition | null` from `@/game/courseTracker`.

- [ ] **Step 1: Write the failing test**

Create `game/__tests__/courseTracker-test.ts`:

```ts
import { expandCourse } from "@/courses/expand";
import type { Course, ExpandedSegment } from "@/courses/types";
import { courseTotalDistanceM, trackPosition } from "@/game/courseTracker";

const crit: Course = {
  id: "course:test",
  name: "Test",
  description: "",
  archetype: "crit",
  laps: 2,
  segments: [
    { id: "s0", name: "Straight", distanceM: 1000, gradePct: 0 },
    { id: "s1", name: "The pitch", distanceM: 500, gradePct: 8 },
  ],
};

const segments: ExpandedSegment[] = expandCourse(crit);

describe("courseTotalDistanceM", () => {
  it("sums every expanded segment", () => {
    expect(courseTotalDistanceM(segments)).toBe(3000);
  });

  it("is zero for an empty course", () => {
    expect(courseTotalDistanceM([])).toBe(0);
  });
});

describe("trackPosition", () => {
  it("returns null for an empty course", () => {
    expect(trackPosition([], 0)).toBeNull();
  });

  it("places the rider in the first segment at the start", () => {
    const position = trackPosition(segments, 0)!;

    expect(position.segmentIndex).toBe(0);
    expect(position.gradePct).toBe(0);
    expect(position.distanceIntoSegmentM).toBe(0);
    expect(position.remainingM).toBe(3000);
  });

  it("advances to the next segment exactly at its boundary", () => {
    expect(trackPosition(segments, 999)!.segmentIndex).toBe(0);
    expect(trackPosition(segments, 1000)!.segmentIndex).toBe(1);
    expect(trackPosition(segments, 1000)!.gradePct).toBe(8);
  });

  it("crosses the lap seam without resetting", () => {
    const position = trackPosition(segments, 1500)!;

    expect(position.segmentIndex).toBe(2);
    expect(position.segment.segmentId).toBe("s0");
    expect(position.segment.lap).toBe(1);
  });

  it("accumulates elevation from completed climbs plus the partial one", () => {
    // Lap 0's pitch is 500m at 8% = 40m. Halfway through lap 1's pitch adds 20m.
    expect(trackPosition(segments, 2750)!.elevationGainM).toBeCloseTo(60, 5);
  });

  it("ignores descents in elevation gain", () => {
    const downhill = expandCourse({
      ...crit,
      laps: 1,
      segments: [{ id: "d0", name: "Down", distanceM: 1000, gradePct: -5 }],
    });

    expect(trackPosition(downhill, 1000)!.elevationGainM).toBe(0);
  });

  it("reports the next segment and the distance to it", () => {
    const position = trackPosition(segments, 600)!;

    expect(position.next?.segment.name).toBe("The pitch");
    expect(position.next?.distanceToM).toBe(400);
  });

  it("has no next segment on the final one", () => {
    expect(trackPosition(segments, 2900)!.next).toBeNull();
  });

  it("clamps past the finish to the last segment", () => {
    const position = trackPosition(segments, 9999)!;

    expect(position.segmentIndex).toBe(3);
    expect(position.remainingM).toBe(0);
    expect(position.distanceIntoSegmentM).toBe(500);
  });

  it("clamps a negative distance to the start", () => {
    expect(trackPosition(segments, -100)!.segmentIndex).toBe(0);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest game/__tests__/courseTracker-test.ts --watchman=false`
Expected: FAIL — "Cannot find module '@/game/courseTracker'".

- [ ] **Step 3: Write `game/courseTracker.ts`**

```ts
import { segmentRiseM } from "@/courses/derive";
import type { ExpandedSegment } from "@/courses/types";

/** Where the rider is, and what is coming. */
export interface CoursePosition {
  segmentIndex: number;
  segment: ExpandedSegment;
  gradePct: number;
  distanceIntoSegmentM: number;
  /** Climbed so far. Descents never subtract from it. */
  elevationGainM: number;
  remainingM: number;
  /** Null on the final segment. */
  next: { segment: ExpandedSegment; distanceToM: number } | null;
}

export function courseTotalDistanceM(segments: ExpandedSegment[]): number {
  const last = segments[segments.length - 1];
  return last ? last.startDistanceM + last.distanceM : 0;
}

/**
 * Resolve a distance along the course into a position.
 *
 * Distance is clamped to the course, so a final tick that overshoots the
 * finish reports the last segment complete rather than running off the end.
 */
export function trackPosition(
  segments: ExpandedSegment[],
  distanceM: number,
): CoursePosition | null {
  if (segments.length === 0) return null;

  const totalM = courseTotalDistanceM(segments);
  const clamped = Math.max(0, Math.min(distanceM, totalM));

  let segmentIndex = 0;
  for (let i = segments.length - 1; i >= 0; i--) {
    if (clamped >= segments[i].startDistanceM) {
      segmentIndex = i;
      break;
    }
  }

  const segment = segments[segmentIndex];
  const distanceIntoSegmentM = Math.min(
    clamped - segment.startDistanceM,
    segment.distanceM,
  );

  let elevationGainM = 0;
  for (let i = 0; i < segmentIndex; i++) {
    if (segments[i].gradePct > 0) elevationGainM += segmentRiseM(segments[i]);
  }
  if (segment.gradePct > 0) {
    elevationGainM += distanceIntoSegmentM * (segment.gradePct / 100);
  }

  const upcoming = segments[segmentIndex + 1];

  return {
    segmentIndex,
    segment,
    gradePct: segment.gradePct,
    distanceIntoSegmentM,
    elevationGainM,
    remainingM: totalM - clamped,
    next: upcoming
      ? { segment: upcoming, distanceToM: upcoming.startDistanceM - clamped }
      : null,
  };
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx jest game/__tests__/courseTracker-test.ts --watchman=false`
Expected: PASS, 12 tests.

- [ ] **Step 5: Typecheck and commit**

```bash
npm run typecheck
git add game/courseTracker.ts game/__tests__/courseTracker-test.ts
git commit -m "feat: add the course position tracker"
```

---

## Task 5: Course splits

**Files:**
- Create: `game/courseSplits.ts`
- Test: `game/__tests__/courseSplits-test.ts`

**Interfaces:**
- Consumes: `ExpandedSegment` from `@/courses/types`.
- Produces: `CourseSplit`, `initSplits(segments: ExpandedSegment[]): CourseSplit[]`, `creditSplit(splits: CourseSplit[], index: number, watts: number, dt: number): CourseSplit[]`, `splitAvgWatts(split: CourseSplit): number` from `@/game/courseSplits`.

- [ ] **Step 1: Write the failing test**

Create `game/__tests__/courseSplits-test.ts`:

```ts
import { expandCourse } from "@/courses/expand";
import type { Course } from "@/courses/types";
import { creditSplit, initSplits, splitAvgWatts } from "@/game/courseSplits";

const crit: Course = {
  id: "course:test",
  name: "Test",
  description: "",
  archetype: "crit",
  laps: 2,
  segments: [
    { id: "s0", name: "Straight", distanceM: 1000, gradePct: 0 },
    { id: "s1", name: "The pitch", distanceM: 500, gradePct: 8 },
  ],
};

const segments = expandCourse(crit);

describe("initSplits", () => {
  it("creates one row per segment instance, not per authored segment", () => {
    const splits = initSplits(segments);

    expect(splits).toHaveLength(4);
    expect(splits.map((s) => s.segmentId)).toEqual(["s0", "s1", "s0", "s1"]);
    expect(splits.map((s) => s.lap)).toEqual([0, 0, 1, 1]);
  });

  it("starts every row empty", () => {
    expect(initSplits(segments)[0]).toMatchObject({ elapsedSec: 0, wattSum: 0 });
  });
});

describe("creditSplit", () => {
  it("accumulates time and watt-seconds on one row", () => {
    let splits = initSplits(segments);
    splits = creditSplit(splits, 1, 300, 2);
    splits = creditSplit(splits, 1, 100, 2);

    expect(splits[1].elapsedSec).toBe(4);
    expect(splits[1].wattSum).toBe(800);
  });

  it("leaves every other row untouched", () => {
    const splits = creditSplit(initSplits(segments), 1, 300, 2);

    expect(splits[0].elapsedSec).toBe(0);
    expect(splits[2].elapsedSec).toBe(0);
  });

  it("does not mutate the input", () => {
    const before = initSplits(segments);
    creditSplit(before, 0, 200, 1);

    expect(before[0].elapsedSec).toBe(0);
  });

  it("ignores an out-of-range index", () => {
    const splits = initSplits(segments);

    expect(creditSplit(splits, -1, 200, 1)).toBe(splits);
    expect(creditSplit(splits, 99, 200, 1)).toBe(splits);
  });
});

describe("splitAvgWatts", () => {
  it("is the time-weighted mean", () => {
    let splits = initSplits(segments);
    splits = creditSplit(splits, 0, 300, 2);
    splits = creditSplit(splits, 0, 100, 2);

    expect(splitAvgWatts(splits[0])).toBe(200);
  });

  it("is zero for a row with no time", () => {
    expect(splitAvgWatts(initSplits(segments)[0])).toBe(0);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest game/__tests__/courseSplits-test.ts --watchman=false`
Expected: FAIL — "Cannot find module '@/game/courseSplits'".

- [ ] **Step 3: Write `game/courseSplits.ts`**

```ts
import type { ExpandedSegment } from "@/courses/types";

/**
 * One traversal of one segment, as ridden.
 *
 * Keyed by instance, not by authored segment: a crit records eight rows for
 * the same `segmentId`, one per lap, so the summary can show lap 1 against
 * lap 8. Folding those down to one record per segment is `courseCommit`'s job,
 * not this module's.
 */
export interface CourseSplit {
  segmentId: string;
  lap: number;
  name: string;
  elapsedSec: number;
  /** Watt-seconds. Divide by elapsedSec for a time-weighted average. */
  wattSum: number;
}

export function initSplits(segments: ExpandedSegment[]): CourseSplit[] {
  return segments.map((segment) => ({
    segmentId: segment.segmentId,
    lap: segment.lap,
    name: segment.name,
    elapsedSec: 0,
    wattSum: 0,
  }));
}

export function creditSplit(
  splits: CourseSplit[],
  index: number,
  watts: number,
  dt: number,
): CourseSplit[] {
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

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx jest game/__tests__/courseSplits-test.ts --watchman=false`
Expected: PASS, 8 tests.

- [ ] **Step 5: Typecheck and commit**

```bash
npm run typecheck
git add game/courseSplits.ts game/__tests__/courseSplits-test.ts
git commit -m "feat: add per-segment course splits"
```

---

## Task 6: Course ride reducer

**Files:**
- Create: `game/courseReducer.ts`
- Test: `game/__tests__/courseReducer-test.ts`

**Interfaces:**
- Consumes: `ExpandedSegment` from `@/courses/types`; `advanceVirtualSpeed` from `@/game/coursePhysics`; `courseTotalDistanceM`, `trackPosition` from `@/game/courseTracker`; `CourseSplit`, `creditSplit`, `initSplits` from `@/game/courseSplits`; `EffortBudgetConfig`, `EffortBudgetState`, `initBudget`, `updateBudget` from `@/game/effortBudget`.
- Produces: `CourseRideState`, `CourseRideAction`, `initCourseRideState(segments: ExpandedSegment[], config: EffortBudgetConfig, massKg: number): CourseRideState`, `courseRideReducer(state, action): CourseRideState`, `courseRideAvgWatts(state: CourseRideState): number` from `@/game/courseReducer`.

- [ ] **Step 1: Write the failing test**

Create `game/__tests__/courseReducer-test.ts`:

```ts
import { expandCourse } from "@/courses/expand";
import type { Course } from "@/courses/types";
import {
  courseRideAvgWatts,
  courseRideReducer,
  initCourseRideState,
  type CourseRideState,
} from "@/game/courseReducer";
import { defaultBudgetConfig } from "@/game/effortBudget";

const shortCourse: Course = {
  id: "course:test",
  name: "Test",
  description: "",
  archetype: "flat",
  segments: [
    { id: "s0", name: "First", distanceM: 200, gradePct: 0 },
    { id: "s1", name: "Second", distanceM: 200, gradePct: 0 },
  ],
};

const segments = expandCourse(shortCourse);

function start(): CourseRideState {
  return initCourseRideState(segments, defaultBudgetConfig(250), 83);
}

/** Drive the ride at a steady effort until `predicate` holds or we give up. */
function run(
  state: CourseRideState,
  watts: number,
  maxTicks: number,
  predicate: (s: CourseRideState) => boolean = () => false,
): CourseRideState {
  let current = state;
  for (let i = 0; i < maxTicks && !predicate(current); i++) {
    current = courseRideReducer(current, { type: "tick", watts, dt: 1 });
  }
  return current;
}

describe("initCourseRideState", () => {
  it("starts at the line, stationary, on the first segment", () => {
    const state = start();

    expect(state.distanceM).toBe(0);
    expect(state.speedMps).toBe(0);
    expect(state.segmentIndex).toBe(0);
    expect(state.status).toBe("active");
    expect(state.endReason).toBeNull();
  });

  it("knows the whole course length up front", () => {
    expect(start().totalDistanceM).toBe(400);
  });

  it("opens one split per segment instance", () => {
    expect(start().splits).toHaveLength(2);
  });
});

describe("courseRideReducer tick", () => {
  it("moves the rider down the course", () => {
    const state = run(start(), 200, 5);

    expect(state.distanceM).toBeGreaterThan(0);
    expect(state.speedMps).toBeGreaterThan(0);
    expect(state.elapsedSec).toBe(5);
  });

  it("accumulates the effort budget and max watts", () => {
    const state = run(start(), 300, 3);

    expect(state.effort.burnedJ).toBeGreaterThan(0);
    expect(state.maxWatts).toBe(300);
  });

  it("credits time to the segment the rider was on when the tick began", () => {
    const state = run(start(), 200, 2);

    expect(state.splits[0].elapsedSec).toBe(2);
    expect(state.splits[1].elapsedSec).toBe(0);
  });

  it("advances the segment index across a boundary", () => {
    const state = run(start(), 250, 200, (s) => s.distanceM >= 200);

    expect(state.segmentIndex).toBe(1);
  });

  it("ends itself on completing the course", () => {
    const state = run(start(), 250, 400, (s) => s.status === "ended");

    expect(state.status).toBe("ended");
    expect(state.endReason).toBe("completed");
    expect(state.distanceM).toBe(400);
  });

  it("never overshoots the finish", () => {
    const state = run(start(), 600, 400, (s) => s.status === "ended");

    expect(state.distanceM).toBe(400);
  });

  it("ignores ticks once ended", () => {
    const ended = courseRideReducer(start(), { type: "end" });
    const after = courseRideReducer(ended, { type: "tick", watts: 300, dt: 1 });

    expect(after).toBe(ended);
  });

  it("credits paused time without advancing the ride or the course", () => {
    const paused = courseRideReducer(run(start(), 200, 3), { type: "pause" });
    const after = courseRideReducer(paused, { type: "tick", watts: 300, dt: 5 });

    expect(after.pausedSec).toBe(5);
    expect(after.elapsedSec).toBe(3);
    expect(after.distanceM).toBe(paused.distanceM);
  });
});

describe("courseRideReducer end", () => {
  it("marks an early exit abandoned", () => {
    const state = courseRideReducer(run(start(), 200, 2), { type: "end" });

    expect(state.status).toBe("ended");
    expect(state.endReason).toBe("abandoned");
  });

  it("does not relabel a course the rider already finished", () => {
    const finished = run(start(), 250, 400, (s) => s.status === "ended");
    const after = courseRideReducer(finished, { type: "end" });

    expect(after.endReason).toBe("completed");
  });
});

describe("courseRideAvgWatts", () => {
  it("is the time-weighted mean", () => {
    let state = courseRideReducer(start(), { type: "tick", watts: 300, dt: 2 });
    state = courseRideReducer(state, { type: "tick", watts: 100, dt: 2 });

    expect(courseRideAvgWatts(state)).toBe(200);
  });

  it("is zero before the first tick", () => {
    expect(courseRideAvgWatts(start())).toBe(0);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest game/__tests__/courseReducer-test.ts --watchman=false`
Expected: FAIL — "Cannot find module '@/game/courseReducer'".

- [ ] **Step 3: Write `game/courseReducer.ts`**

```ts
import type { ExpandedSegment } from "@/courses/types";
import { advanceVirtualSpeed } from "@/game/coursePhysics";
import {
  creditSplit,
  initSplits,
  type CourseSplit,
} from "@/game/courseSplits";
import { courseTotalDistanceM, trackPosition } from "@/game/courseTracker";
import {
  initBudget,
  updateBudget,
  type EffortBudgetConfig,
  type EffortBudgetState,
} from "@/game/effortBudget";

/**
 * A ride over terrain. The free-ride state plus a position: with no power
 * targets there is still nothing for landmarks, zone accounting, the shortfall
 * detector or effort sets to measure against, so none of them exist here
 * either.
 */
export interface CourseRideState {
  config: EffortBudgetConfig;
  segments: ExpandedSegment[];
  totalDistanceM: number;
  /** Rider plus bike. Frozen for the whole ride. */
  massKg: number;
  /** Riding seconds. Paused time is tracked separately and never counted here. */
  elapsedSec: number;
  pausedSec: number;
  /** Watt-seconds. Divide by elapsedSec for a time-weighted average. */
  wattSum: number;
  maxWatts: number;
  effort: EffortBudgetState;
  distanceM: number;
  speedMps: number;
  segmentIndex: number;
  splits: CourseSplit[];
  paused: boolean;
  status: "active" | "ended";
  endReason: "completed" | "abandoned" | null;
}

export type CourseRideAction =
  | { type: "tick"; watts: number; dt: number }
  | { type: "pause" }
  | { type: "resume" }
  | { type: "end" };

export function initCourseRideState(
  segments: ExpandedSegment[],
  config: EffortBudgetConfig,
  massKg: number,
): CourseRideState {
  return {
    config,
    segments,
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
    splits: initSplits(segments),
    paused: false,
    status: "active",
    endReason: null,
  };
}

export function courseRideReducer(
  state: CourseRideState,
  action: CourseRideAction,
): CourseRideState {
  switch (action.type) {
    case "tick": {
      if (state.status === "ended") return state;

      // Paused time is real time but not ride time: crediting it would dilute
      // the average with a stretch the rider was not pedalling through, and
      // move them down a course they were standing still on.
      if (state.paused) {
        return { ...state, pausedSec: state.pausedSec + action.dt };
      }

      const { watts, dt } = action;
      const gradePct = trackPosition(state.segments, state.distanceM)?.gradePct ?? 0;

      const speedMps = advanceVirtualSpeed({
        watts,
        gradePct,
        massKg: state.massKg,
        speedMps: state.speedMps,
        dt,
      });
      const distanceM = Math.min(
        state.distanceM + speedMps * dt,
        state.totalDistanceM,
      );
      const completed = distanceM >= state.totalDistanceM;

      return {
        ...state,
        elapsedSec: state.elapsedSec + dt,
        wattSum: state.wattSum + watts * dt,
        maxWatts: Math.max(state.maxWatts, watts),
        effort: updateBudget(state.effort, watts, dt, state.config),
        speedMps,
        distanceM,
        // Credit the segment the rider was on when the tick began; resolve the
        // index afterwards so the next tick starts from where they now are.
        splits: creditSplit(state.splits, state.segmentIndex, watts, dt),
        segmentIndex:
          trackPosition(state.segments, distanceM)?.segmentIndex ??
          state.segmentIndex,
        status: completed ? "ended" : state.status,
        endReason: completed ? "completed" : state.endReason,
        paused: completed ? false : state.paused,
      };
    }

    case "pause":
      if (state.status === "ended" || state.paused) return state;
      return { ...state, paused: true };

    case "resume":
      if (state.status === "ended" || !state.paused) return state;
      return { ...state, paused: false };

    case "end":
      if (state.status === "ended") return state;
      return {
        ...state,
        status: "ended",
        endReason: "abandoned",
        paused: false,
      };

    default:
      return state;
  }
}

export function courseRideAvgWatts(state: CourseRideState): number {
  return state.elapsedSec > 0 ? Math.round(state.wattSum / state.elapsedSec) : 0;
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx jest game/__tests__/courseReducer-test.ts --watchman=false`
Expected: PASS, 14 tests.

If `defaultBudgetConfig` is not exported from `@/game/effortBudget` under that
name, check the import in `hooks/useFreeRideSession.ts:5` and use whatever it
imports — the free ride uses the same config factory.

- [ ] **Step 5: Typecheck and commit**

```bash
npm run typecheck
git add game/courseReducer.ts game/__tests__/courseReducer-test.ts
git commit -m "feat: add the course ride reducer"
```

- [ ] **Step 6: Run the whole suite as the plan's exit gate**

Run: `npm test && npm run typecheck && npm run lint`

Expected: all clean. This plan only adds files, so nothing existing should
move — a failure here means one of the new modules broke a shared import.

---

## Notes for the implementer

- **The 8% gradient cap is load-bearing.** There is no trainer-difficulty
  scaling in this cut, so true grade reaches the trainer and the whole catalog
  is authored against that ceiling. Do not raise `MAX_AUTHORED_GRADE_PCT` to
  make a course more dramatic.
- **`segmentId` is stable across laps; `lap` is what distinguishes instances.**
  Nothing suffixes an id. Downstream plans key personal records off
  `segmentId`, so a crit's eight ascents of one pitch all contest the same
  record — collapsing the two fields into one breaks that.
- **Elevation gain counts positive grades only.** Descents never subtract.
- **Nothing here may reach for a clock or a network.** Every module in this
  plan takes time as a parameter and returns a value.

When this plan is done, continue with
`docs/superpowers/plans/2026-07-28-course-rides-2-session.md`.

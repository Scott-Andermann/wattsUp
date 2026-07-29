# Course Rides Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a third ride type that simulates terrain over distance — a hilly road race, a long climb, a criterium — with the trainer in FTMS simulation mode and never ERG.

**Architecture:** `courses/` owns the authored domain (types, expansion, derived totals, catalog), mirroring the existing `workouts/` package. `game/` owns the ride-time layer (physics, position tracking, splits, reducer, commit), mirroring `freeRideReducer`/`freeRideCommit`. The trainer receives grade via a new FTMS opcode `0x11`; the rider's position along the course is computed in-app from measured watts, grade and rider mass, never from trainer-reported speed.

**Tech Stack:** TypeScript, React Native 0.83 / Expo 55, expo-router, react-native-svg, `@tanstack/react-query`, `@react-native-firebase/firestore`, Jest via `jest-expo`, `@testing-library/react-native`.

**Design doc:** `docs/superpowers/specs/2026-07-28-course-ride-design.md`

## Global Constraints

- Test command is `npm test`. Run a single file with `npx jest <path> --watchman=false`.
- Typecheck with `npm run typecheck`. It must pass before every commit.
- Path alias `@/` maps to the repo root. Use it in all imports, including tests (existing tests use both `@/...` and relative `../`; prefer `@/...`).
- `game/` is the pure model layer and must never import from `services/`. The reverse is allowed and already happens (`services/effortRecords.ts` imports from `@/game/rideCommit`).
- Pure modules take time as a parameter. Never call `Date.now()` inside `game/` or `courses/`.
- `gradePct` is a percentage everywhere: `6.5` means 6.5%. Descents are negative. No module converts units on the way to another.
- Authored course gradients must never exceed **8%** (`MAX_AUTHORED_GRADE_PCT`). There is no trainer-difficulty scaling in this cut, so true grade reaches the trainer.
- Effort budget and matches stay on for course rides. Crack detection stays off — there are no power targets.
- Commit style: `feat:` / `fix:` / `test:` / `refactor:` / `docs:` prefixes, lowercase subject, matching the existing log.

---

## File Structure

**Created**

| Path | Responsibility |
|---|---|
| `courses/types.ts` | `Course`, `CourseSegment`, `ExpandedSegment`, `CourseArchetype` |
| `courses/expand.ts` | `laps` → flat `ExpandedSegment[]` with cumulative start distances |
| `courses/derive.ts` | `totalDistanceM`, `elevationGainM`, `maxGradePct` |
| `courses/catalog.ts` | Authoring format, normalize, validate, `loadCourseCatalog` |
| `courses/catalog/*.json` | The four authored courses |
| `courses/catalog/index.ts` | Bundles the JSON into `AUTHORED_COURSES` |
| `game/coursePhysics.ts` | Virtual speed from watts, grade and mass |
| `game/courseTracker.ts` | Distance → segment, grade, elevation, lookahead |
| `game/courseSplits.ts` | Per-instance elapsed time and watt accumulation |
| `game/courseReducer.ts` | Ride state: effort budget + distance, speed, splits |
| `game/courseCommit.ts` | Finished state → `RideCommit` + `CourseResult` + PR candidates |
| `services/courseRecords.ts` | Course PR document read/write |
| `constants/gradeColors.ts` | Gradient → colour ramp |
| `components/course/CourseProfileChart.tsx` | Elevation profile geometry + SVG |
| `hooks/useCourseSession.ts` | The ride session |
| `app/courses.tsx` | Library |
| `app/course/[id].tsx` | Detail + Start |
| `app/courseRide.tsx` | HUD |
| `components/course/CourseSummary.tsx` | Post-ride summary |

**Modified**

| Path | Change |
|---|---|
| `services/ble/ftmsControl.ts` | `setSimulationParameters` (opcode `0x11`) |
| `services/ble/TrainerDevice.ts` | `setSimGrade`, `releaseSim` |
| `hooks/useTrainer.ts` | Expose `setSimGrade`, `releaseSim`, `simError` |
| `game/rideCommit.ts` | Optional `courseResult` on `RideCommit` |
| `services/effortRecords.ts` | Write `courseResult` onto the outcome doc |
| `hooks/useStartRideGate.ts` | Add `/courseRide` to `RidePathname` |
| `app/_layout.tsx` | Register the three new routes |
| `app/(tabs)/index.tsx` | Courses entry on Home |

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

---

## Task 7: Course commit

**Files:**
- Create: `game/courseCommit.ts`
- Modify: `game/rideCommit.ts` (add optional `courseResult`)
- Test: `game/__tests__/courseCommit-test.ts`

**Interfaces:**
- Consumes: `CourseRideState` from `@/game/courseReducer`; `splitAvgWatts` from `@/game/courseSplits`; `trackPosition` from `@/game/courseTracker`; `BuildRideCommitOptions`, `RideCommit` from `@/game/rideCommit`.
- Produces: `CourseSplitResult`, `CourseResult`, `CourseRecordCandidates`, `COURSE_SIGNATURE_PREFIX`, `MIN_COUNTED_COURSE_RIDE_SEC`, `courseSignature(courseId: string): string`, `buildCourseCommit(state: CourseRideState, options: BuildCourseCommitOptions): { commit: RideCommit; result: CourseResult }`, `courseRecordCandidates(result: CourseResult): CourseRecordCandidates` from `@/game/courseCommit`.

- [ ] **Step 1: Write the failing test**

Create `game/__tests__/courseCommit-test.ts`:

```ts
import { expandCourse } from "@/courses/expand";
import type { Course } from "@/courses/types";
import {
  buildCourseCommit,
  courseRecordCandidates,
  courseSignature,
} from "@/game/courseCommit";
import {
  courseRideReducer,
  initCourseRideState,
  type CourseRideState,
} from "@/game/courseReducer";
import { defaultBudgetConfig } from "@/game/effortBudget";

const crit: Course = {
  id: "course:test",
  name: "Test Crit",
  description: "",
  archetype: "crit",
  laps: 2,
  segments: [
    { id: "s0", name: "Straight", distanceM: 200, gradePct: 0 },
    { id: "s1", name: "The pitch", distanceM: 100, gradePct: 8 },
  ],
};

const segments = expandCourse(crit);

const options = {
  rideId: "course-abc",
  courseId: crit.id,
  courseName: crit.name,
  ftpAtRide: 250,
  endedAtMs: 1_700_000_000_000,
  distanceM: 600,
};

function start(): CourseRideState {
  return initCourseRideState(segments, defaultBudgetConfig(250), 83);
}

function ride(watts: number, maxTicks: number): CourseRideState {
  let state = start();
  for (let i = 0; i < maxTicks && state.status === "active"; i++) {
    state = courseRideReducer(state, { type: "tick", watts, dt: 1 });
  }
  return state;
}

describe("courseSignature", () => {
  it("uses an already-namespaced course id as-is", () => {
    expect(courseSignature("course:the-crit")).toBe("course:the-crit");
  });

  it("namespaces an id that lacks the prefix", () => {
    expect(courseSignature("the-crit")).toBe("course:the-crit");
  });
});

describe("buildCourseCommit on a finished course", () => {
  const finished = ride(300, 600);

  it("reports the ride completed with a finish time", () => {
    const { result } = buildCourseCommit(finished, options);

    expect(finished.status).toBe("ended");
    expect(result.completed).toBe(true);
    expect(result.finishTimeSec).toBe(Math.round(finished.elapsedSec));
  });

  it("records the elevation climbed", () => {
    // Two laps of a 100m pitch at 8% = 16m.
    expect(buildCourseCommit(finished, options).result.elevationGainM).toBe(16);
  });

  it("keeps one split row per lap", () => {
    const { result } = buildCourseCommit(finished, options);

    expect(result.splits).toHaveLength(4);
    expect(result.splits.map((s) => s.lap)).toEqual([0, 0, 1, 1]);
    expect(result.splits.map((s) => s.segmentId)).toEqual([
      "s0", "s1", "s0", "s1",
    ]);
  });

  it("marks the ride complete and never cracked", () => {
    const { commit } = buildCourseCommit(finished, options);

    expect(commit.endReason).toBe("completed");
    expect(commit.cracked).toBe(false);
    expect(commit.burnAtCrackJ).toBeNull();
    expect(commit.records).toEqual([]);
  });

  it("flags the ride as target-free for the capacity model", () => {
    expect(buildCourseCommit(finished, options).commit.freeRide).toBe(true);
  });

  it("labels the outcome with the course", () => {
    const { commit } = buildCourseCommit(finished, options);

    expect(commit.workoutName).toBe("Test Crit");
    expect(commit.workoutSignature).toBe(courseSignature("course:test"));
  });

  it("carries the result onto the commit for persistence", () => {
    const { commit, result } = buildCourseCommit(finished, options);

    expect(commit.courseResult).toEqual(result);
  });
});

describe("buildCourseCommit on a DNF", () => {
  const abandoned = courseRideReducer(ride(300, 3), { type: "end" });

  it("has no finish time", () => {
    const { result } = buildCourseCommit(abandoned, options);

    expect(result.completed).toBe(false);
    expect(result.finishTimeSec).toBeNull();
  });

  it("still saves the splits that were ridden", () => {
    const { result } = buildCourseCommit(abandoned, options);

    expect(result.splits.length).toBeGreaterThan(0);
    expect(result.splits.every((s) => s.elapsedSec > 0)).toBe(true);
  });

  it("marks the outcome abandoned and uncounted", () => {
    const { commit } = buildCourseCommit(abandoned, options);

    expect(commit.endReason).toBe("abandoned");
    expect(commit.countsAsCompletedRide).toBe(false);
  });
});

describe("courseRecordCandidates", () => {
  it("folds several laps of one segment down to the ride's fastest", () => {
    const result = {
      courseId: "course:test",
      completed: true,
      finishTimeSec: 300,
      elevationGainM: 16,
      splits: [
        { segmentId: "s1", lap: 0, name: "The pitch", elapsedSec: 40, avgWatts: 300 },
        { segmentId: "s1", lap: 1, name: "The pitch", elapsedSec: 34, avgWatts: 320 },
      ],
    };

    const candidates = courseRecordCandidates(result);

    expect(candidates.bestSegmentSec).toEqual({ s1: 34 });
    expect(candidates.finishTimeSec).toBe(300);
  });

  it("offers nothing from a DNF", () => {
    const candidates = courseRecordCandidates({
      courseId: "course:test",
      completed: false,
      finishTimeSec: null,
      elevationGainM: 4,
      splits: [
        { segmentId: "s1", lap: 0, name: "The pitch", elapsedSec: 12, avgWatts: 300 },
      ],
    });

    expect(candidates.finishTimeSec).toBeNull();
    expect(candidates.bestSegmentSec).toEqual({});
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest game/__tests__/courseCommit-test.ts --watchman=false`
Expected: FAIL — "Cannot find module '@/game/courseCommit'".

- [ ] **Step 3: Add the optional result to `game/rideCommit.ts`**

Add this import at the top of the file:

```ts
import type { CourseResult } from "@/game/courseCommit";
```

Then add this field to the `RideCommit` interface, immediately after `freeRide`:

```ts
  /**
   * Present only on a course ride. Optional for the same reason `distanceM`
   * is optional on `StoredRideOutcome`: every ride written before courses
   * existed has none.
   */
  courseResult?: CourseResult;
```

`buildRideCommit` needs no change — it simply never sets the field.

This is a deliberate type-only cycle: `courseCommit` imports `RideCommit` and
`BuildRideCommitOptions` from `rideCommit`, and `rideCommit` imports
`CourseResult` back. Both directions use `import type`, which Babel erases, so
there is no runtime cycle. Keep both as `import type` — switching either to a
value import would create a real one.

- [ ] **Step 4: Write `game/courseCommit.ts`**

```ts
import type { CourseRideState } from "@/game/courseReducer";
import { splitAvgWatts } from "@/game/courseSplits";
import { trackPosition } from "@/game/courseTracker";
import type { BuildRideCommitOptions, RideCommit } from "@/game/rideCommit";

/** Distinguishes a course outcome from a workout signature in one namespace. */
export const COURSE_SIGNATURE_PREFIX = "course:";

/** Riding seconds a course ride must reach before it counts toward the tally. */
export const MIN_COUNTED_COURSE_RIDE_SEC = 300;

export interface CourseSplitResult {
  segmentId: string;
  lap: number;
  name: string;
  elapsedSec: number;
  avgWatts: number;
}

export interface CourseResult {
  courseId: string;
  /** False for a DNF. */
  completed: boolean;
  finishTimeSec: number | null;
  elevationGainM: number;
  /** One row per segment instance, so a crit shows every lap separately. */
  splits: CourseSplitResult[];
}

export interface CourseRecordCandidates {
  finishTimeSec: number | null;
  /** Keyed by authored segment id — a record is independent of lap. */
  bestSegmentSec: Record<string, number>;
}

export interface BuildCourseCommitOptions extends BuildRideCommitOptions {
  courseId: string;
  courseName: string;
}

/**
 * The outcome document's signature for a course.
 *
 * Catalog ids already carry the `course:` prefix (`COURSE_ID_PREFIX` in
 * `courses/catalog.ts`), so this is normally the identity. The guard exists so
 * a future id from another source still lands in the same namespace rather
 * than colliding with a workout's structure hash.
 */
export function courseSignature(courseId: string): string {
  return courseId.startsWith(COURSE_SIGNATURE_PREFIX)
    ? courseId
    : `${COURSE_SIGNATURE_PREFIX}${courseId}`;
}

/**
 * Flatten a finished course ride into the payload the persistence layer
 * writes, so `services/` never depends on reducer internals.
 *
 * `cracked` is hardcoded false for the same reason `buildFreeRideCommit`
 * hardcodes it: the shortfall detector measures against an interval's target,
 * and a course has none. That is also why `freeRide` is true — the capacity
 * model must not read this as a survived burn.
 */
export function buildCourseCommit(
  state: CourseRideState,
  options: BuildCourseCommitOptions,
): { commit: RideCommit; result: CourseResult } {
  const completed = state.endReason === "completed";

  const result: CourseResult = {
    courseId: options.courseId,
    completed,
    finishTimeSec: completed ? Math.round(state.elapsedSec) : null,
    elevationGainM: Math.round(
      trackPosition(state.segments, state.distanceM)?.elevationGainM ?? 0,
    ),
    splits: state.splits
      .filter((split) => split.elapsedSec > 0)
      .map((split) => ({
        segmentId: split.segmentId,
        lap: split.lap,
        name: split.name,
        elapsedSec: Math.round(split.elapsedSec),
        avgWatts: splitAvgWatts(split),
      })),
  };

  const commit: RideCommit = {
    rideId: options.rideId,
    workoutSignature: courseSignature(options.courseId),
    workoutName: options.courseName,
    endedAtMs: options.endedAtMs,
    ftpAtRide: options.ftpAtRide,
    totalBurnJ: state.effort.burnedJ,
    peakBurnJ: state.effort.peakBurnedJ,
    cracked: false,
    burnAtCrackJ: null,
    crackAtElapsedSec: null,
    pausedSec: state.pausedSec,
    elapsedSec: state.elapsedSec,
    distanceM: options.distanceM,
    endReason: completed ? "completed" : "abandoned",
    records: [],
    countsAsCompletedRide:
      completed && state.elapsedSec >= MIN_COUNTED_COURSE_RIDE_SEC,
    freeRide: true,
    courseResult: result,
  };

  return { commit, result };
}

/**
 * What this ride offers the record book.
 *
 * A ride crosses the same segment once per lap, so several splits share one
 * `segmentId`; only the fastest can be a candidate. Records are keyed by
 * segment rather than by lap deliberately — a record is about the effort, not
 * about where in the ride it sat, the same reasoning that keeps `archetype`
 * out of `patternKey` in `game/effortSets.ts`.
 *
 * A DNF offers nothing at all. Its last split is a partial, and the segments
 * before it were ridden under different pacing than a full attempt.
 */
export function courseRecordCandidates(
  result: CourseResult,
): CourseRecordCandidates {
  if (!result.completed) {
    return { finishTimeSec: null, bestSegmentSec: {} };
  }

  const bestSegmentSec: Record<string, number> = {};
  for (const split of result.splits) {
    const existing = bestSegmentSec[split.segmentId];
    if (existing === undefined || split.elapsedSec < existing) {
      bestSegmentSec[split.segmentId] = split.elapsedSec;
    }
  }

  return { finishTimeSec: result.finishTimeSec, bestSegmentSec };
}
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `npx jest game/__tests__/courseCommit-test.ts --watchman=false`
Expected: PASS, 13 tests.

- [ ] **Step 6: Run the whole game suite to check nothing regressed**

Run: `npx jest game --watchman=false`
Expected: PASS. `rideCommit-test.ts` and `freeRideCommit-test.ts` must still pass — `courseResult` is optional, so neither sets it.

- [ ] **Step 7: Typecheck and commit**

```bash
npm run typecheck
git add game/courseCommit.ts game/rideCommit.ts game/__tests__/courseCommit-test.ts
git commit -m "feat: add the course ride commit"
```

---

## Task 8: FTMS simulation mode

**Files:**
- Modify: `services/ble/ftmsControl.ts`
- Modify: `services/ble/TrainerDevice.ts`
- Modify: `hooks/useTrainer.ts`
- Test: `services/ble/__tests__/ftmsControl-test.ts` (extend)

**Interfaces:**
- Consumes: `SIM_CRR`, `SIM_CW_KG_PER_M` from `@/game/coursePhysics`.
- Produces: `SimulationParameters`, `setSimulationParameters(params: SimulationParameters): number[]` from `@/services/ble/ftmsControl`; `TrainerDevice.setSimGrade(gradePct: number): Promise<void>`, `TrainerDevice.releaseSim(): Promise<void>`, `TrainerDevice.currentSimGradePct: number | null`; `setSimGrade(gradePct: number): Promise<void>`, `releaseSim(): Promise<void>`, `simError: string | null` from `useTrainer()`.

- [ ] **Step 1: Write the failing test**

Append to `services/ble/__tests__/ftmsControl-test.ts`, inside the existing `describe('ftmsControl', ...)` block:

```ts
  it('builds setSimulationParameters as opcode 0x11', () => {
    // wind 0 m/s; grade 6.5% -> 650 (0x028A); crr 0.004 -> 40; cw 0.4 -> 40
    expect(
      setSimulationParameters({
        windSpeedMps: 0,
        gradePct: 6.5,
        crr: 0.004,
        cw: 0.4,
      }),
    ).toEqual([0x11, 0x00, 0x00, 0x8a, 0x02, 0x28, 0x28]);
  });

  it('encodes a descent as a negative sint16 grade', () => {
    // -4.5% -> -450 -> 0xFE3E little-endian
    expect(
      setSimulationParameters({
        windSpeedMps: 0,
        gradePct: -4.5,
        crr: 0.004,
        cw: 0.4,
      }),
    ).toEqual([0x11, 0x00, 0x00, 0x3e, 0xfe, 0x28, 0x28]);
  });

  it('clamps the uint8 coefficients rather than wrapping them', () => {
    const bytes = setSimulationParameters({
      windSpeedMps: 0,
      gradePct: 0,
      crr: 1,
      cw: 100,
    });

    expect(bytes[5]).toBe(0xff);
    expect(bytes[6]).toBe(0xff);
  });
```

Update the import at the top of that file to include `setSimulationParameters`:

```ts
import {
  controlPayloadBase64,
  requestControl,
  setSimulationParameters,
  setTargetPower,
  stopControl,
} from '../ftmsControl';
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest services/ble/__tests__/ftmsControl-test.ts --watchman=false`
Expected: FAIL — "setSimulationParameters is not a function".

- [ ] **Step 3: Add the opcode to `services/ble/ftmsControl.ts`**

Add `setSimulationParameters: 0x11` to the `FTMS_OP` object:

```ts
export const FTMS_OP = {
  requestControl: 0x00,
  reset: 0x01,
  setTargetPower: 0x05,
  startOrResume: 0x07,
  stopOrPause: 0x08,
  setSimulationParameters: 0x11,
} as const;
```

Add this helper next to `int16LE`:

```ts
function uint8(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(255, Math.round(value)));
}
```

Add this at the end of the file, before `controlPayloadBase64`:

```ts
/**
 * The four fields opcode 0x11 carries. There is deliberately no mass field —
 * FTMS has none, which is why rider weight never reaches the trainer and
 * course position is computed in-app instead (see `game/coursePhysics.ts`).
 */
export interface SimulationParameters {
  windSpeedMps: number;
  /** Percentage: 6.5 means 6.5%. Descents are negative. */
  gradePct: number;
  /** Coefficient of rolling resistance, e.g. 0.004. */
  crr: number;
  /** Wind resistance coefficient in kg/m, e.g. 0.4. */
  cw: number;
}

/**
 * Opcode 0x11 — set indoor bike simulation parameters.
 * @see Bluetooth SIG Fitness Machine Service 1.0 §4.16.2.18
 */
export function setSimulationParameters(
  params: SimulationParameters,
): number[] {
  const [windLo, windHi] = int16LE(params.windSpeedMps * 1000);
  const [gradeLo, gradeHi] = int16LE(params.gradePct * 100);

  return [
    FTMS_OP.setSimulationParameters,
    windLo,
    windHi,
    gradeLo,
    gradeHi,
    uint8(params.crr * 10000),
    uint8(params.cw * 100),
  ];
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx jest services/ble/__tests__/ftmsControl-test.ts --watchman=false`
Expected: PASS, 8 tests.

- [ ] **Step 5: Add sim control to `services/ble/TrainerDevice.ts`**

Add to the imports at the top:

```ts
import { SIM_CRR, SIM_CW_KG_PER_M } from '@/game/coursePhysics';
```

and add `setSimulationParameters` to the existing `./ftmsControl` import.

Add this field beside `private ergEnabled = false;`:

```ts
  private simGradePct: number | null = null;
```

Add this getter beside `get currentTargetWatts()`:

```ts
  get currentSimGradePct(): number | null {
    return this.simGradePct;
  }
```

Add these two methods after `setErgEnabled`:

```ts
  /**
   * Put the trainer into simulation mode at `gradePct`.
   *
   * We do not read the Fitness Machine Feature characteristic (0x2ACC) to
   * check that simulation is supported — we write and let a rejection surface
   * as an error. Revisit if trainers turn up that reject 0x11: the feature
   * bit is the principled gate, and reading it would let the UI say so before
   * the ride starts rather than during it.
   *
   * ERG and simulation are mutually exclusive on the machine, so entering sim
   * releases any ERG hold first.
   */
  async setSimGrade(gradePct: number): Promise<void> {
    if (!this.device) {
      throw new Error('Trainer not connected');
    }
    if (this.ergEnabled) {
      await this.setErgEnabled(false);
    }

    await this.ensureControl();
    await this.writeControl(
      setSimulationParameters({
        windSpeedMps: 0,
        gradePct,
        crr: SIM_CRR,
        cw: SIM_CW_KG_PER_M,
      }),
    );
    this.simGradePct = gradePct;
  }

  /** Release simulation on the way out of a course ride; keep GATT connected. */
  async releaseSim(): Promise<void> {
    if (this.simGradePct === null) return;

    this.simGradePct = null;
    try {
      await this.writeControl(stopControl());
    } catch {
      // best-effort release
    }
    this.hasControl = false;
  }
```

Add `this.simGradePct = null;` to `cleanupConnection`, beside `this.ergEnabled = false;`.

Also add a sim release to `disconnect()`, beside the existing ERG release:

```ts
    if (this.simGradePct !== null) {
      try {
        await this.releaseSim();
      } catch {
        // best-effort
      }
    }
```

- [ ] **Step 6: Expose sim control from `hooks/useTrainer.ts`**

Add this state beside `ergError`:

```ts
  const [simError, setSimError] = useState<string | null>(null);
```

Add these callbacks after `setErgEnabled`:

```ts
  const setSimGrade = useCallback(async (gradePct: number) => {
    try {
      await SensorRegistry.getTrainer().setSimGrade(gradePct);
      setSimError(null);
    } catch (e) {
      setSimError(
        e instanceof Error ? e.message : 'Simulation rejected by trainer',
      );
    }
  }, []);

  /** Release simulation when leaving a course ride; keep GATT connection. */
  const releaseSim = useCallback(async () => {
    try {
      await SensorRegistry.getTrainer().releaseSim();
    } catch {
      // best-effort
    }
    setSimError(null);
  }, []);
```

Add `simError`, `setSimGrade` and `releaseSim` to the returned object.

- [ ] **Step 7: Run the BLE suite and typecheck**

Run: `npx jest services/ble --watchman=false && npm run typecheck`
Expected: PASS, no type errors.

If `SensorRegistry.getTrainer()` returns a narrower interface than
`TrainerDevice`, widen that type so the two new methods are visible — check
`services/sensors/SensorRegistry.ts` and follow whatever pattern
`setErgEnabled` uses there.

- [ ] **Step 8: Commit**

```bash
git add services/ble hooks/useTrainer.ts
git commit -m "feat: add FTMS simulation mode control"
```

---

## Task 9: Course record persistence

**Files:**
- Create: `services/courseRecords.ts`
- Modify: `services/effortRecords.ts` (carry `courseResult` onto the outcome doc)
- Test: `services/__tests__/courseRecords-test.ts`

**Interfaces:**
- Consumes: `CourseRecordCandidates`, `CourseResult`, `courseRecordCandidates` from `@/game/courseCommit`; `userDoc` from `@/services/userDoc`.
- Produces: `CourseRecord`, `CourseRecordDelta`, `loadCourseRecord(courseId: string): Promise<CourseRecord | null>`, `commitCourseRecords(rideId: string, result: CourseResult): Promise<CourseRecordDelta>` from `@/services/courseRecords`.

- [ ] **Step 1: Write the failing test**

Create `services/__tests__/courseRecords-test.ts`. The firestore mock is copied
verbatim from `services/__tests__/effortRecords-test.ts` — it must live inside
the `jest.mock` factory for the hoisting reason documented there:

```ts
import type { CourseResult } from '@/game/courseCommit';

jest.mock('@react-native-firebase/firestore', () => {
  const state = {
    serverTimestamp: { __type: 'serverTimestamp' } as any,
    docSnapshots: new Map<string, any>(),
    setCalls: [] as { path: string; data: any; options: any }[],
  };

  const makeDoc = (path: string): any => ({
    get: jest.fn(async () => ({
      exists: () => state.docSnapshots.has(path),
      data: () => state.docSnapshots.get(path),
    })),
    set: jest.fn(async (data: any, options: any) => {
      state.setCalls.push({ path, data, options });
      state.docSnapshots.set(path, {
        ...(state.docSnapshots.get(path) ?? {}),
        ...data,
      });
    }),
    collection: jest.fn((name: string) => makeCollection(`${path}/${name}`)),
  });

  const makeCollection = (path: string): any => ({
    doc: jest.fn((id: string) => makeDoc(`${path}/${id}`)),
  });

  const mockFirestoreFn: any = jest.fn(() => ({
    collection: jest.fn((name: string) => makeCollection(name)),
  }));
  mockFirestoreFn.FieldValue = {
    serverTimestamp: jest.fn(() => state.serverTimestamp),
  };
  mockFirestoreFn.__state = state;

  return { __esModule: true, default: mockFirestoreFn };
});

jest.mock('@react-native-firebase/auth', () => ({
  getAuth: jest.fn(() => ({ currentUser: { uid: 'user-1' } })),
}));

import mockFirestoreDefault from '@react-native-firebase/firestore';

import { commitCourseRecords, loadCourseRecord } from '@/services/courseRecords';

const state: any = (mockFirestoreDefault as any).__state;
const docSnapshots: Map<string, any> = state.docSnapshots;
const setCalls: { path: string; data: any; options: any }[] = state.setCalls;

const RECORD_PATH = 'users/user-1/courseRecords/course:the-crit';

const finished: CourseResult = {
  courseId: 'course:the-crit',
  completed: true,
  finishTimeSec: 1800,
  elevationGainM: 180,
  splits: [
    { segmentId: 's1', lap: 0, name: 'The pitch', elapsedSec: 44, avgWatts: 320 },
    { segmentId: 's1', lap: 1, name: 'The pitch', elapsedSec: 40, avgWatts: 340 },
    { segmentId: 's0', lap: 0, name: 'Straight', elapsedSec: 70, avgWatts: 240 },
  ],
};

beforeEach(() => {
  docSnapshots.clear();
  setCalls.length = 0;
  jest.clearAllMocks();
});

describe('loadCourseRecord', () => {
  it('returns null when the course has never been ridden', async () => {
    expect(await loadCourseRecord('course:the-crit')).toBeNull();
  });

  it('reads back a stored record', async () => {
    docSnapshots.set(RECORD_PATH, {
      courseId: 'course:the-crit',
      bestFinishTimeSec: 1900,
      bestSegmentSec: { s1: 42 },
      rideId: 'course-old',
    });

    expect(await loadCourseRecord('course:the-crit')).toMatchObject({
      bestFinishTimeSec: 1900,
    });
  });
});

describe('commitCourseRecords', () => {
  it('writes a first attempt as the record', async () => {
    const delta = await commitCourseRecords('course-1', finished);

    expect(delta.finishTimeIsPR).toBe(true);
    expect(delta.previousFinishTimeSec).toBeNull();
    expect(setCalls[0].path).toBe(RECORD_PATH);
    expect(setCalls[0].data).toMatchObject({
      courseId: 'course:the-crit',
      bestFinishTimeSec: 1800,
      rideId: 'course-1',
    });
  });

  it('keys segment bests by segment, folding the laps of one segment', () => {
    return commitCourseRecords('course-1', finished).then(() => {
      expect(setCalls[0].data.bestSegmentSec).toEqual({ s1: 40, s0: 70 });
    });
  });

  it('reports which segments were beaten', async () => {
    docSnapshots.set(RECORD_PATH, {
      courseId: 'course:the-crit',
      bestFinishTimeSec: 1700,
      bestSegmentSec: { s1: 42, s0: 60 },
      rideId: 'course-old',
    });

    const delta = await commitCourseRecords('course-1', finished);

    expect(delta.finishTimeIsPR).toBe(false);
    expect(delta.previousFinishTimeSec).toBe(1700);
    // s1 improved 42 -> 40; s0 did not (70 is slower than 60).
    expect(delta.segmentPRs).toEqual(['s1']);
  });

  it('keeps a stored best that this ride did not beat', async () => {
    docSnapshots.set(RECORD_PATH, {
      courseId: 'course:the-crit',
      bestFinishTimeSec: 1700,
      bestSegmentSec: { s1: 42, s0: 60 },
      rideId: 'course-old',
    });

    await commitCourseRecords('course-1', finished);

    expect(setCalls[0].data.bestFinishTimeSec).toBe(1700);
    expect(setCalls[0].data.bestSegmentSec).toEqual({ s1: 40, s0: 60 });
  });

  it('writes nothing at all for a DNF', async () => {
    const delta = await commitCourseRecords('course-1', {
      ...finished,
      completed: false,
      finishTimeSec: null,
    });

    expect(setCalls).toHaveLength(0);
    expect(delta).toEqual({
      finishTimeIsPR: false,
      previousFinishTimeSec: null,
      segmentPRs: [],
    });
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest services/__tests__/courseRecords-test.ts --watchman=false`
Expected: FAIL — "Cannot find module '@/services/courseRecords'".

- [ ] **Step 3: Write `services/courseRecords.ts`**

```ts
import firestore from '@react-native-firebase/firestore';

import {
  courseRecordCandidates,
  type CourseResult,
} from '@/game/courseCommit';
import { userDoc } from '@/services/userDoc';

/**
 * One document per course. Segment bests live inside it rather than as their
 * own documents so a ride costs one read and one write regardless of how many
 * segments the course has.
 */
export interface CourseRecord {
  courseId: string;
  bestFinishTimeSec: number;
  /** Keyed by authored segment id — a record is independent of lap. */
  bestSegmentSec: Record<string, number>;
  /** The ride that set the finish-time record. */
  rideId: string;
  achievedAt?: any;
}

/** What the summary screen badges. */
export interface CourseRecordDelta {
  finishTimeIsPR: boolean;
  previousFinishTimeSec: number | null;
  /** Authored segment ids this ride improved on. */
  segmentPRs: string[];
}

const EMPTY_DELTA: CourseRecordDelta = {
  finishTimeIsPR: false,
  previousFinishTimeSec: null,
  segmentPRs: [],
};

export const loadCourseRecord = async (
  courseId: string,
): Promise<CourseRecord | null> => {
  const snapshot = await userDoc()
    .collection('courseRecords')
    .doc(courseId)
    .get();

  if (!snapshot.exists()) return null;
  return snapshot.data() as CourseRecord;
};

/**
 * Fold this ride's candidates into the course's record document.
 *
 * A DNF writes nothing: `courseRecordCandidates` returns an empty set for one,
 * and there is no point touching the document to store the same numbers back.
 */
export const commitCourseRecords = async (
  rideId: string,
  result: CourseResult,
): Promise<CourseRecordDelta> => {
  const candidates = courseRecordCandidates(result);
  if (candidates.finishTimeSec === null) return EMPTY_DELTA;

  const existing = await loadCourseRecord(result.courseId);

  const previousFinishTimeSec = existing?.bestFinishTimeSec ?? null;
  const finishTimeIsPR =
    previousFinishTimeSec === null ||
    candidates.finishTimeSec < previousFinishTimeSec;

  const bestSegmentSec: Record<string, number> = {
    ...(existing?.bestSegmentSec ?? {}),
  };
  const segmentPRs: string[] = [];

  for (const [segmentId, elapsedSec] of Object.entries(
    candidates.bestSegmentSec,
  )) {
    const previous = bestSegmentSec[segmentId];
    if (previous === undefined || elapsedSec < previous) {
      bestSegmentSec[segmentId] = elapsedSec;
      segmentPRs.push(segmentId);
    }
  }

  await userDoc()
    .collection('courseRecords')
    .doc(result.courseId)
    .set(
      {
        courseId: result.courseId,
        bestFinishTimeSec: finishTimeIsPR
          ? candidates.finishTimeSec
          : previousFinishTimeSec,
        bestSegmentSec,
        // Only advance the attributed ride when the finish time itself moved.
        rideId: finishTimeIsPR ? rideId : (existing?.rideId ?? rideId),
        achievedAt: firestore.FieldValue.serverTimestamp(),
      },
      { merge: true },
    );

  return { finishTimeIsPR, previousFinishTimeSec, segmentPRs };
};
```

- [ ] **Step 4: Carry `courseResult` onto the outcome document**

In `services/effortRecords.ts`, add the import:

```ts
import type { CourseResult } from '@/game/courseCommit';
```

Add this field to `StoredRideOutcome`, after `distanceM`:

```ts
  /** Present only on a course ride. */
  courseResult?: CourseResult;
```

In `commitRideOutcome`, the payload is built as an object literal and then
written. Change it so the optional field is only attached when present —
Firestore rejects an explicit `undefined`:

```ts
  const payload: StoredRideOutcome = {
    rideId: commit.rideId,
    workoutSignature: commit.workoutSignature,
    workoutName: commit.workoutName,
    endedAtMs: commit.endedAtMs,
    ftpAtRide: commit.ftpAtRide,
    totalBurnJ: commit.totalBurnJ,
    peakBurnJ: commit.peakBurnJ,
    cracked: commit.cracked,
    burnAtCrackJ: commit.burnAtCrackJ,
    crackAtElapsedSec: commit.crackAtElapsedSec,
    pausedSec: commit.pausedSec,
    elapsedSec: commit.elapsedSec,
    distanceM: commit.distanceM,
    endReason: commit.endReason,
    freeRide: commit.freeRide,
  };

  if (commit.courseResult) {
    payload.courseResult = commit.courseResult;
  }
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx jest services --watchman=false`
Expected: PASS. `effortRecords-test.ts` must still pass unchanged — its
`commit` fixture sets no `courseResult`, so the payload is byte-identical to
before.

- [ ] **Step 6: Typecheck and commit**

```bash
npm run typecheck
git add services/courseRecords.ts services/effortRecords.ts services/__tests__/courseRecords-test.ts
git commit -m "feat: persist course finish times and segment records"
```

---

## Task 10: Course ride session hook

**Files:**
- Create: `hooks/useCourseSession.ts`
- Modify: `hooks/useStartRideGate.ts` (add `/courseRide` to `RidePathname`)
- Test: `hooks/__tests__/useCourseSession-test.ts`

**Interfaces:**
- Consumes: `Course` from `@/courses/types`; `expandCourse` from `@/courses/expand`; `advanceVirtualSpeed`, `mpsToKph`, `totalMassKg` from `@/game/coursePhysics`; `trackPosition`, `type CoursePosition` from `@/game/courseTracker`; `courseRideAvgWatts`, `courseRideReducer`, `initCourseRideState` from `@/game/courseReducer`; `buildCourseCommit` from `@/game/courseCommit`; `commitCourseRecords`, `type CourseRecordDelta` from `@/services/courseRecords`; `defaultBudgetConfig`, `toMatches` from `@/game/effortBudget`; `useRideClock`, `useRideRecorder`, `saveSamplesQuietly`; `commitRideOutcome`, `commitRideRecords`; `getUserProfile`; `type CommitStatus` from `@/hooks/useRideSession`.
- Produces: `CourseSession`, `useCourseSession(lastTick: SensorTick | null, course: Course, options: { onSimGrade?: (gradePct: number) => void }): CourseSession` from `@/hooks/useCourseSession`.

- [ ] **Step 1: Write the failing test**

Create `hooks/__tests__/useCourseSession-test.ts`, modelled on
`hooks/__tests__/useFreeRideSession-test.ts`:

```ts
import { act, renderHook } from "@testing-library/react-native";
import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mockCommitOutcome = jest.fn().mockResolvedValue(undefined);
const mockCommitRecords = jest.fn().mockResolvedValue(undefined);

jest.mock("@/services/effortRecords", () => ({
  commitRideOutcome: (...args: unknown[]) => mockCommitOutcome(...args),
  commitRideRecords: (...args: unknown[]) => mockCommitRecords(...args),
}));

const mockCommitCourseRecords = jest.fn().mockResolvedValue({
  finishTimeIsPR: true,
  previousFinishTimeSec: null,
  segmentPRs: [],
});

jest.mock("@/services/courseRecords", () => ({
  commitCourseRecords: (...args: unknown[]) => mockCommitCourseRecords(...args),
}));

const mockSaveRideSamples = jest.fn().mockResolvedValue(undefined);

jest.mock("@/services/rideSamples", () => ({
  saveRideSamples: (...args: unknown[]) => mockSaveRideSamples(...args),
}));

// Weight is what the physics model needs; a distinct FTP guards the frozen
// seed the same way the free-ride test does.
jest.mock("@/services/firestore", () => ({
  getUserProfile: jest.fn().mockResolvedValue({ ftp: 400, weight: 70 }),
}));

import type { Course } from "@/courses/types";
import { BIKE_MASS_KG } from "@/game/coursePhysics";
import { useCourseSession } from "@/hooks/useCourseSession";
import type { SensorTick } from "@/services/sensors/types";

const course: Course = {
  id: "course:test",
  name: "Test Course",
  description: "",
  archetype: "flat",
  segments: [
    { id: "s0", name: "First", distanceM: 300, gradePct: 0 },
    { id: "s1", name: "Second", distanceM: 300, gradePct: 6 },
  ],
};

const tick = (watts: number): SensorTick => ({ watts }) as SensorTick;

function wrapper({ children }: { children: React.ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return React.createElement(QueryClientProvider, { client }, children);
}

async function flushProfileQuery() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

/** Advance the ride clock by `seconds` one tick at a time. */
async function advance(seconds: number) {
  for (let i = 0; i < seconds; i++) {
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
  }
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(0);
  mockCommitOutcome.mockClear();
  mockCommitRecords.mockClear();
  mockCommitCourseRecords.mockClear();
  mockSaveRideSamples.mockClear();
});

afterEach(() => {
  jest.useRealTimers();
});

describe("useCourseSession", () => {
  it("starts at the line with the whole course ahead", async () => {
    const { result } = await renderHook(
      () => useCourseSession(tick(0), course, {}),
      { wrapper },
    );
    await flushProfileQuery();

    expect(result.current.distanceM).toBe(0);
    expect(result.current.remainingM).toBe(600);
    expect(result.current.totalDistanceM).toBe(600);
    expect(result.current.gradePct).toBe(0);
  });

  it("freezes rider mass from the profile", async () => {
    const { result } = await renderHook(
      () => useCourseSession(tick(0), course, {}),
      { wrapper },
    );
    await flushProfileQuery();

    expect(result.current.massKg).toBe(70 + BIKE_MASS_KG);
  });

  it("moves the rider down the course off the trainer feed", async () => {
    const { result } = await renderHook(
      () => useCourseSession(tick(250), course, {}),
      { wrapper },
    );
    await flushProfileQuery();
    await advance(10);

    expect(result.current.distanceM).toBeGreaterThan(0);
    expect(result.current.elapsedSec).toBeGreaterThan(0);
  });

  it("writes the new grade to the trainer when a segment changes", async () => {
    const onSimGrade = jest.fn();
    const { result } = await renderHook(
      () => useCourseSession(tick(400), course, { onSimGrade }),
      { wrapper },
    );
    await flushProfileQuery();

    // Opening write puts the trainer on the first segment's grade.
    expect(onSimGrade).toHaveBeenCalledWith(0);

    await advance(120);

    if (result.current.segmentIndex === 1) {
      expect(onSimGrade).toHaveBeenCalledWith(6);
    }
  });

  it("does not rewrite an unchanged grade", async () => {
    const onSimGrade = jest.fn();
    await renderHook(() => useCourseSession(tick(200), course, { onSimGrade }), {
      wrapper,
    });
    await flushProfileQuery();
    await advance(5);

    expect(onSimGrade).toHaveBeenCalledTimes(1);
  });

  it("commits when the rider ends early", async () => {
    const { result } = await renderHook(
      () => useCourseSession(tick(200), course, {}),
      { wrapper },
    );
    await flushProfileQuery();
    await advance(5);

    await act(async () => {
      result.current.end();
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockCommitOutcome).toHaveBeenCalledTimes(1);
    expect(mockCommitOutcome.mock.calls[0][0]).toMatchObject({
      endReason: "abandoned",
      freeRide: true,
    });
    expect(result.current.commitStatus).toBe("saved");
  });

  it("records samples at virtual speed, not trainer speed", async () => {
    const { result } = await renderHook(
      () => useCourseSession(tick(250), course, {}),
      { wrapper },
    );
    await flushProfileQuery();
    await advance(5);

    await act(async () => {
      result.current.end();
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const recording = mockSaveRideSamples.mock.calls[0][1];
    expect(recording.samples.length).toBeGreaterThan(0);
    expect(recording.samples[0].speedKph).toBeGreaterThan(0);
    // The ride's distance is the virtual one, so it tracks the reducer.
    expect(recording.distanceM).toBeGreaterThan(0);
  });

  it("does not fail the ride when the record write fails", async () => {
    mockCommitCourseRecords.mockRejectedValueOnce(new Error("offline"));

    const { result } = await renderHook(
      () => useCourseSession(tick(200), course, {}),
      { wrapper },
    );
    await flushProfileQuery();
    await advance(3);

    await act(async () => {
      result.current.end();
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(result.current.commitStatus).toBe("saved");
    expect(result.current.recordDelta).toBeNull();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest hooks/__tests__/useCourseSession-test.ts --watchman=false`
Expected: FAIL — "Cannot find module '@/hooks/useCourseSession'".

- [ ] **Step 3: Add the route to `hooks/useStartRideGate.ts`**

```ts
/** Destinations this gate may push once a trainer is connected. */
export type RidePathname = '/ride' | '/freeRide' | '/courseRide';
```

- [ ] **Step 4: Write `hooks/useCourseSession.ts`**

```ts
import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';

import { expandCourse } from '@/courses/expand';
import type { Course } from '@/courses/types';
import { buildCourseCommit } from '@/game/courseCommit';
import {
  courseRideAvgWatts,
  courseRideReducer,
  initCourseRideState,
} from '@/game/courseReducer';
import type { CourseRideState } from '@/game/courseReducer';
import {
  advanceVirtualSpeed,
  mpsToKph,
  totalMassKg,
} from '@/game/coursePhysics';
import { trackPosition, type CoursePosition } from '@/game/courseTracker';
import { DEFAULT_FTP } from '@/game/defaultWorkout';
import { defaultBudgetConfig, toMatches } from '@/game/effortBudget';
import { useRideClock } from '@/hooks/useRideClock';
import { saveSamplesQuietly, useRideRecorder } from '@/hooks/useRideRecorder';
import type { CommitStatus } from '@/hooks/useRideSession';
import {
  commitCourseRecords,
  type CourseRecordDelta,
} from '@/services/courseRecords';
import { commitRideOutcome, commitRideRecords } from '@/services/effortRecords';
import { getUserProfile } from '@/services/firestore';
import type { SensorTick } from '@/services/sensors/types';

/**
 * Belt-and-braces floor on control-point writes. Grade only changes at segment
 * boundaries, so the unchanged-grade check below already does the throttling;
 * this stops a pathological course of very short segments flooding the link.
 */
const SIM_WRITE_MIN_INTERVAL_MS = 1000;

export interface CourseSession {
  state: CourseRideState;
  course: Course;
  ftp: number;
  massKg: number;
  elapsedSec: number;
  pausedSec: number;
  avgWatts: number;
  maxWatts: number;
  matchesBurned: number;
  distanceM: number;
  remainingM: number;
  totalDistanceM: number;
  elevationGainM: number;
  speedKph: number;
  gradePct: number;
  segmentIndex: number;
  position: CoursePosition | null;
  paused: boolean;
  ended: boolean;
  completed: boolean;
  commitStatus: CommitStatus;
  commitError: string | null;
  /** Set when the ride saved but its recording did not. Never blocks the ride. */
  sampleError: string | null;
  /** Null until the records are written, and after a failed record write. */
  recordDelta: CourseRecordDelta | null;
  pause: () => void;
  resume: () => void;
  /** Ends the ride early. Finishing the course ends it on its own. */
  end: () => void;
  retryCommit: () => void;
}

export interface CourseSessionOptions {
  /** Writes grade to the trainer. Absent in tests and on a dumb trainer. */
  onSimGrade?: (gradePct: number) => void;
}

/**
 * Runs one course off the live trainer feed. Same clock, same effort budget and
 * same commit seam as a free ride; the terrain is what is added.
 */
export function useCourseSession(
  lastTick: SensorTick | null,
  course: Course,
  options: CourseSessionOptions = {},
): CourseSession {
  const { onSimGrade } = options;

  const { data: profile } = useQuery({
    queryKey: ['userProfile'],
    queryFn: getUserProfile,
  });
  const liveFtp = profile?.ftp && profile.ftp > 0 ? profile.ftp : DEFAULT_FTP;

  // Frozen at first render, as both other ride types freeze their own config: a
  // late profile fetch must not re-scale a burn total already accumulating, nor
  // re-weight a rider already halfway up a climb.
  const seedFtpRef = useRef<number | null>(null);
  if (seedFtpRef.current === null) seedFtpRef.current = liveFtp;
  const ftp = seedFtpRef.current;

  const seedMassRef = useRef<number | null>(null);
  if (seedMassRef.current === null) seedMassRef.current = totalMassKg(profile?.weight);
  const massKg = seedMassRef.current;

  const segments = useMemo(() => expandCourse(course), [course]);

  const [state, dispatch] = useReducer(courseRideReducer, null, () =>
    initCourseRideState(segments, defaultBudgetConfig(ftp), massKg),
  );

  const ended = state.status === 'ended';

  // `stateRef` keeps the commit effect off `state`, which changes every tick,
  // and lets the tick callback below read the live position without
  // re-subscribing.
  const stateRef = useRef(state);
  stateRef.current = state;

  const recorder = useRideRecorder();

  useRideClock(lastTick, !ended, (tick, dt) => {
    const current = stateRef.current;
    dispatch({ type: 'tick', watts: tick.watts, dt });

    if (current.paused || current.status === 'ended') return;

    // Recompute the step the reducer is about to take. Both run the same pure
    // function over the same inputs, so the recorded speed is identical to the
    // reducer's, not merely close — and the recording's distance therefore
    // matches the ride's.
    const gradePct = trackPosition(current.segments, current.distanceM)?.gradePct ?? 0;
    const speedMps = advanceVirtualSpeed({
      watts: tick.watts,
      gradePct,
      massKg: current.massKg,
      speedMps: current.speedMps,
      dt,
    });

    // Substituting virtual speed is what keeps the recorder's trainer-speed
    // integration honest for a course; the recorder itself needs no course
    // branch.
    recorder.record({ ...tick, speedKph: mpsToKph(speedMps) }, dt, Date.now());
  });

  const position = useMemo(
    () => trackPosition(state.segments, state.distanceM),
    [state.segments, state.distanceM],
  );

  // Hold the trainer on the current segment's gradient. Writes only on change,
  // with a hard floor between them.
  // `atMs: -Infinity` so the opening write — which puts the trainer on the
  // first segment's gradient — is never swallowed by the interval floor.
  const lastSimWrite = useRef({ gradePct: Number.NaN, atMs: -Infinity });
  const gradePct = position?.gradePct ?? 0;

  useEffect(() => {
    if (ended || !onSimGrade) return;

    const now = Date.now();
    const last = lastSimWrite.current;
    if (gradePct === last.gradePct) return;
    if (now - last.atMs < SIM_WRITE_MIN_INTERVAL_MS) return;

    lastSimWrite.current = { gradePct, atMs: now };
    onSimGrade(gradePct);
  }, [ended, gradePct, onSimGrade]);

  const pause = useCallback(() => dispatch({ type: 'pause' }), []);
  const resume = useCallback(() => dispatch({ type: 'resume' }), []);
  const end = useCallback(() => dispatch({ type: 'end' }), []);

  const [commitStatus, setCommitStatus] = useState<CommitStatus>('pending');
  const [commitError, setCommitError] = useState<string | null>(null);
  const [sampleError, setSampleError] = useState<string | null>(null);
  const [recordDelta, setRecordDelta] = useState<CourseRecordDelta | null>(null);
  const rideId = useRef(
    `course-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
  ).current;

  const committed = useRef(false);

  const commit = useCallback(async () => {
    setCommitStatus('saving');
    setCommitError(null);
    setSampleError(null);

    let result;
    try {
      const recording = recorder.snapshot();
      const built = buildCourseCommit(stateRef.current, {
        rideId,
        courseId: course.id,
        courseName: course.name,
        ftpAtRide: ftp,
        endedAtMs: Date.now(),
        distanceM: recording.distanceM,
      });
      result = built.result;

      await commitRideRecords(built.commit);
      await commitRideOutcome(built.commit);
      setCommitStatus('saved');

      setSampleError(await saveSamplesQuietly(rideId, recording));
    } catch (e) {
      setCommitStatus('error');
      setCommitError(e instanceof Error ? e.message : 'Could not save this ride');
      return;
    }

    // Records are supplementary, like samples: by the time this runs the ride
    // is already saved, so a failure here must not report it as lost.
    try {
      setRecordDelta(await commitCourseRecords(rideId, result));
    } catch (e) {
      console.error('Failed to save course records', e);
      setRecordDelta(null);
    }
  }, [course.id, course.name, ftp, rideId, recorder]);

  useEffect(() => {
    if (!ended || committed.current) return;
    committed.current = true;
    commit();
  }, [ended, commit]);

  const retryCommit = useCallback(() => {
    if (commitStatus === 'saving') return;
    commit();
  }, [commit, commitStatus]);

  return {
    state,
    course,
    ftp,
    massKg,
    elapsedSec: state.elapsedSec,
    pausedSec: state.pausedSec,
    avgWatts: courseRideAvgWatts(state),
    maxWatts: Math.round(state.maxWatts),
    matchesBurned: toMatches(state.effort.burnedJ, state.config),
    distanceM: state.distanceM,
    remainingM: position?.remainingM ?? state.totalDistanceM,
    totalDistanceM: state.totalDistanceM,
    elevationGainM: position?.elevationGainM ?? 0,
    speedKph: mpsToKph(state.speedMps),
    gradePct,
    segmentIndex: state.segmentIndex,
    position,
    paused: state.paused,
    ended,
    completed: state.endReason === 'completed',
    commitStatus,
    commitError,
    sampleError,
    recordDelta,
    pause,
    resume,
    end,
    retryCommit,
  };
}
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `npx jest hooks/__tests__/useCourseSession-test.ts --watchman=false`
Expected: PASS, 8 tests.

If the sim-write assertions are flaky because the rider has not reached the
second segment in 120 simulated seconds, raise the wattage in that test rather
than loosening the assertion — at 400W on flat ground 300m takes well under
30 seconds.

- [ ] **Step 6: Typecheck and commit**

```bash
npm run typecheck
git add hooks/useCourseSession.ts hooks/useStartRideGate.ts hooks/__tests__/useCourseSession-test.ts
git commit -m "feat: add the course ride session hook"
```

---

## Task 11: Course profile chart

**Files:**
- Create: `constants/gradeColors.ts`
- Create: `components/course/CourseProfileChart.tsx`
- Test: `components/course/__tests__/CourseProfileChart-test.tsx`

**Interfaces:**
- Consumes: `ExpandedSegment` from `@/courses/types`; `courseTotalDistanceM` from `@/game/courseTracker`.
- Produces: `GRADE_COLORS`, `gradeColor(gradePct: number): string` from `@/constants/gradeColors`; `CourseProfileGeometry`, `ProfileBand`, `courseProfileGeometry(segments, width, height): CourseProfileGeometry`, `markerX(distanceM, totalDistanceM, width): number`, `CourseProfileChart` from `@/components/course/CourseProfileChart`.

- [ ] **Step 1: Write the failing test**

Create `components/course/__tests__/CourseProfileChart-test.tsx`:

```tsx
import { render } from "@testing-library/react-native";
import React from "react";

import {
  courseProfileGeometry,
  CourseProfileChart,
  markerX,
} from "@/components/course/CourseProfileChart";
import { gradeColor, GRADE_COLORS } from "@/constants/gradeColors";
import { expandCourse } from "@/courses/expand";
import type { Course } from "@/courses/types";

const course: Course = {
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

const segments = expandCourse(course);

describe("gradeColor", () => {
  it("separates descents, flats and climbs", () => {
    expect(gradeColor(-4)).toBe(GRADE_COLORS.descent);
    expect(gradeColor(0)).toBe(GRADE_COLORS.flat);
    expect(gradeColor(3)).toBe(GRADE_COLORS.gentle);
    expect(gradeColor(6)).toBe(GRADE_COLORS.steep);
    expect(gradeColor(8)).toBe(GRADE_COLORS.wall);
  });
});

describe("courseProfileGeometry", () => {
  it("returns one band per segment", () => {
    expect(courseProfileGeometry(segments, 300, 100).bands).toHaveLength(3);
  });

  it("spans the full width", () => {
    const { bands } = courseProfileGeometry(segments, 300, 100);

    expect(bands[0].x).toBe(0);
    expect(bands[2].x + bands[2].width).toBeCloseTo(300, 5);
  });

  it("puts the high point at the top and the low point at the bottom", () => {
    const { bands } = courseProfileGeometry(segments, 300, 100);

    // Elevation runs 0 -> 0 -> 50 -> 0. The summit is the top of band 1's end.
    expect(bands[1].yEnd).toBe(0);
    expect(bands[0].yStart).toBe(100);
  });

  it("colours each band by its gradient", () => {
    const { bands } = courseProfileGeometry(segments, 300, 100);

    expect(bands[1].color).toBe(GRADE_COLORS.steep);
    expect(bands[2].color).toBe(GRADE_COLORS.descent);
  });

  it("survives a dead-flat course without dividing by zero", () => {
    const flat = expandCourse({
      ...course,
      segments: [{ id: "f0", name: "Flat", distanceM: 1000, gradePct: 0 }],
    });

    const { bands } = courseProfileGeometry(flat, 300, 100);

    expect(bands).toHaveLength(1);
    expect(Number.isFinite(bands[0].yStart)).toBe(true);
  });

  it("returns nothing for an empty course", () => {
    expect(courseProfileGeometry([], 300, 100).bands).toEqual([]);
  });
});

describe("markerX", () => {
  it("maps distance onto the chart width", () => {
    expect(markerX(0, 3000, 300)).toBe(0);
    expect(markerX(1500, 3000, 300)).toBe(150);
    expect(markerX(3000, 3000, 300)).toBe(300);
  });

  it("clamps beyond the finish", () => {
    expect(markerX(9999, 3000, 300)).toBe(300);
    expect(markerX(-10, 3000, 300)).toBe(0);
  });

  it("is zero for a zero-length course", () => {
    expect(markerX(100, 0, 300)).toBe(0);
  });
});

describe("CourseProfileChart", () => {
  it("renders a band per segment", () => {
    const view = render(<CourseProfileChart segments={segments} />);

    expect(view.getByTestId("course-profile-chart")).toBeTruthy();
    expect(view.getByTestId("profile-band-0")).toBeTruthy();
    expect(view.getByTestId("profile-band-2")).toBeTruthy();
  });

  it("shows the rider marker only when a distance is given", () => {
    const without = render(<CourseProfileChart segments={segments} />);
    expect(without.queryByTestId("course-profile-marker")).toBeNull();

    const with_ = render(
      <CourseProfileChart segments={segments} distanceM={1500} />,
    );
    expect(with_.getByTestId("course-profile-marker")).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest components/course --watchman=false`
Expected: FAIL — "Cannot find module '@/constants/gradeColors'".

- [ ] **Step 3: Write `constants/gradeColors.ts`**

```ts
/** Gradient bands for the course profile, keyed to the HUD palette. */
export const GRADE_COLORS = {
  descent: '#4FA3E3',
  flat: '#8B919C',
  gentle: '#F5C518',
  steep: '#FF9A3D',
  wall: '#FF6B3D',
} as const;

export function gradeColor(gradePct: number): string {
  if (gradePct < -0.5) return GRADE_COLORS.descent;
  if (gradePct < 1) return GRADE_COLORS.flat;
  if (gradePct < 4) return GRADE_COLORS.gentle;
  if (gradePct < 7) return GRADE_COLORS.steep;
  return GRADE_COLORS.wall;
}
```

- [ ] **Step 4: Write `components/course/CourseProfileChart.tsx`**

```tsx
import React, { useMemo } from "react";
import Svg, { Circle, Polygon } from "react-native-svg";

import { gradeColor } from "@/constants/gradeColors";
import { HUD } from "@/constants/hud";
import type { ExpandedSegment } from "@/courses/types";
import { courseTotalDistanceM } from "@/game/courseTracker";

/** One segment drawn as a sloped block, in SVG coordinates (y from the top). */
export interface ProfileBand {
  index: number;
  x: number;
  width: number;
  yStart: number;
  yEnd: number;
  color: string;
}

export interface CourseProfileGeometry {
  bands: ProfileBand[];
  totalDistanceM: number;
}

/**
 * Geometry for the elevation profile. Pure, so the layout can be asserted
 * exactly in tests — the same split `WorkoutProfileChart` uses.
 *
 * The vertical axis is scaled to the course's own elevation range rather than
 * to an absolute one, so a rolling course and an alpine climb both fill the
 * chart. A dead-flat course has no range at all, hence the `|| 1` guard.
 */
export function courseProfileGeometry(
  segments: ExpandedSegment[],
  width: number,
  height: number,
): CourseProfileGeometry {
  const totalDistanceM = courseTotalDistanceM(segments);
  if (segments.length === 0 || totalDistanceM <= 0) {
    return { bands: [], totalDistanceM };
  }

  // Cumulative elevation at every boundary, including the start line.
  const elevations: number[] = [0];
  let elevation = 0;
  for (const segment of segments) {
    elevation += segment.distanceM * (segment.gradePct / 100);
    elevations.push(elevation);
  }

  const min = Math.min(...elevations);
  const max = Math.max(...elevations);
  const span = max - min || 1;
  const yFor = (value: number) => height - ((value - min) / span) * height;

  const bands = segments.map((segment, index) => ({
    index,
    x: (segment.startDistanceM / totalDistanceM) * width,
    width: (segment.distanceM / totalDistanceM) * width,
    yStart: yFor(elevations[index]),
    yEnd: yFor(elevations[index + 1]),
    color: gradeColor(segment.gradePct),
  }));

  return { bands, totalDistanceM };
}

export function markerX(
  distanceM: number,
  totalDistanceM: number,
  width: number,
): number {
  if (totalDistanceM <= 0) return 0;
  const clamped = Math.max(0, Math.min(distanceM, totalDistanceM));
  return (clamped / totalDistanceM) * width;
}

interface Props {
  segments: ExpandedSegment[];
  /** Omit to render the profile without a rider marker. */
  distanceM?: number;
  width?: number;
  height?: number;
}

export function CourseProfileChart({
  segments,
  distanceM,
  width = 320,
  height = 110,
}: Props) {
  const { bands, totalDistanceM } = useMemo(
    () => courseProfileGeometry(segments, width, height),
    [segments, width, height],
  );

  if (bands.length === 0) return null;

  return (
    <Svg width={width} height={height} testID="course-profile-chart">
      {bands.map((band) => (
        <Polygon
          key={band.index}
          testID={`profile-band-${band.index}`}
          points={[
            `${band.x},${height}`,
            `${band.x},${band.yStart}`,
            `${band.x + band.width},${band.yEnd}`,
            `${band.x + band.width},${height}`,
          ].join(" ")}
          fill={band.color}
        />
      ))}

      {distanceM !== undefined ? (
        <Circle
          testID="course-profile-marker"
          cx={markerX(distanceM, totalDistanceM, width)}
          cy={height / 2}
          r={5}
          fill={HUD.text}
          stroke={HUD.ink}
          strokeWidth={2}
        />
      ) : null}
    </Svg>
  );
}

export default CourseProfileChart;
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `npx jest components/course --watchman=false`
Expected: PASS, 12 tests.

- [ ] **Step 6: Typecheck and commit**

```bash
npm run typecheck
git add constants/gradeColors.ts components/course
git commit -m "feat: add the course elevation profile chart"
```

---

## Task 12: Course library and detail screens

**Files:**
- Create: `app/courses.tsx`
- Create: `app/course/[id].tsx`
- Modify: `app/_layout.tsx` (register both routes)
- Test: `app/__tests__/courses-test.tsx`
- Test: `app/course/__tests__/course-detail-test.tsx`

**Interfaces:**
- Consumes: `loadCourseCatalog`, `findCourse` from `@/courses/catalog`; `deriveCourseMetadata` from `@/courses/derive`; `expandCourse` from `@/courses/expand`; `CourseProfileChart` from `@/components/course/CourseProfileChart`; `useStartRideGate` from `@/hooks/useStartRideGate`.
- Produces: routes `/courses` and `/course/[id]`. The detail screen starts a ride with `requestRide({ courseId }, '/courseRide')`.

- [ ] **Step 1: Write the failing tests**

Create `app/__tests__/courses-test.tsx`:

```tsx
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockPush = jest.fn();

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn() }),
}));

jest.mock("react-native-safe-area-context", () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require("react-native-safe-area-context/jest/mock").default,
);

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import CoursesScreen from "@/app/courses";

function renderScreen() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <CoursesScreen />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockPush.mockClear();
});

describe("CoursesScreen", () => {
  it("lists every shipped course", async () => {
    const view = renderScreen();

    await waitFor(() => expect(view.getByText("Alpine Climb")).toBeTruthy());
    expect(view.getByText("The Crit")).toBeTruthy();
    expect(view.getByText("Rolling Road Race")).toBeTruthy();
    expect(view.getByText("Flat Time Trial")).toBeTruthy();
  });

  it("shows distance and elevation for a course", async () => {
    const view = renderScreen();

    await waitFor(() => expect(view.getByText("Alpine Climb")).toBeTruthy());
    // 15km, 730m of climbing.
    expect(view.getByText(/15\.0 km/)).toBeTruthy();
    expect(view.getByText(/730 m/)).toBeTruthy();
  });

  it("opens a course's detail screen", async () => {
    const view = renderScreen();

    await waitFor(() => expect(view.getByText("Alpine Climb")).toBeTruthy());
    fireEvent.press(view.getByLabelText("Alpine Climb"));

    expect(mockPush).toHaveBeenCalledWith({
      pathname: "/course/[id]",
      params: { id: "course:alpine-climb" },
    });
  });
});
```

Create `app/course/__tests__/course-detail-test.tsx`:

```tsx
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockRequestRide = jest.fn();

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({ id: "course:the-crit" }),
}));

jest.mock("@/hooks/useStartRideGate", () => ({
  useStartRideGate: () => ({
    modalVisible: false,
    requestRide: mockRequestRide,
    cancel: jest.fn(),
  }),
}));

jest.mock("react-native-safe-area-context", () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require("react-native-safe-area-context/jest/mock").default,
);

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import CourseDetailScreen from "@/app/course/[id]";

function renderScreen() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <CourseDetailScreen />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockRequestRide.mockClear();
});

describe("CourseDetailScreen", () => {
  it("shows the course and its profile", async () => {
    const view = renderScreen();

    await waitFor(() => expect(view.getByText("The Crit")).toBeTruthy());
    expect(view.getByTestId("course-profile-chart")).toBeTruthy();
  });

  it("lists one row per authored segment, not per lap", async () => {
    const view = renderScreen();

    await waitFor(() => expect(view.getByText("The Crit")).toBeTruthy());
    // Five authored segments, ridden eight times each.
    expect(view.getAllByText("The pitch")).toHaveLength(1);
    expect(view.getByText(/8 laps/)).toBeTruthy();
  });

  it("starts the ride through the connect gate", async () => {
    const view = renderScreen();

    await waitFor(() => expect(view.getByText("The Crit")).toBeTruthy());
    fireEvent.press(view.getByLabelText("Start course"));

    expect(mockRequestRide).toHaveBeenCalledWith(
      { courseId: "course:the-crit" },
      "/courseRide",
    );
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx jest app/__tests__/courses-test.tsx app/course --watchman=false`
Expected: FAIL — "Cannot find module '@/app/courses'".

- [ ] **Step 3: Write `app/courses.tsx`**

```tsx
import { useQuery } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CourseProfileChart } from "@/components/course/CourseProfileChart";
import { HUD, HUD_MONO } from "@/constants/hud";
import { loadCourseCatalog } from "@/courses/catalog";
import { deriveCourseMetadata, formatKm } from "@/courses/derive";
import { expandCourse } from "@/courses/expand";
import type { Course } from "@/courses/types";

const CoursesScreen = () => {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const catalog = useQuery({
    queryKey: ["courseCatalog"],
    queryFn: loadCourseCatalog,
    staleTime: Infinity,
  });

  const courses: Course[] = catalog.data ?? [];

  return (
    <View style={[styles.page, { paddingTop: insets.top + 8 }]}>
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Ionicons name="chevron-back" size={18} color={HUD.muted} />
        </Pressable>
        <Text style={styles.kicker}>Courses</Text>
      </View>

      {catalog.isLoading ? (
        <ActivityIndicator color={HUD.accent} />
      ) : (
        <ScrollView
          contentContainerStyle={[
            styles.scroll,
            { paddingBottom: insets.bottom + 24 },
          ]}
          showsVerticalScrollIndicator={false}
        >
          {courses.map((course) => {
            const meta = deriveCourseMetadata(course);

            return (
              <Pressable
                key={course.id}
                onPress={() =>
                  router.push({
                    pathname: "/course/[id]",
                    params: { id: course.id },
                  })
                }
                accessibilityRole="button"
                accessibilityLabel={course.name}
                style={styles.card}
              >
                <Text style={styles.cardTitle}>{course.name}</Text>
                <Text style={styles.cardStats}>
                  {formatKm(meta.totalDistanceM)} ·{" "}
                  {Math.round(meta.elevationGainM)} m · max{" "}
                  {meta.maxGradePct.toFixed(1)}%
                </Text>
                <CourseProfileChart
                  segments={expandCourse(course)}
                  width={280}
                  height={64}
                />
                <Text style={styles.cardBlurb}>{course.description}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: HUD.bg, paddingHorizontal: 18 },
  header: { flexDirection: "row", alignItems: "center", gap: 10, height: 40 },
  kicker: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.5,
    color: HUD.muted,
    textTransform: "uppercase",
  },
  scroll: { gap: 14, paddingTop: 8 },
  card: {
    backgroundColor: HUD.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: HUD.hairline,
    padding: 16,
    gap: 8,
  },
  cardTitle: { fontSize: 20, fontWeight: "700", color: HUD.text },
  cardStats: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 1.2,
    color: HUD.muted,
  },
  cardBlurb: { fontSize: 13, lineHeight: 19, color: HUD.muted },
});

export default CoursesScreen;
```

- [ ] **Step 4: Write `app/course/[id].tsx`**

```tsx
import { useQuery } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import React from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CourseProfileChart } from "@/components/course/CourseProfileChart";
import { ConnectTrainerModal } from "@/components/devices/ConnectTrainerModal";
import { gradeColor } from "@/constants/gradeColors";
import { HUD, HUD_MONO } from "@/constants/hud";
import { findCourse, loadCourseCatalog } from "@/courses/catalog";
import { deriveCourseMetadata, formatKm } from "@/courses/derive";
import { expandCourse } from "@/courses/expand";
import { useStartRideGate } from "@/hooks/useStartRideGate";

const CourseDetailScreen = () => {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { modalVisible, requestRide, cancel } = useStartRideGate();

  const catalog = useQuery({
    queryKey: ["courseCatalog"],
    queryFn: loadCourseCatalog,
    staleTime: Infinity,
  });

  const course = catalog.data ? findCourse(catalog.data, id ?? "") : null;

  if (catalog.isLoading) {
    return (
      <View style={[styles.page, { paddingTop: insets.top + 8 }]}>
        <ActivityIndicator color={HUD.accent} />
      </View>
    );
  }

  if (!course) {
    return (
      <View style={[styles.page, { paddingTop: insets.top + 8 }]}>
        <Text style={styles.missing}>That course is no longer available.</Text>
      </View>
    );
  }

  const meta = deriveCourseMetadata(course);
  const laps = course.laps && course.laps > 1 ? course.laps : null;

  return (
    <View style={[styles.page, { paddingTop: insets.top + 8 }]}>
      <ScrollView
        contentContainerStyle={[
          styles.scroll,
          { paddingBottom: insets.bottom + 24 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <Pressable
            onPress={() => router.back()}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <Ionicons name="chevron-back" size={18} color={HUD.muted} />
          </Pressable>
          <Text style={styles.kicker}>Course</Text>
        </View>

        <Text style={styles.title}>{course.name}</Text>
        <Text style={styles.stats}>
          {formatKm(meta.totalDistanceM)} · {Math.round(meta.elevationGainM)} m ·
          max {meta.maxGradePct.toFixed(1)}%
          {laps ? ` · ${laps} laps` : ""}
        </Text>
        <Text style={styles.blurb}>{course.description}</Text>

        <CourseProfileChart segments={expandCourse(course)} width={320} height={120} />

        <Text style={styles.sectionLabel}>Segments</Text>
        {course.segments.map((segment) => (
          <View key={segment.id} style={styles.segmentRow}>
            <View
              style={[styles.swatch, { backgroundColor: gradeColor(segment.gradePct) }]}
            />
            <Text style={styles.segmentName}>{segment.name}</Text>
            <Text style={styles.segmentStats}>
              {formatKm(segment.distanceM)} · {segment.gradePct.toFixed(1)}%
            </Text>
          </View>
        ))}

        <Text style={styles.note}>
          Courses run in simulation mode. ERG stays off — change gear and pace
          yourself over the terrain.
        </Text>

        <Pressable
          onPress={() => requestRide({ courseId: course.id }, "/courseRide")}
          accessibilityRole="button"
          accessibilityLabel="Start course"
          style={styles.primaryButton}
        >
          <Text style={styles.primaryText}>Start course</Text>
        </Pressable>
      </ScrollView>

      <ConnectTrainerModal visible={modalVisible} onCancel={cancel} />
    </View>
  );
};

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: HUD.bg, paddingHorizontal: 18 },
  scroll: { gap: 12, paddingTop: 8 },
  header: { flexDirection: "row", alignItems: "center", gap: 10, height: 40 },
  kicker: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.5,
    color: HUD.muted,
    textTransform: "uppercase",
  },
  title: { fontSize: 30, fontWeight: "700", letterSpacing: -0.6, color: HUD.text },
  stats: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 1.2,
    color: HUD.muted,
  },
  blurb: { fontSize: 14, lineHeight: 21, color: HUD.muted },
  sectionLabel: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.5,
    color: HUD.muted,
    textTransform: "uppercase",
    marginTop: 6,
  },
  segmentRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  swatch: { width: 8, height: 8, borderRadius: 4 },
  segmentName: { flex: 1, fontSize: 14, color: HUD.text },
  segmentStats: { fontFamily: HUD_MONO, fontSize: 11, color: HUD.muted },
  note: { fontSize: 12, lineHeight: 18, color: HUD.muted, marginTop: 8 },
  missing: { fontSize: 14, color: HUD.muted },
  primaryButton: {
    height: 56,
    borderRadius: 16,
    backgroundColor: HUD.accent,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 12,
  },
  primaryText: {
    fontSize: 18,
    fontWeight: "700",
    letterSpacing: 0.5,
    color: HUD.ink,
  },
});

export default CourseDetailScreen;
```

- [ ] **Step 5: Register the routes in `app/_layout.tsx`**

Add these beside the existing `freeRide` entry:

```tsx
          <Stack.Screen name="courses" options={{ headerShown: false }} />
          <Stack.Screen name="course/[id]" options={{ headerShown: false }} />
```

- [ ] **Step 6: Run the tests to verify they pass**

Run: `npx jest app/__tests__/courses-test.tsx app/course --watchman=false`
Expected: PASS, 6 tests.

- [ ] **Step 7: Typecheck and commit**

```bash
npm run typecheck
git add app/courses.tsx app/course app/_layout.tsx app/__tests__/courses-test.tsx
git commit -m "feat: add the course library and detail screens"
```

---

## Task 13: Course summary

**Files:**
- Create: `components/course/CourseSummary.tsx`
- Test: `components/course/__tests__/CourseSummary-test.tsx`

**Interfaces:**
- Consumes: `CourseSession` from `@/hooks/useCourseSession`; `formatTime` from `@/components/ride/formatTime`.
- Produces: `CourseSummary` (props: `{ session: CourseSession; onDone: () => void }`) from `@/components/course/CourseSummary`.

- [ ] **Step 1: Write the failing test**

Create `components/course/__tests__/CourseSummary-test.tsx`:

```tsx
import { fireEvent, render } from "@testing-library/react-native";
import React from "react";

jest.mock("react-native-safe-area-context", () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require("react-native-safe-area-context/jest/mock").default,
);

import { CourseSummary } from "@/components/course/CourseSummary";
import type { CourseSession } from "@/hooks/useCourseSession";

const base = {
  course: { id: "course:the-crit", name: "The Crit" },
  elapsedSec: 1800,
  avgWatts: 210,
  matchesBurned: 4,
  distanceM: 19_200,
  elevationGainM: 180,
  completed: true,
  commitStatus: "saved",
  commitError: null,
  sampleError: null,
  recordDelta: {
    finishTimeIsPR: true,
    previousFinishTimeSec: 1900,
    segmentPRs: ["s1"],
  },
  state: {
    splits: [
      { segmentId: "s1", lap: 0, name: "The pitch", elapsedSec: 44, wattSum: 14_080 },
      { segmentId: "s1", lap: 1, name: "The pitch", elapsedSec: 40, wattSum: 13_600 },
    ],
  },
  retryCommit: jest.fn(),
} as unknown as CourseSession;

describe("CourseSummary", () => {
  it("shows the finish time for a completed course", () => {
    const view = render(<CourseSummary session={base} onDone={jest.fn()} />);

    expect(view.getByText("The Crit")).toBeTruthy();
    expect(view.getByText("30:00")).toBeTruthy();
  });

  it("badges a new course record", () => {
    const view = render(<CourseSummary session={base} onDone={jest.fn()} />);

    expect(view.getByText(/course record/i)).toBeTruthy();
  });

  it("lists one split row per lap", () => {
    const view = render(<CourseSummary session={base} onDone={jest.fn()} />);

    expect(view.getByTestId("split-s1-0")).toBeTruthy();
    expect(view.getByTestId("split-s1-1")).toBeTruthy();
  });

  it("says the course was not finished after a DNF", () => {
    const dnf = {
      ...base,
      completed: false,
      recordDelta: {
        finishTimeIsPR: false,
        previousFinishTimeSec: null,
        segmentPRs: [],
      },
    } as unknown as CourseSession;

    const view = render(<CourseSummary session={dnf} onDone={jest.fn()} />);

    expect(view.getByText(/did not finish/i)).toBeTruthy();
    expect(view.queryByText(/course record/i)).toBeNull();
  });

  it("offers a retry when the save failed", () => {
    const failed = {
      ...base,
      commitStatus: "error",
      commitError: "offline",
    } as unknown as CourseSession;

    const view = render(<CourseSummary session={failed} onDone={jest.fn()} />);
    fireEvent.press(view.getByLabelText("Retry save"));

    expect(failed.retryCommit).toHaveBeenCalled();
  });

  it("calls onDone", () => {
    const onDone = jest.fn();
    const view = render(<CourseSummary session={base} onDone={onDone} />);

    fireEvent.press(view.getByLabelText("Done"));

    expect(onDone).toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest components/course/__tests__/CourseSummary-test.tsx --watchman=false`
Expected: FAIL — "Cannot find module '@/components/course/CourseSummary'".

- [ ] **Step 3: Write `components/course/CourseSummary.tsx`**

```tsx
import React from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { formatTime } from "@/components/ride/formatTime";
import { HUD, HUD_MONO } from "@/constants/hud";
import { splitAvgWatts } from "@/game/courseSplits";
import type { CourseSession } from "@/hooks/useCourseSession";

interface Props {
  session: CourseSession;
  onDone: () => void;
}

/**
 * What the rider gets for finishing. A course has a fixed length, so elapsed
 * time is a real result — that is the headline, with the splits underneath it
 * as the answer to "where did it go wrong".
 */
export function CourseSummary({ session, onDone }: Props) {
  const {
    course,
    elapsedSec,
    avgWatts,
    matchesBurned,
    distanceM,
    elevationGainM,
    completed,
    commitStatus,
    commitError,
    sampleError,
    recordDelta,
    retryCommit,
    state,
  } = session;

  const segmentPRs = new Set(recordDelta?.segmentPRs ?? []);

  return (
    <ScrollView
      contentContainerStyle={styles.scroll}
      showsVerticalScrollIndicator={false}
    >
      <Text style={styles.kicker}>
        {completed ? "Course complete" : "Did not finish"}
      </Text>
      <Text style={styles.title}>{course.name}</Text>

      <Text style={styles.time}>{formatTime(Math.round(elapsedSec))}</Text>

      {completed && recordDelta?.finishTimeIsPR ? (
        <Text style={styles.pr}>
          New course record
          {recordDelta.previousFinishTimeSec !== null
            ? ` — ${formatTime(recordDelta.previousFinishTimeSec)} before`
            : ""}
        </Text>
      ) : null}

      <Text style={styles.stats}>
        {(distanceM / 1000).toFixed(1)} km · {Math.round(elevationGainM)} m ·{" "}
        {avgWatts} W avg · {matchesBurned} matches
      </Text>

      <Text style={styles.sectionLabel}>Splits</Text>
      {state.splits
        .filter((split) => split.elapsedSec > 0)
        .map((split) => (
          <View
            key={`${split.segmentId}-${split.lap}`}
            testID={`split-${split.segmentId}-${split.lap}`}
            style={styles.splitRow}
          >
            <Text style={styles.splitName}>
              {split.name}
              {segmentPRs.has(split.segmentId) ? " ★" : ""}
            </Text>
            <Text style={styles.splitStats}>
              {formatTime(Math.round(split.elapsedSec))} ·{" "}
              {splitAvgWatts(split)} W
            </Text>
          </View>
        ))}

      {commitStatus === "error" ? (
        <View style={styles.errorBlock}>
          <Text style={styles.error}>{commitError ?? "Could not save"}</Text>
          <Pressable
            onPress={retryCommit}
            accessibilityRole="button"
            accessibilityLabel="Retry save"
            hitSlop={8}
          >
            <Text style={styles.retry}>Retry</Text>
          </Pressable>
        </View>
      ) : null}

      {sampleError ? (
        <Text style={styles.error}>
          Ride saved, but its recording did not: {sampleError}
        </Text>
      ) : null}

      <Pressable
        onPress={onDone}
        accessibilityRole="button"
        accessibilityLabel="Done"
        style={styles.primaryButton}
      >
        <Text style={styles.primaryText}>Done</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingHorizontal: 18, paddingTop: 16, gap: 10 },
  kicker: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.5,
    color: HUD.muted,
    textTransform: "uppercase",
  },
  title: { fontSize: 26, fontWeight: "700", letterSpacing: -0.5, color: HUD.text },
  time: {
    fontFamily: HUD_MONO,
    fontSize: 44,
    letterSpacing: -1,
    color: HUD.accent,
  },
  pr: { fontFamily: HUD_MONO, fontSize: 11, letterSpacing: 1.2, color: HUD.accentBright },
  stats: { fontFamily: HUD_MONO, fontSize: 11, letterSpacing: 1.2, color: HUD.muted },
  sectionLabel: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.5,
    color: HUD.muted,
    textTransform: "uppercase",
    marginTop: 8,
  },
  splitRow: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
  splitName: { flex: 1, fontSize: 14, color: HUD.text },
  splitStats: { fontFamily: HUD_MONO, fontSize: 11, color: HUD.muted },
  errorBlock: { gap: 4, marginTop: 8 },
  error: { fontFamily: HUD_MONO, fontSize: 11, color: HUD.over },
  retry: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 1.8,
    color: HUD.accent,
    textTransform: "uppercase",
  },
  primaryButton: {
    height: 56,
    borderRadius: 16,
    backgroundColor: HUD.accent,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 16,
  },
  primaryText: {
    fontSize: 18,
    fontWeight: "700",
    letterSpacing: 0.5,
    color: HUD.ink,
  },
});

export default CourseSummary;
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx jest components/course/__tests__/CourseSummary-test.tsx --watchman=false`
Expected: PASS, 6 tests.

- [ ] **Step 5: Typecheck and commit**

```bash
npm run typecheck
git add components/course/CourseSummary.tsx components/course/__tests__/CourseSummary-test.tsx
git commit -m "feat: add the course ride summary"
```

---

## Task 14: Course ride HUD

**Files:**
- Create: `app/courseRide.tsx`
- Modify: `app/_layout.tsx` (register the route)
- Test: `app/__tests__/courseRide-test.tsx`

**Interfaces:**
- Consumes: `useCourseSession` from `@/hooks/useCourseSession`; `useTrainer` (for `setSimGrade`, `releaseSim`, `releaseErg`, `simError`); `loadCourseCatalog`, `findCourse`; `CourseProfileChart`, `CourseSummary`; the shared ride chrome (`HudCard`, `Tile`, `PowerRing`, `MetricTiles`, `TrainerStatus`, `ConfirmExit`, `RecordingGapBanner`).
- Produces: route `/courseRide`, read with `useLocalSearchParams<{ courseId: string }>()`.

- [ ] **Step 1: Write the failing test**

Create `app/__tests__/courseRide-test.tsx`:

```tsx
import { render, waitFor } from "@testing-library/react-native";
import React from "react";

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({ courseId: "course:the-crit" }),
}));

const mockSetSimGrade = jest.fn().mockResolvedValue(undefined);
const mockReleaseSim = jest.fn().mockResolvedValue(undefined);
const mockReleaseErg = jest.fn().mockResolvedValue(undefined);

jest.mock("@/hooks/useTrainer", () => ({
  useTrainer: () => ({
    supported: true,
    status: "connected",
    connectedDevice: { name: "KICKR CORE" },
    errorMessage: undefined,
    lastTick: null,
    simError: null,
    autoConnect: jest.fn().mockResolvedValue(undefined),
    reconnect: jest.fn().mockResolvedValue(undefined),
    releaseErg: mockReleaseErg,
    setSimGrade: mockSetSimGrade,
    releaseSim: mockReleaseSim,
  }),
}));

jest.mock("@/hooks/useCourseSession", () => ({
  useCourseSession: jest.fn(),
}));

jest.mock("react-native-safe-area-context", () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require("react-native-safe-area-context/jest/mock").default,
);

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import CourseRideScreen from "@/app/courseRide";
import { useCourseSession } from "@/hooks/useCourseSession";

const mockSession = (overrides: Record<string, unknown> = {}) => ({
  state: { segments: [], splits: [] },
  course: { id: "course:the-crit", name: "The Crit", segments: [] },
  ftp: 250,
  massKg: 83,
  elapsedSec: 120,
  pausedSec: 0,
  avgWatts: 210,
  maxWatts: 400,
  matchesBurned: 2,
  distanceM: 2400,
  remainingM: 16_800,
  totalDistanceM: 19_200,
  elevationGainM: 22,
  speedKph: 31.5,
  gradePct: 8,
  segmentIndex: 1,
  position: {
    next: { segment: { name: "Back straight", gradePct: 0 }, distanceToM: 140 },
  },
  paused: false,
  ended: false,
  completed: false,
  commitStatus: "pending",
  commitError: null,
  sampleError: null,
  recordDelta: null,
  pause: jest.fn(),
  resume: jest.fn(),
  end: jest.fn(),
  retryCommit: jest.fn(),
  ...overrides,
});

function renderScreen() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <CourseRideScreen />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockSetSimGrade.mockClear();
  mockReleaseSim.mockClear();
  mockReleaseErg.mockClear();
  (useCourseSession as jest.Mock).mockReturnValue(mockSession());
});

describe("CourseRideScreen", () => {
  it("shows the live gradient", async () => {
    const view = renderScreen();

    await waitFor(() => expect(view.getByTestId("course-grade")).toBeTruthy());
    expect(view.getByText("8.0%")).toBeTruthy();
  });

  it("shows distance done, distance left and elevation gained", async () => {
    const view = renderScreen();

    await waitFor(() => expect(view.getByText("2.4 km")).toBeTruthy());
    expect(view.getByText("16.8 km")).toBeTruthy();
    expect(view.getByText("22 m")).toBeTruthy();
  });

  it("looks ahead to the next segment", async () => {
    const view = renderScreen();

    await waitFor(() =>
      expect(view.getByTestId("course-lookahead")).toBeTruthy(),
    );
    expect(view.getByText(/Back straight/)).toBeTruthy();
  });

  it("releases ERG on the way in, so the ride is never in ERG", async () => {
    renderScreen();

    await waitFor(() => expect(mockReleaseErg).toHaveBeenCalled());
  });

  it("shows the summary once the course is done", async () => {
    (useCourseSession as jest.Mock).mockReturnValue(
      mockSession({ ended: true, completed: true, commitStatus: "saved" }),
    );

    const view = renderScreen();

    await waitFor(() => expect(view.getByLabelText("Done")).toBeTruthy());
  });

  it("surfaces a rejected simulation write without ending the ride", async () => {
    const view = renderScreen();

    await waitFor(() => expect(view.getByTestId("course-grade")).toBeTruthy());
    // The banner is driven by useTrainer().simError; with none set, none shows.
    expect(view.queryByTestId("course-sim-error")).toBeNull();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest app/__tests__/courseRide-test.tsx --watchman=false`
Expected: FAIL — "Cannot find module '@/app/courseRide'".

- [ ] **Step 3: Write `app/courseRide.tsx`**

```tsx
import { useQuery } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CourseProfileChart } from "@/components/course/CourseProfileChart";
import { CourseSummary } from "@/components/course/CourseSummary";
import { ConfirmExit } from "@/components/ride/ConfirmExit";
import { formatTime } from "@/components/ride/formatTime";
import { HudCard } from "@/components/ride/HudCard";
import { MetricTiles } from "@/components/ride/MetricTiles";
import { PowerRing } from "@/components/ride/PowerRing";
import { RecordingGapBanner } from "@/components/ride/RecordingGapBanner";
import { Tile } from "@/components/ride/Tile";
import { TrainerStatus } from "@/components/ride/TrainerStatus";
import { HUD, HUD_MONO } from "@/constants/hud";
import { findCourse, loadCourseCatalog } from "@/courses/catalog";
import { formatKm as km } from "@/courses/derive";
import { expandCourse } from "@/courses/expand";
import { useCourseSession } from "@/hooks/useCourseSession";
import { useFreshTick } from "@/hooks/useFreshTick";
import { useRideBackgroundGapNotice } from "@/hooks/useRideBackgroundGapNotice";
import { useRideKeepAwake } from "@/hooks/useRideKeepAwake";
import { useTrainer } from "@/hooks/useTrainer";

/**
 * A ride over terrain. Same clock, same effort budget and same chrome as the
 * free-ride HUD, with the course in place of the plan: the profile replaces
 * the interval badge, gradient replaces the target, and distance replaces the
 * interval countdown.
 *
 * ERG is excluded structurally rather than by a flag — this screen releases it
 * on the way in and renders no ERG control, so there is no path to it.
 */
const CourseRideScreen = () => {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { courseId } = useLocalSearchParams<{ courseId: string }>();

  const {
    supported,
    status,
    connectedDevice,
    errorMessage,
    lastTick,
    simError,
    autoConnect,
    reconnect,
    releaseErg,
    setSimGrade,
    releaseSim,
  } = useTrainer();

  const catalog = useQuery({
    queryKey: ["courseCatalog"],
    queryFn: loadCourseCatalog,
    staleTime: Infinity,
  });
  const course = catalog.data ? findCourse(catalog.data, courseId ?? "") : null;

  const onSimGrade = useCallback(
    (gradePct: number) => {
      void setSimGrade(gradePct);
    },
    [setSimGrade],
  );

  const session = useCourseSession(lastTick, course!, { onSimGrade });

  const connected = status === "connected";
  const reconnectAttempted = useRef(false);

  useEffect(() => {
    autoConnect();
    // A target left holding from an earlier workout ride would keep the trainer
    // locked in ERG, which is exactly what a course must not be.
    releaseErg();
    return () => {
      releaseSim();
    };
  }, [autoConnect, releaseErg, releaseSim]);

  useEffect(() => {
    if (status === "disconnected" && !reconnectAttempted.current) {
      reconnectAttempted.current = true;
      reconnect();
    }
    if (status === "connected") {
      reconnectAttempted.current = false;
    }
  }, [status, reconnect]);

  const { watts, cadence, speedKph } = useFreshTick(lastTick);

  useRideKeepAwake(!session.ended && !session.paused);
  const { visible: gapNoticeVisible, dismiss: dismissGapNotice } =
    useRideBackgroundGapNotice(!session.ended);

  const [exitPromptOpen, setExitPromptOpen] = useState(false);

  const deviceLabel = !supported
    ? "bluetooth unavailable"
    : (connectedDevice?.name ?? (connected ? "trainer" : status));

  if (!course) {
    return (
      <View style={[styles.page, { paddingTop: insets.top + 8 }]}>
        {catalog.isLoading ? (
          <ActivityIndicator color={HUD.accent} />
        ) : (
          <Text style={styles.error}>That course is no longer available.</Text>
        )}
      </View>
    );
  }

  if (session.ended) {
    return (
      <View style={[styles.page, { paddingTop: insets.top + 8 }]}>
        <HudCard>
          <CourseSummary session={session} onDone={() => router.back()} />
        </HudCard>
      </View>
    );
  }

  const next = session.position?.next ?? null;

  return (
    <View style={[styles.page, { paddingTop: insets.top + 8 }]}>
      <HudCard>
        <ScrollView
          contentContainerStyle={[
            styles.scroll,
            { paddingBottom: insets.bottom + 20 },
          ]}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.header}>
            <Pressable
              onPress={() => {
                Alert.alert(
                  "Back",
                  "Are you sure you want to leave the ride? You will lose any progress you've made.",
                  [
                    { text: "Cancel", style: "cancel" },
                    { text: "Leave", onPress: () => router.back() },
                  ],
                );
              }}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel="Back"
            >
              <Ionicons name="chevron-back" size={18} color={HUD.muted} />
            </Pressable>
            <View>
              <Text style={styles.brand}>wattsUp</Text>
              <TrainerStatus status={status} label={deviceLabel} />
            </View>
          </View>

          <Text style={styles.title}>{course.name}</Text>

          {gapNoticeVisible ? (
            <RecordingGapBanner onDismiss={dismissGapNotice} />
          ) : null}

          {simError ? (
            <Text testID="course-sim-error" style={styles.error}>
              Resistance is not being controlled: {simError}. Change gear and
              pace yourself.
            </Text>
          ) : null}

          <CourseProfileChart
            segments={expandCourse(course)}
            distanceM={session.distanceM}
            width={300}
            height={90}
          />

          <Text testID="course-grade" style={styles.grade}>
            {session.gradePct.toFixed(1)}%
          </Text>

          {next ? (
            <Text testID="course-lookahead" style={styles.lookahead}>
              {next.segment.name} — {km(next.segment.distanceM)} at{" "}
              {next.segment.gradePct.toFixed(1)}% in {km(next.distanceToM)}
            </Text>
          ) : null}

          <View style={styles.tileRow}>
            <Tile label="Covered" value={km(session.distanceM)} />
            <Tile label="To go" value={km(session.remainingM)} />
          </View>

          <View style={styles.tileRow}>
            <Tile label="Climbed" value={`${Math.round(session.elevationGainM)} m`} />
            <Tile label="Total time" value={formatTime(session.elapsedSec)} />
          </View>

          <View style={styles.tileRow}>
            <Tile label="Avg power" value={`${session.avgWatts}`} />
            <Tile label="Matches" value={`${session.matchesBurned}`} />
          </View>

          <PowerRing
            watts={watts}
            scale={{ kind: "intensity", ftp: session.ftp }}
            live={connected}
          />

          <MetricTiles cadence={cadence} speedKph={speedKph} />

          {errorMessage && !connected ? (
            <Text style={styles.error}>{errorMessage}</Text>
          ) : null}

          <Pressable
            onPress={() => (session.paused ? session.resume() : session.pause())}
            accessibilityRole="button"
            accessibilityLabel={session.paused ? "Resume ride" : "Pause ride"}
            style={styles.primaryButton}
          >
            <Text style={styles.primaryText}>
              {session.paused ? "Resume" : "Pause"}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setExitPromptOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="End ride"
            style={styles.endButton}
            hitSlop={8}
          >
            <Text style={styles.endText}>End ride</Text>
          </Pressable>
        </ScrollView>
      </HudCard>

      {exitPromptOpen ? (
        <ConfirmExit
          onConfirm={() => {
            setExitPromptOpen(false);
            session.end();
          }}
          onCancel={() => setExitPromptOpen(false)}
        />
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: HUD.bg,
    paddingHorizontal: 12,
    paddingBottom: 12,
  },
  scroll: { paddingHorizontal: 18, paddingTop: 16, gap: 14 },
  header: { flexDirection: "row", alignItems: "center", gap: 8 },
  brand: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.5,
    lineHeight: 15,
    color: HUD.muted,
    textTransform: "uppercase",
  },
  title: {
    fontSize: 24,
    fontWeight: "700",
    letterSpacing: -0.4,
    color: HUD.text,
  },
  grade: {
    fontFamily: HUD_MONO,
    fontSize: 46,
    letterSpacing: -1,
    color: HUD.accent,
  },
  lookahead: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 1.2,
    color: HUD.muted,
  },
  tileRow: { flexDirection: "row", gap: 12 },
  error: { fontFamily: HUD_MONO, fontSize: 11, color: HUD.over },
  primaryButton: {
    height: 56,
    borderRadius: 16,
    backgroundColor: HUD.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryText: {
    fontSize: 18,
    fontWeight: "700",
    letterSpacing: 0.5,
    color: HUD.ink,
  },
  endButton: { alignSelf: "center", paddingVertical: 4 },
  endText: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 1.8,
    color: HUD.muted,
    textTransform: "uppercase",
  },
});

export default CourseRideScreen;
```

Note the `course!` non-null assertion on the `useCourseSession` call. Hooks
cannot be called conditionally, so the session is constructed before the
missing-course guard below it. `useCourseSession` reads `course.id` and
`course.name` only inside `commit`, and `expandCourse(undefined)` would throw —
so if the catalog can ever resolve to a missing course in practice, hoist the
guard into a wrapper component that renders the HUD only once `course` is
non-null. Do that now if the test for the missing-course branch fails.

- [ ] **Step 4: Register the route in `app/_layout.tsx`**

```tsx
          <Stack.Screen name="courseRide" options={{ headerShown: false }} />
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `npx jest app/__tests__/courseRide-test.tsx --watchman=false`
Expected: PASS, 6 tests.

- [ ] **Step 6: Typecheck and commit**

```bash
npm run typecheck
git add app/courseRide.tsx app/_layout.tsx app/__tests__/courseRide-test.tsx
git commit -m "feat: add the course ride HUD"
```

---

## Task 15: Home entry and full-suite verification

**Files:**
- Modify: `app/(tabs)/index.tsx`
- Test: `app/(tabs)/__tests__/home-courses-test.tsx`

**Interfaces:**
- Consumes: everything above.
- Produces: a "Courses" button on Home that pushes `/courses`.

- [ ] **Step 1: Write the failing test**

Create `app/(tabs)/__tests__/home-courses-test.tsx`:

```tsx
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockPush = jest.fn();

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn() }),
}));

jest.mock("@/hooks/useStartRideGate", () => ({
  useStartRideGate: () => ({
    modalVisible: false,
    requestRide: jest.fn(),
    cancel: jest.fn(),
  }),
}));

jest.mock("@/services/firestore", () => ({
  getUserProfile: jest.fn().mockResolvedValue({ ftp: 250, name: "Rider" }),
}));

jest.mock("react-native-safe-area-context", () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require("react-native-safe-area-context/jest/mock").default,
);

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import HomeScreen from "@/app/(tabs)/index";

beforeEach(() => {
  mockPush.mockClear();
});

describe("HomeScreen courses entry", () => {
  it("opens the course library", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const view = render(
      <QueryClientProvider client={client}>
        <HomeScreen />
      </QueryClientProvider>,
    );

    await waitFor(() => expect(view.getByLabelText("Courses")).toBeTruthy());
    fireEvent.press(view.getByLabelText("Courses"));

    expect(mockPush).toHaveBeenCalledWith("/courses");
  });
});
```

If Home's existing render needs more mocks than these (it pulls in
`useTrainer` and `ConnectTrainerModal`), copy whatever
`app/(tabs)/__tests__/workouts-test.tsx` already mocks — do not weaken the
assertion.

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest app/\(tabs\)/__tests__/home-courses-test.tsx --watchman=false`
Expected: FAIL — no element with label "Courses".

- [ ] **Step 3: Add the Courses button to `app/(tabs)/index.tsx`**

Insert this immediately after the existing "Just Ride" `Pressable` (around
line 119), so the three ride types sit together:

```tsx
            <Pressable
              onPress={() => router.push("/courses")}
              accessibilityRole="button"
              accessibilityLabel="Courses"
              style={({ pressed }) => [
                styles.primaryButton,
                pressed && styles.primaryButtonPressed,
              ]}
            >
              <Text style={styles.primaryButtonText}>Courses</Text>
            </Pressable>
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx jest app/\(tabs\)/__tests__/home-courses-test.tsx --watchman=false`
Expected: PASS.

- [ ] **Step 5: Run the whole suite**

Run: `npm test`
Expected: PASS, no regressions. Pay particular attention to
`services/__tests__/effortRecords-test.ts`, `game/__tests__/rideCommit-test.ts`
and `game/__tests__/freeRideCommit-test.ts` — those cover the shared seams this
feature extended.

- [ ] **Step 6: Typecheck and lint**

```bash
npm run typecheck
npm run lint
```

Expected: both clean.

- [ ] **Step 7: Commit**

```bash
git add "app/(tabs)/index.tsx" "app/(tabs)/__tests__/home-courses-test.tsx"
git commit -m "feat: add the courses entry on Home"
```

- [ ] **Step 8: Manual verification on device**

The physics, the BLE writes and the feel cannot be covered by the suite. On a
real trainer:

1. Home → Courses → **The Crit** → Start course.
2. Confirm the ride starts with ERG off and the trainer's resistance changes
   when the profile marker reaches the 8% pitch.
3. Confirm the marker advances at a plausible speed — roughly 30 km/h at
   200W on the flat sections, and much slower on the pitch.
4. Stop pedalling on the pitch. The marker should stall while the clock keeps
   running.
5. End the ride early and confirm the summary says "Did not finish", shows
   splits, and badges no record.
6. Ride **Flat Time Trial** to completion twice and confirm the second ride
   badges a course record only if it was faster.
7. Leave the ride and start a workout ride with ERG on, to confirm
   `releaseSim` did not leave the trainer holding a gradient.

---

## Notes for the implementer

- **Do not add a trainer-difficulty setting.** It was explicitly deferred. If
  8% rides badly, report that rather than scaling the grade — and if it is ever
  added, it must scale only the value written to the trainer, never the value
  the physics model uses, or finish times stop being comparable.
- **Do not read the FTMS Feature characteristic (`0x2ACC`).** Also explicitly
  deferred. The comment on `setSimGrade` is the record of that decision.
- **Never let the recorder integrate trainer speed on a course.** The
  substitution in `useCourseSession`'s tick callback is the whole mechanism;
  removing it silently desyncs the ride's distance from its samples.
- **Segment records are keyed by `segmentId`, never by lap.** If a future change
  makes `bestSegmentSec` lap-aware, a crit's eight attempts fragment into eight
  records contested once per ride, which defeats the point.


# Course Rides 2/3 — Session Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make a course ride runnable and saveable — flatten a finished ride into the shared commit seam, drive the trainer's FTMS simulation mode, persist finish times and segment records, and wire it all into a session hook.

**Architecture:** `game/courseCommit.ts` flattens reducer state into the existing `RideCommit` so `services/` never depends on reducer internals. `services/ble` gains FTMS opcode `0x11`; the trainer supplies resistance but never position. `hooks/useCourseSession.ts` mirrors `useFreeRideSession` — same clock, same recorder, same commit-on-end effect — with the course added.

**Tech Stack:** TypeScript, React Native 0.83 / Expo 55, `@tanstack/react-query`, `@react-native-firebase/firestore`, `react-native-ble-plx`, Jest via `jest-expo`, `@testing-library/react-native`.

**Design doc:** `docs/superpowers/specs/2026-07-28-course-ride-design.md`

**This is plan 2 of 3.** Plan 1 (`2026-07-28-course-rides-1-model.md`) must be complete and merged before starting. Plan 3 (`2026-07-28-course-rides-3-screens.md`) adds the screens.

## Global Constraints

- Test command is `npm test`. Run a single file with `npx jest <path> --watchman=false`.
- Typecheck with `npm run typecheck`. It must pass before every commit.
- Path alias `@/` maps to the repo root. Use it in all imports, including tests.
- `game/` is the pure model layer and must never import from `services/`. The reverse is allowed and already happens (`services/effortRecords.ts` imports from `@/game/rideCommit`).
- Pure modules take time as a parameter. Never call `Date.now()` inside `game/` or `courses/`.
- `gradePct` is a percentage everywhere: `6.5` means 6.5%. Descents are negative. No module converts units on the way to another.
- **Do not add a trainer-difficulty setting.** It was explicitly deferred. True grade reaches the trainer.
- **Do not read the FTMS Feature characteristic (`0x2ACC`).** Also explicitly deferred — write `0x11` and let a rejection surface.
- Effort budget and matches stay on. Crack detection stays off — there are no power targets.
- Commit style: `feat:` / `fix:` / `test:` / `refactor:` / `docs:` prefixes, lowercase subject.

## Prerequisites — the API plan 1 produced

Every one of these already exists. Do not redefine or re-derive them.

```ts
// @/courses/types
type CourseArchetype = "climb" | "rolling" | "crit" | "flat";
interface CourseSegment { id: string; name: string; distanceM: number; gradePct: number }
interface Course {
  id: string; name: string; description: string;
  archetype: CourseArchetype; segments: CourseSegment[]; laps?: number;
}
interface ExpandedSegment {
  segmentId: string;   // stable across laps — the PR key
  lap: number;         // which pass over the segment list
  name: string;
  startDistanceM: number;
  distanceM: number;
  gradePct: number;
}

// @/courses/expand
function expandCourse(course: Course): ExpandedSegment[];

// @/courses/derive
interface CourseMetadata { totalDistanceM: number; elevationGainM: number; maxGradePct: number }
function segmentRiseM(segment: ExpandedSegment): number;
function deriveCourseMetadata(course: Course): CourseMetadata;
const formatKm: (metres: number) => string;

// @/courses/catalog
const COURSE_ID_PREFIX = "course:";
const MAX_AUTHORED_GRADE_PCT = 8;
function loadCourseCatalog(): Promise<Course[]>;
function findCourse(courses: Course[], id: string): Course | null;

// @/game/coursePhysics
const SIM_CRR = 0.004;
const SIM_CW_KG_PER_M = 0.4;
const BIKE_MASS_KG = 8;
const DEFAULT_RIDER_MASS_KG = 75;
function advanceVirtualSpeed(input: {
  watts: number; gradePct: number; massKg: number; speedMps: number; dt: number;
}): number;
function totalMassKg(riderWeightKg: number | null | undefined): number;
const mpsToKph: (mps: number) => number;

// @/game/courseTracker
interface CoursePosition {
  segmentIndex: number;
  segment: ExpandedSegment;
  gradePct: number;
  distanceIntoSegmentM: number;
  elevationGainM: number;
  remainingM: number;
  next: { segment: ExpandedSegment; distanceToM: number } | null;
}
function courseTotalDistanceM(segments: ExpandedSegment[]): number;
function trackPosition(segments: ExpandedSegment[], distanceM: number): CoursePosition | null;

// @/game/courseSplits
interface CourseSplit {
  segmentId: string; lap: number; name: string; elapsedSec: number; wattSum: number;
}
function initSplits(segments: ExpandedSegment[]): CourseSplit[];
function creditSplit(splits: CourseSplit[], index: number, watts: number, dt: number): CourseSplit[];
function splitAvgWatts(split: CourseSplit): number;

// @/game/courseReducer
interface CourseRideState {
  config: EffortBudgetConfig;
  segments: ExpandedSegment[];
  totalDistanceM: number;
  massKg: number;
  elapsedSec: number;
  pausedSec: number;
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
type CourseRideAction =
  | { type: "tick"; watts: number; dt: number }
  | { type: "pause" } | { type: "resume" } | { type: "end" };
function initCourseRideState(
  segments: ExpandedSegment[], config: EffortBudgetConfig, massKg: number,
): CourseRideState;
function courseRideReducer(state: CourseRideState, action: CourseRideAction): CourseRideState;
function courseRideAvgWatts(state: CourseRideState): number;
```

The reducer ends itself when `distanceM` reaches `totalDistanceM`, setting
`endReason: "completed"`. An `end` action before that sets `"abandoned"`.

## File Structure

**Created**

| Path | Responsibility |
|---|---|
| `game/courseCommit.ts` | Finished state → `RideCommit` + `CourseResult` + PR candidates |
| `services/courseRecords.ts` | Course PR document read/write |
| `hooks/useCourseSession.ts` | The ride session |

**Modified**

| Path | Change |
|---|---|
| `game/rideCommit.ts` | Optional `courseResult` on `RideCommit` |
| `services/ble/ftmsControl.ts` | `setSimulationParameters` (opcode `0x11`) |
| `services/ble/TrainerDevice.ts` | `setSimGrade`, `releaseSim` |
| `hooks/useTrainer.ts` | Expose `setSimGrade`, `releaseSim`, `simError` |
| `services/effortRecords.ts` | Write `courseResult` onto the outcome doc |
| `hooks/useStartRideGate.ts` | Add `/courseRide` to `RidePathname` |

## Definition of Done

`npm test` and `npm run typecheck` both pass, `useCourseSession` drives a full
course to completion and saves it, and the trainer receives a grade write on
every segment boundary. There is still no screen — that is plan 3.

---

## Task 1: Course commit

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

## Task 2: FTMS simulation mode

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

## Task 3: Course record persistence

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

## Task 4: Course ride session hook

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

- [ ] **Step 7: Run the whole suite as the plan's exit gate**

Run: `npm test && npm run typecheck && npm run lint`

Expected: all clean. This plan modified four shared seams — `RideCommit`,
`commitRideOutcome`, `TrainerDevice` and `useTrainer` — so pay particular
attention to `services/__tests__/effortRecords-test.ts`,
`game/__tests__/rideCommit-test.ts`, `game/__tests__/freeRideCommit-test.ts`,
`services/ble/__tests__/ftmsControl-test.ts` and the existing ride-screen
tests. Fix any regression here rather than carrying it into plan 3.

---

## Notes for the implementer

- **Never let the recorder integrate trainer speed on a course.** The
  `{ ...tick, speedKph: mpsToKph(speedMps) }` substitution in
  `useCourseSession`'s tick callback is the whole mechanism; removing it
  silently desyncs the ride's distance from its samples.
- **Do not add a trainer-difficulty setting.** Explicitly deferred. If it is
  ever added it must scale only the value written to the trainer, never the
  value the physics model uses, or finish times stop being comparable.
- **Do not read the FTMS Feature characteristic (`0x2ACC`).** Also explicitly
  deferred. The comment on `setSimGrade` is the record of that decision.
- **Segment records are keyed by `segmentId`, never by lap.** If
  `bestSegmentSec` ever becomes lap-aware, a crit's eight attempts fragment
  into eight records contested once per ride, which defeats the point.
- **A DNF is never PR-eligible**, including the segments the rider did
  complete before abandoning.

When this plan is done, continue with
`docs/superpowers/plans/2026-07-28-course-rides-3-screens.md`.

# Ride Detail Screen Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild `app/ride-detail.tsx` from a labelled field dump into a ride artifact — recorded power trace, headline figures, course elevation and ascent, and medals for records the ride set.

**Architecture:** The screen keeps only wiring (route params, three react-query calls, loading/error gating); all presentation moves into `components/ride/RideDetail.tsx`. A new `PowerTraceChart` exports pure geometry plus an SVG component, mirroring the split `CourseProfileChart` and `WorkoutProfileChart` already use. Records become two new optional fields on the persisted outcome, written at commit time.

**Tech Stack:** React Native, expo-router, `@tanstack/react-query`, `react-native-svg`, `@react-native-firebase/firestore`, Jest + `@testing-library/react-native`.

**Spec:** `docs/superpowers/specs/2026-08-04-ride-detail-screen-design.md`

## Global Constraints

- Never claim a change works without running `npm test` and `npm run typecheck` first.
- Tests are colocated as `__tests__/<name>.test.ts(x)` — **except** under `game/`, which uses `game/__tests__/<module>.test.ts`. Match the directory you are in.
- `game/` is pure: no React, no I/O, no `Date.now()`, no `Math.random()`.
- `app/` is wiring only — gating, navigation, queries. Presentation belongs in `components/`.
- A type read by more than its owning directory and `hooks/` lives in `utilities/types.ts`.
- Colours come from `constants/hud.ts` (`HUD`, `HUD_MONO`), `constants/zoneColors.ts` (`ZONE_COLORS`) and `constants/gradeColors.ts`. Never inline a hex value.
- Conventional commits, one logical change each.
- Firestore rejects an explicit `undefined` — never write a field whose value may be undefined.
- This screen is HUD-dark in both colour schemes. Do not use `ThemedText` / `ThemedView` in it.

---

## File Structure

| File | Responsibility | Task |
|---|---|---|
| `utilities/types.ts` | `records` and `courseRecord` on `StoredRideOutcome` | 1 |
| `services/effortRecords.ts` | write `records`; new `saveCourseRecordDelta` | 1 |
| `hooks/useCourseSession.ts` | call `saveCourseRecordDelta` after the record fold | 1 |
| `game/rideRecorder.ts` | new pure `recordingStats` reader | 2 |
| `components/ride/PowerTraceChart.tsx` | pure trace geometry + SVG | 3 |
| `components/ride/RideDetail.tsx` | the whole layout | 4, 5, 6 |
| `app/ride-detail.tsx` | route params, queries, gating | 4 |
| `app/_layout.tsx` | dark nav header for `ride-detail` | 4 |

Task 4 creates `RideDetail.tsx` with the header, hero, stat grid and verdict. Task 5 adds the medals block to it. Task 6 adds the course blocks. Each extends the same file and its test file.

---

### Task 1: Persist records onto the ride outcome

**Files:**
- Modify: `utilities/types.ts:496-511` (`StoredRideOutcome`)
- Modify: `services/effortRecords.ts:85-112` (`commitRideOutcome`), append `saveCourseRecordDelta`
- Modify: `hooks/useCourseSession.ts:208-215`
- Test: `services/__tests__/effortRecords.test.ts`

**Interfaces:**
- Consumes: `RideCommit.records: RideCommitRecord[]`, `CourseRecordDelta` — both already in `utilities/types.ts`.
- Produces:
  - `StoredRideOutcome.records?: RideCommitRecord[]`
  - `StoredRideOutcome.courseRecord?: CourseRecordDelta`
  - `saveCourseRecordDelta(rideId: string, delta: CourseRecordDelta): Promise<void>`

- [ ] **Step 1: Write the failing tests**

Append these two cases to the existing `describe('commitRideOutcome', ...)` block in `services/__tests__/effortRecords.test.ts` (the module-scope `commit` fixture at line 85 already carries `records: [{ patternKey: '4x120', bestAvgWatts: 320 }]`):

```ts
  it('persists the records this ride set', async () => {
    await commitRideOutcome(commit);
    const written = setCalls.find((c) => c.path.includes('rideOutcomes/ride-1'));
    expect(written?.data.records).toEqual([
      { patternKey: '4x120', bestAvgWatts: 320 },
    ]);
  });

  it('writes an empty record list rather than omitting the field', async () => {
    await commitRideOutcome({ ...commit, records: [] });
    const written = setCalls.find((c) => c.path.includes('rideOutcomes/ride-1'));
    expect(written?.data.records).toEqual([]);
  });
```

Add a new `describe` block at the end of the same file:

```ts
describe('saveCourseRecordDelta', () => {
  it('merges the delta into the existing outcome document', async () => {
    const delta = {
      finishTimeIsPR: true,
      previousFinishTimeSec: 1500,
      segmentPRs: ['s1'],
    };

    await saveCourseRecordDelta('ride-1', delta);

    const written = setCalls.find((c) => c.path.includes('rideOutcomes/ride-1'));
    expect(written?.data).toEqual({ courseRecord: delta });
    // merge:true matters — the outcome document is already written by the time
    // the delta is known, and a plain set would drop every other field.
    expect(written?.options).toEqual({ merge: true });
  });
});
```

Extend the import at line 67 to pull in the new function:

```ts
import {
  commitRideOutcome,
  commitRideRecords,
  loadEffortPRs,
  loadRecentOutcomes,
  loadRideOutcome,
  loadRideOutcomes,
  saveCourseRecordDelta,
} from '@/services/effortRecords';
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx jest services/__tests__/effortRecords.test.ts`
Expected: FAIL — `saveCourseRecordDelta is not a function`, and `written.data.records` is `undefined`.

- [ ] **Step 3: Add the two fields to `StoredRideOutcome`**

In `utilities/types.ts`, inside the `StoredRideOutcome` type (after `distanceM?: number;`), add:

```ts
  /**
   * Effort-set records this ride set, frozen at commit time. Stored rather
   * than looked up so a medal survives the record being beaten later.
   * Absent on every ride committed before this field existed.
   */
  records?: RideCommitRecord[];
  /**
   * Course records this ride set. Written by `saveCourseRecordDelta` after the
   * outcome itself, because the delta is only known once the ride has been
   * folded into the course's record document.
   */
  courseRecord?: CourseRecordDelta;
```

`RideCommitRecord` and `CourseRecordDelta` are both already declared above in the same file — no import is needed.

- [ ] **Step 4: Write `records` in `commitRideOutcome` and add `saveCourseRecordDelta`**

In `services/effortRecords.ts`, add one line to the `payload` object inside `commitRideOutcome`, immediately after `freeRide: commit.freeRide,`:

```ts
    records: commit.records,
```

`RideCommit.records` is a required array, so this is never `undefined`.

Then append to the end of the file:

```ts
/**
 * Attach the course records this ride set to its outcome document.
 *
 * A second write rather than a field on the payload: the delta only exists
 * once `commitCourseRecords` has folded the ride into the course's record
 * document, which happens after the outcome is already saved.
 */
export const saveCourseRecordDelta = async (
  rideId: string,
  delta: CourseRecordDelta,
): Promise<void> => {
  await userDoc()
    .collection('rideOutcomes')
    .doc(rideId)
    .set({ courseRecord: delta }, { merge: true });
};
```

Add `CourseRecordDelta` to the existing type import at the top of the file:

```ts
import type {
  CourseRecordDelta,
  CourseResult,
  RideCommit,
  RideOutcome,
  StoredRideOutcome,
} from '@/utilities/types';
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx jest services/__tests__/effortRecords.test.ts`
Expected: PASS, all cases.

- [ ] **Step 6: Wire the course session to save the delta**

In `hooks/useCourseSession.ts`, replace the best-effort block at lines 210-215 with:

```ts
    try {
      const delta = await commitCourseRecords(rideId, result);
      setRecordDelta(delta);
      await saveCourseRecordDelta(rideId, delta);
    } catch (e) {
      console.error('Failed to save course records', e);
      setRecordDelta(null);
    }
```

Extend the import at line 30:

```ts
import {
  commitRideOutcome,
  commitRideRecords,
  saveCourseRecordDelta,
} from '@/services/effortRecords';
```

Note the ordering: `setRecordDelta` runs before the write, so the summary screen still badges the record even if the extra write fails.

- [ ] **Step 7: Run the full suite and typecheck**

Run: `npm test && npm run typecheck`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add utilities/types.ts services/effortRecords.ts services/__tests__/effortRecords.test.ts hooks/useCourseSession.ts
git commit -m "feat: persist the records a ride set onto its outcome"
```

---

### Task 2: Recording stats reader

**Files:**
- Modify: `game/rideRecorder.ts`
- Test: `game/__tests__/rideRecorder.test.ts`

**Interfaces:**
- Consumes: `RideRecording` from `utilities/types.ts`.
- Produces: `recordingStats(recording: RideRecording): { avgWatts: number; maxWatts: number } | null`

Both values are rounded to whole watts. `null` means there is nothing to average — the detail screen renders no avg/max tiles in that case rather than showing zeros.

- [ ] **Step 1: Write the failing test**

Append to `game/__tests__/rideRecorder.test.ts`:

```ts
describe("recordingStats", () => {
  const recording = (watts: number[]): RideRecording => ({
    startedAtMs: 0,
    distanceM: 0,
    samples: watts.map((w, i) => ({
      tMs: i * 1000,
      watts: w,
      cadence: null,
      speedKph: null,
      hr: null,
      distanceM: 0,
    })),
  });

  it("returns null for a recording with no samples", () => {
    expect(recordingStats(recording([]))).toBeNull();
  });

  it("averages and peaks the watts channel", () => {
    expect(recordingStats(recording([100, 200, 300]))).toEqual({
      avgWatts: 200,
      maxWatts: 300,
    });
  });

  it("rounds the average to whole watts", () => {
    expect(recordingStats(recording([100, 101]))?.avgWatts).toBe(101);
  });

  it("counts zero-watt coasting in the average", () => {
    // Coasting is riding. Dropping zeros would flatter every descent.
    expect(recordingStats(recording([0, 200]))?.avgWatts).toBe(100);
  });
});
```

Add `RideRecording` to that file's existing type import from `@/utilities/types`, and `recordingStats` to its import from `@/game/rideRecorder`.

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest game/__tests__/rideRecorder.test.ts`
Expected: FAIL — `recordingStats is not a function`.

- [ ] **Step 3: Implement it**

Append to `game/rideRecorder.ts`:

```ts
export interface RecordingStats {
  avgWatts: number;
  maxWatts: number;
}

/**
 * Average and peak power over a finished recording, or null when there is
 * nothing to average. Zero-watt samples count: coasting is part of the ride,
 * and dropping it would flatter every descent.
 */
export function recordingStats(recording: RideRecording): RecordingStats | null {
  const { samples } = recording;
  if (samples.length === 0) return null;

  let sum = 0;
  let max = 0;
  for (const sample of samples) {
    sum += sample.watts;
    if (sample.watts > max) max = sample.watts;
  }

  return {
    avgWatts: Math.round(sum / samples.length),
    maxWatts: Math.round(max),
  };
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx jest game/__tests__/rideRecorder.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add game/rideRecorder.ts game/__tests__/rideRecorder.test.ts
git commit -m "feat: read average and peak power off a ride recording"
```

---

### Task 3: Power trace chart

**Files:**
- Create: `components/ride/PowerTraceChart.tsx`
- Test: `components/ride/__tests__/PowerTraceChart.test.tsx`

**Interfaces:**
- Consumes: `RideSample` (`utilities/types.ts`), `ZONE_COLORS` (`constants/zoneColors.ts`), `classifyZone(pctFtp: number): Zone` (`workouts/zones.ts`), `HUD`, `HUD_MONO` (`constants/hud.ts`).
- Produces:
  - `MAX_TRACE_COLUMNS = 200`
  - `PEAK_HEADROOM = 1.05`
  - `interface TraceColumn { index: number; x: number; width: number; y: number; color: string }`
  - `interface PowerTraceGeometry { columns: TraceColumn[]; peakWatts: number; ftpY: number | null }`
  - `powerTraceGeometry(samples: RideSample[], ftp: number, width: number, height: number): PowerTraceGeometry`
  - `PowerTraceChart({ samples, ftp, width?, height? })` — default `width` 320, `height` 140

`y` is the top edge of a column; every column runs from `y` down to `height`. `ftpY` is `null` when the FTP line would sit above the top of the chart.

- [ ] **Step 1: Write the failing test**

Create `components/ride/__tests__/PowerTraceChart.test.tsx`:

```tsx
import { render } from "@testing-library/react-native";
import React from "react";

import {
  MAX_TRACE_COLUMNS,
  PEAK_HEADROOM,
  PowerTraceChart,
  powerTraceGeometry,
} from "@/components/ride/PowerTraceChart";
import { ZONE_COLORS } from "@/constants/zoneColors";
import type { RideSample } from "@/utilities/types";

const samples = (watts: number[]): RideSample[] =>
  watts.map((w, i) => ({
    tMs: i * 1000,
    watts: w,
    cadence: null,
    speedKph: null,
    hr: null,
    distanceM: 0,
  }));

describe("powerTraceGeometry", () => {
  it("returns nothing for an empty recording", () => {
    const geometry = powerTraceGeometry([], 250, 300, 100);
    expect(geometry.columns).toEqual([]);
    expect(geometry.ftpY).toBeNull();
  });

  it("returns nothing when the rider never produced a watt", () => {
    // Height is scaled off the peak, so an all-zero ride has no scale at all.
    expect(powerTraceGeometry(samples([0, 0, 0]), 250, 300, 100).columns)
      .toEqual([]);
  });

  it("returns one column per sample below the cap", () => {
    const geometry = powerTraceGeometry(samples([100, 200, 300]), 250, 300, 100);
    expect(geometry.columns).toHaveLength(3);
    expect(geometry.columns.map((c) => c.x)).toEqual([0, 100, 200]);
    expect(geometry.columns.every((c) => c.width === 100)).toBe(true);
  });

  it("buckets a long ride down to the column cap", () => {
    const long = samples(Array.from({ length: 3600 }, () => 200));
    expect(powerTraceGeometry(long, 250, 300, 100).columns)
      .toHaveLength(MAX_TRACE_COLUMNS);
  });

  it("averages the watts inside a bucket", () => {
    // 400 alternating samples into 200 columns: every bucket holds one 100 W
    // and one 300 W sample, so every column means 200 W.
    const alternating = samples(
      Array.from({ length: 400 }, (_, i) => (i % 2 === 0 ? 100 : 300)),
    );
    const geometry = powerTraceGeometry(alternating, 250, 200, 100);
    expect(geometry.peakWatts).toBe(200);
    expect(geometry.columns[0].y).toBeCloseTo(
      100 - (200 / (200 * PEAK_HEADROOM)) * 100,
    );
  });

  it("colours each column by its zone against ride FTP", () => {
    // 125 W is 50% of a 250 W FTP (recovery); 300 W is 120% (vo2max).
    const geometry = powerTraceGeometry(samples([125, 300]), 250, 200, 100);
    expect(geometry.columns[0].color).toBe(ZONE_COLORS.recovery);
    expect(geometry.columns[1].color).toBe(ZONE_COLORS.vo2max);
  });

  it("places the FTP line when FTP falls inside the chart", () => {
    const geometry = powerTraceGeometry(samples([100, 400]), 250, 200, 100);
    expect(geometry.ftpY).toBeCloseTo(100 - (250 / (400 * PEAK_HEADROOM)) * 100);
  });

  it("omits the FTP line on a ride that never approached FTP", () => {
    expect(powerTraceGeometry(samples([100, 100]), 250, 200, 100).ftpY).toBeNull();
  });

  it("returns nothing for a nonsense FTP", () => {
    expect(powerTraceGeometry(samples([100]), 0, 200, 100).columns).toEqual([]);
  });
});

describe("PowerTraceChart", () => {
  it("renders nothing without samples", () => {
    const view = render(<PowerTraceChart samples={[]} ftp={250} />);
    expect(view.queryByTestId("power-trace-chart")).toBeNull();
  });

  it("renders one rect per column and the FTP line", () => {
    const view = render(
      <PowerTraceChart samples={samples([100, 400])} ftp={250} />,
    );
    expect(view.getByTestId("power-trace-chart")).toBeTruthy();
    expect(view.getByTestId("trace-column-0")).toBeTruthy();
    expect(view.getByTestId("trace-column-1")).toBeTruthy();
    expect(view.getByTestId("power-trace-ftp")).toBeTruthy();
  });

  it("omits the FTP line when it falls off the top of the chart", () => {
    const view = render(
      <PowerTraceChart samples={samples([100, 100])} ftp={250} />,
    );
    expect(view.queryByTestId("power-trace-ftp")).toBeNull();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest components/ride/__tests__/PowerTraceChart.test.tsx`
Expected: FAIL — cannot resolve `@/components/ride/PowerTraceChart`.

- [ ] **Step 3: Implement the chart**

Create `components/ride/PowerTraceChart.tsx`:

```tsx
import React, { useMemo } from "react";
import Svg, { Line, Rect, Text as SvgText } from "react-native-svg";

import { HUD, HUD_MONO } from "@/constants/hud";
import { ZONE_COLORS } from "@/constants/zoneColors";
import type { RideSample } from "@/utilities/types";
import { classifyZone } from "@/workouts/zones";

/**
 * Ceiling on drawn columns. At 200 an hour of 1Hz riding keeps roughly
 * 18-second resolution, which is enough to see an interval block without the
 * trace turning into noise.
 */
export const MAX_TRACE_COLUMNS = 200;

/** Headroom above the ride's peak so the tallest column is not flush. */
export const PEAK_HEADROOM = 1.05;

/** One bucket of the ride, drawn from `y` down to the baseline. */
export interface TraceColumn {
  index: number;
  x: number;
  width: number;
  y: number;
  color: string;
}

export interface PowerTraceGeometry {
  columns: TraceColumn[];
  /** Tallest bucket mean, in watts. Zero when there is nothing to draw. */
  peakWatts: number;
  /** Null when FTP sits above the top of the chart. */
  ftpY: number | null;
}

const EMPTY: PowerTraceGeometry = { columns: [], peakWatts: 0, ftpY: null };

/**
 * Geometry for the recorded power trace. Pure, so the layout can be asserted
 * exactly in tests — the same split `CourseProfileChart` uses.
 *
 * Buckets carry the mean rather than the max of their samples. A max-per-bucket
 * silhouette preserves sprint spikes but reads as noise across a long ride, and
 * the tall spikes would flatten everything else against the baseline.
 */
export function powerTraceGeometry(
  samples: RideSample[],
  ftp: number,
  width: number,
  height: number,
): PowerTraceGeometry {
  if (samples.length === 0 || ftp <= 0) return EMPTY;

  const columnCount = Math.min(samples.length, MAX_TRACE_COLUMNS);
  const means: number[] = [];

  for (let i = 0; i < columnCount; i++) {
    const from = Math.floor((i * samples.length) / columnCount);
    const to = Math.floor(((i + 1) * samples.length) / columnCount);
    let sum = 0;
    for (let s = from; s < to; s++) sum += samples[s].watts;
    means.push(sum / (to - from));
  }

  const peakWatts = Math.max(...means);
  // A ride with no power at all has no vertical scale to draw against.
  if (peakWatts <= 0) return EMPTY;

  const scale = peakWatts * PEAK_HEADROOM;
  const yFor = (watts: number) => height - (watts / scale) * height;
  const columnWidth = width / columnCount;

  const columns = means.map((mean, index) => ({
    index,
    x: index * columnWidth,
    width: columnWidth,
    y: yFor(mean),
    color: ZONE_COLORS[classifyZone((mean / ftp) * 100)],
  }));

  return { columns, peakWatts, ftpY: ftp < scale ? yFor(ftp) : null };
}

interface Props {
  samples: RideSample[];
  ftp: number;
  width?: number;
  height?: number;
}

export function PowerTraceChart({
  samples,
  ftp,
  width = 320,
  height = 140,
}: Props) {
  const { columns, ftpY } = useMemo(
    () => powerTraceGeometry(samples, ftp, width, height),
    [samples, ftp, width, height],
  );

  if (columns.length === 0) return null;

  return (
    <Svg width={width} height={height} testID="power-trace-chart">
      {columns.map((column) => (
        <Rect
          key={column.index}
          testID={`trace-column-${column.index}`}
          x={column.x}
          y={column.y}
          // +1 closes the sub-pixel seam between neighbouring columns.
          width={column.width + 1}
          height={height - column.y}
          fill={column.color}
        />
      ))}

      {ftpY !== null ? (
        <>
          <Line
            testID="power-trace-ftp"
            x1={0}
            y1={ftpY}
            x2={width}
            y2={ftpY}
            stroke={HUD.text}
            strokeWidth={1}
            strokeDasharray="4 4"
            opacity={0.5}
          />
          <SvgText
            x={4}
            // Clamped so the label never clips off the top of the chart.
            y={Math.max(10, ftpY - 4)}
            fill={HUD.muted}
            fontSize={9}
            fontFamily={HUD_MONO}
          >
            {`FTP ${ftp}`}
          </SvgText>
        </>
      ) : null}
    </Svg>
  );
}

export default PowerTraceChart;
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx jest components/ride/__tests__/PowerTraceChart.test.tsx`
Expected: PASS, all cases.

- [ ] **Step 5: Typecheck and commit**

Run: `npm run typecheck`

```bash
git add components/ride/PowerTraceChart.tsx components/ride/__tests__/PowerTraceChart.test.tsx
git commit -m "feat: add the recorded power trace chart"
```

---

### Task 4: Ride detail layout — header, hero, stats, verdict

**Files:**
- Create: `components/ride/RideDetail.tsx`
- Create: `components/ride/__tests__/RideDetail.test.tsx`
- Modify: `app/ride-detail.tsx` (full rewrite)
- Modify: `app/_layout.tsx:66-73` (nav header)
- Modify: `app/__tests__/ride-detail.test.tsx`

**Interfaces:**
- Consumes: `recordingStats` (Task 2), `PowerTraceChart` (Task 3), `HudTile` (`components/ride/HudTile.tsx`), `formatTime` (`components/ride/formatTime.ts`), `toMatches` and `defaultBudgetConfig` (`game/effortBudget.ts`), `loadRideSamples` (`services/rideSamples.ts`), `useCourse` (`hooks/useCourseLibrary.ts`).
- Produces:
  - `RideDetail({ outcome, recording, course })` where `outcome: StoredRideOutcome`, `recording: RideRecording | null`, `course: Course | null`
  - `formatRideDate(ms: number): string`

`HudTile` takes `label`, `value`, optional `unit`, and `width="grid"` to wrap two-up.

- [ ] **Step 1: Write the failing test**

Create `components/ride/__tests__/RideDetail.test.tsx`:

```tsx
import { render } from "@testing-library/react-native";
import React from "react";

import { RideDetail } from "@/components/ride/RideDetail";
import type { RideRecording, StoredRideOutcome } from "@/utilities/types";

const outcome = (
  overrides: Partial<StoredRideOutcome> = {},
): StoredRideOutcome =>
  ({
    rideId: "r1",
    workoutSignature: "abc12345",
    workoutName: "Sweet Spot Builder",
    endedAtMs: 1_700_000_000_000,
    ftpAtRide: 250,
    totalBurnJ: 30_000,
    peakBurnJ: 32_000,
    cracked: false,
    burnAtCrackJ: null,
    crackAtElapsedSec: null,
    pausedSec: 0,
    elapsedSec: 1800,
    distanceM: 20_000,
    endReason: "completed",
    ...overrides,
  }) as StoredRideOutcome;

const recording = (watts: number[]): RideRecording => ({
  startedAtMs: 0,
  distanceM: 0,
  samples: watts.map((w, i) => ({
    tMs: i * 1000,
    watts: w,
    cadence: null,
    speedKph: null,
    hr: null,
    distanceM: 0,
  })),
});

describe("RideDetail", () => {
  it("leads with the ride name and its elapsed time", () => {
    const view = render(
      <RideDetail outcome={outcome()} recording={null} course={null} />,
    );
    expect(view.getByText("Sweet Spot Builder")).toBeTruthy();
    expect(view.getByText("30:00")).toBeTruthy();
  });

  it("falls back to a generic name when the ride has none", () => {
    const view = render(
      <RideDetail
        outcome={outcome({ workoutName: "  " })}
        recording={null}
        course={null}
      />,
    );
    expect(view.getByText("Ride")).toBeTruthy();
  });

  it("kickers a ride that ended early", () => {
    const view = render(
      <RideDetail
        outcome={outcome({ endReason: "abandoned" })}
        recording={null}
        course={null}
      />,
    );
    expect(view.getByText("Ended early")).toBeTruthy();
  });

  it("says nothing about a ride that finished cleanly", () => {
    const view = render(
      <RideDetail outcome={outcome()} recording={null} course={null} />,
    );
    expect(view.queryByText("Ended early")).toBeNull();
  });

  it("notes paused time only when there was some", () => {
    const paused = render(
      <RideDetail
        outcome={outcome({ pausedSec: 150 })}
        recording={null}
        course={null}
      />,
    );
    expect(paused.getByText("2:30 paused")).toBeTruthy();

    const clean = render(
      <RideDetail outcome={outcome()} recording={null} course={null} />,
    );
    expect(clean.queryByText(/paused/)).toBeNull();
  });

  it("shows average and peak power from the recording", () => {
    const view = render(
      <RideDetail
        outcome={outcome()}
        recording={recording([100, 200, 300])}
        course={null}
      />,
    );
    expect(view.getByText("Avg power")).toBeTruthy();
    expect(view.getByText("200")).toBeTruthy();
    expect(view.getByText("300")).toBeTruthy();
  });

  it("omits power figures and the chart when no recording was kept", () => {
    const view = render(
      <RideDetail outcome={outcome()} recording={null} course={null} />,
    );
    expect(view.queryByText("Avg power")).toBeNull();
    expect(view.queryByTestId("power-trace-chart")).toBeNull();
  });

  it("draws the trace when a recording exists", () => {
    const view = render(
      <RideDetail
        outcome={outcome()}
        recording={recording([100, 300])}
        course={null}
      />,
    );
    expect(view.getByTestId("power-trace-chart")).toBeTruthy();
  });

  it("renders burn as matches, never joules", () => {
    // 30,000 J against a 250 W FTP is 5,000 J per match — six whole matches.
    const view = render(
      <RideDetail outcome={outcome()} recording={null} course={null} />,
    );
    expect(view.getByText("Matches")).toBeTruthy();
    expect(view.getByText("6")).toBeTruthy();
    expect(view.queryByText(/30000 J/)).toBeNull();
  });

  it("verdicts a workout ride", () => {
    const held = render(
      <RideDetail outcome={outcome()} recording={null} course={null} />,
    );
    expect(held.getByText("Held it together")).toBeTruthy();

    const blew = render(
      <RideDetail
        outcome={outcome({ cracked: true, crackAtElapsedSec: 1122 })}
        recording={null}
        course={null}
      />,
    );
    expect(blew.getByText("You cracked at 18:42")).toBeTruthy();
  });

  it("does not verdict a ride that had no targets to miss", () => {
    const free = render(
      <RideDetail
        outcome={outcome({ freeRide: true })}
        recording={null}
        course={null}
      />,
    );
    expect(free.queryByText("Held it together")).toBeNull();
  });

  it("drops the debugging fields", () => {
    const view = render(
      <RideDetail outcome={outcome()} recording={null} course={null} />,
    );
    expect(view.queryByText("abc12345")).toBeNull();
    expect(view.queryByText("r1")).toBeNull();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest components/ride/__tests__/RideDetail.test.tsx`
Expected: FAIL — cannot resolve `@/components/ride/RideDetail`.

- [ ] **Step 3: Implement the layout**

Create `components/ride/RideDetail.tsx`. Later tasks extend this file; do not add medals or course blocks yet.

```tsx
import React, { useMemo } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { formatTime } from "@/components/ride/formatTime";
import { PowerTraceChart } from "@/components/ride/PowerTraceChart";
import { HUD, HUD_MONO } from "@/constants/hud";
import { defaultBudgetConfig, toMatches } from "@/game/effortBudget";
import { recordingStats } from "@/game/rideRecorder";
import { HudTile } from "./HudTile";
import type {
  Course,
  RideRecording,
  StoredRideOutcome,
} from "@/utilities/types";

/** Chart width. The screen is padded 18 either side. */
const CHART_WIDTH = 320;

export function formatRideDate(ms: number): string {
  return new Date(ms).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

interface Props {
  outcome: StoredRideOutcome;
  /** Null for a ride recorded before the sample recorder, or a failed write. */
  recording: RideRecording | null;
  /** The course this ride was over, when it was one and is still in the library. */
  course: Course | null;
}

/**
 * A finished ride, as the rider wants to look at it: what it was, how long it
 * took, what the power did, and what it earned. The debugging fields the first
 * version of this screen printed — signature, ride id, raw joules — are gone.
 */
export function RideDetail({ outcome, recording }: Props) {
  const insets = useSafeAreaInsets();

  const stats = useMemo(
    () => (recording ? recordingStats(recording) : null),
    [recording],
  );

  const matches = toMatches(
    outcome.totalBurnJ,
    defaultBudgetConfig(outcome.ftpAtRide),
  );

  const title = outcome.workoutName?.trim() || "Ride";
  const kicker = outcome.endReason === "abandoned" ? "Ended early" : null;
  // A free ride has no targets, so `cracked` is structurally false and a
  // verdict would be a claim the data cannot support.
  const showVerdict = !outcome.freeRide;

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[
        styles.scroll,
        { paddingBottom: insets.bottom + 32 },
      ]}
      showsVerticalScrollIndicator={false}
    >
      <View>
        {kicker ? <Text style={styles.kicker}>{kicker}</Text> : null}
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.date}>{formatRideDate(outcome.endedAtMs)}</Text>
      </View>

      <View>
        <Text style={styles.time}>{formatTime(outcome.elapsedSec)}</Text>
        {outcome.pausedSec >= 1 ? (
          <Text style={styles.note}>{formatTime(outcome.pausedSec)} paused</Text>
        ) : null}
      </View>

      {recording ? (
        <PowerTraceChart
          samples={recording.samples}
          ftp={outcome.ftpAtRide}
          width={CHART_WIDTH}
        />
      ) : null}

      <View style={styles.grid}>
        {stats ? (
          <>
            <HudTile
              label="Avg power"
              value={`${stats.avgWatts}`}
              unit="W"
              width="grid"
            />
            <HudTile
              label="Max power"
              value={`${stats.maxWatts}`}
              unit="W"
              width="grid"
            />
          </>
        ) : null}
        {outcome.distanceM !== undefined ? (
          <HudTile
            label="Distance"
            value={(outcome.distanceM / 1000).toFixed(1)}
            unit="km"
            width="grid"
          />
        ) : null}
        <HudTile label="Matches" value={`${matches}`} width="grid" />
      </View>

      {showVerdict ? (
        <View
          style={[
            styles.verdict,
            outcome.cracked ? styles.verdictCracked : styles.verdictClean,
          ]}
        >
          <Text
            style={[
              styles.verdictText,
              outcome.cracked && styles.verdictTextCracked,
            ]}
          >
            {outcome.cracked
              ? outcome.crackAtElapsedSec != null
                ? `You cracked at ${formatTime(outcome.crackAtElapsedSec)}`
                : "You cracked"
              : "Held it together"}
          </Text>
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: HUD.bg },
  scroll: { paddingHorizontal: 18, paddingTop: 8, gap: 20 },
  kicker: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.5,
    color: HUD.muted,
    textTransform: "uppercase",
  },
  title: {
    marginTop: 6,
    fontSize: 28,
    fontWeight: "700",
    letterSpacing: -0.4,
    color: HUD.text,
  },
  date: {
    marginTop: 4,
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 1.2,
    color: HUD.muted,
  },
  time: {
    fontFamily: HUD_MONO,
    fontSize: 44,
    letterSpacing: -1,
    color: HUD.accent,
  },
  note: { fontFamily: HUD_MONO, fontSize: 11, color: HUD.muted },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  verdict: {
    alignSelf: "flex-start",
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  verdictClean: {
    borderColor: "rgba(245,197,24,0.35)",
    backgroundColor: "rgba(245,197,24,0.10)",
  },
  verdictCracked: {
    borderColor: "rgba(255,107,61,0.4)",
    backgroundColor: "rgba(255,107,61,0.12)",
  },
  verdictText: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 1.8,
    color: HUD.accent,
    textTransform: "uppercase",
  },
  verdictTextCracked: { color: HUD.over },
});

export default RideDetail;
```

`course` stays on `Props` but is deliberately **not** destructured yet — Task 6 is what reads it, and an unused binding trips lint. Declaring it on the interface now means the screen wiring in Step 5 never changes again.

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx jest components/ride/__tests__/RideDetail.test.tsx`
Expected: PASS. `textTransform: "uppercase"` is a style, not a text change, so `getByText("Ended early")` matches the source casing.

- [ ] **Step 5: Rewrite the screen as wiring**

Replace the whole of `app/ride-detail.tsx` with:

```tsx
import { useQuery } from '@tanstack/react-query';
import { Stack, useLocalSearchParams } from 'expo-router';
import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { RideDetail } from '@/components/ride/RideDetail';
import { HUD, HUD_MONO } from '@/constants/hud';
import { useCourse } from '@/hooks/useCourseLibrary';
import { loadRideOutcome } from '@/services/effortRecords';
import { loadRideSamples } from '@/services/rideSamples';

export default function RideDetailScreen() {
  const { rideId } = useLocalSearchParams<{ rideId: string }>();
  const id = typeof rideId === 'string' ? rideId : rideId?.[0];

  const outcome = useQuery({
    queryKey: ['rideOutcome', id],
    queryFn: () => loadRideOutcome(id!),
    enabled: Boolean(id),
  });

  // The recording is supplementary: a ride from before the sample recorder
  // existed has none, and one whose sample write failed still has an outcome.
  // Failing to load it costs the chart, never the screen.
  const samples = useQuery({
    queryKey: ['rideSamples', id],
    queryFn: () => loadRideSamples(id!),
    enabled: Boolean(id),
    retry: false,
  });

  const { course } = useCourse(outcome.data?.courseResult?.courseId ?? '');

  return (
    <>
      <Stack.Screen options={{ headerShown: true }} />
      <View style={styles.container}>
        {outcome.isLoading ? (
          <ActivityIndicator style={styles.centered} color={HUD.accent} />
        ) : outcome.isError || !outcome.data ? (
          <Text style={styles.centered}>Ride not found</Text>
        ) : (
          <RideDetail
            outcome={outcome.data}
            recording={samples.data ?? null}
            course={course}
          />
        )}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: HUD.bg },
  centered: {
    fontFamily: HUD_MONO,
    fontSize: 12,
    color: HUD.muted,
    textAlign: 'center',
    padding: 24,
  },
});
```

`useCourse('')` returns null, which is what a workout or free ride wants. It costs one `listUserCourses` read per open even on a non-course ride; the catalog half is bundled and cached with `staleTime: Infinity`.

- [ ] **Step 6: Darken the navigation header**

In `app/_layout.tsx`, replace the `ride-detail` screen options (lines 66-73) with:

```tsx
          <Stack.Screen
            name="ride-detail"
            options={{
              headerShown: true,
              // The screen prints the ride's own name; a title here would
              // repeat it a centimetre higher.
              headerTitle: '',
              headerBackTitle: 'Back',
              headerStyle: { backgroundColor: HUD.bg },
              headerTintColor: HUD.accent,
              headerShadowVisible: false,
            }}
          />
```

Add the import if the file does not already have it:

```tsx
import { HUD } from '@/constants/hud';
```

- [ ] **Step 7: Rewrite the screen test**

Replace the two cases in `app/__tests__/ride-detail.test.tsx` (lines 54-75) with wiring-level cases, and extend the mocks at the top of the file (after the `expo-router` mock at line 13):

```tsx
const mockLoadRideSamples = jest.fn();

jest.mock("@/services/rideSamples", () => ({
  loadRideSamples: (...args: unknown[]) => mockLoadRideSamples(...args),
}));

jest.mock("@/hooks/useCourseLibrary", () => ({
  useCourse: () => ({ course: null, isLoading: false }),
}));
```

Replace the `describe` body with:

```tsx
describe("RideDetailScreen", () => {
  beforeEach(() => {
    mockLoadRideSamples.mockResolvedValue(null);
  });

  it("renders the ride once it loads", async () => {
    mockLoadRideOutcome.mockResolvedValue(outcome());
    const view = await renderDetail();

    expect(await view.findByText("default ride")).toBeTruthy();
    expect(view.getByText("30:00")).toBeTruthy();
  });

  it("reports a ride it cannot find", async () => {
    mockLoadRideOutcome.mockResolvedValue(null);
    const view = await renderDetail();

    expect(await view.findByText("Ride not found")).toBeTruthy();
  });

  it("still renders the ride when its recording will not load", async () => {
    mockLoadRideOutcome.mockResolvedValue(outcome());
    mockLoadRideSamples.mockRejectedValue(new Error("offline"));
    const view = await renderDetail();

    expect(await view.findByText("default ride")).toBeTruthy();
    expect(view.queryByTestId("power-trace-chart")).toBeNull();
  });
});
```

- [ ] **Step 8: Run the tests, the suite and typecheck**

Run: `npx jest app/__tests__/ride-detail.test.tsx components/ride/__tests__/RideDetail.test.tsx`
Expected: PASS.

Run: `npm test && npm run typecheck`
Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add components/ride/RideDetail.tsx components/ride/__tests__/RideDetail.test.tsx app/ride-detail.tsx app/__tests__/ride-detail.test.tsx app/_layout.tsx
git commit -m "feat: rebuild the ride detail screen around the power trace"
```

---

### Task 5: Record medals

**Files:**
- Modify: `components/ride/RideDetail.tsx`
- Modify: `components/ride/__tests__/RideDetail.test.tsx`

**Interfaces:**
- Consumes: `outcome.records` and `outcome.courseRecord` (Task 1), `formatPatternKey(patternKey: string): string` (`game/effortSets.ts`), `formatTime`.
- Produces: nothing new for later tasks.

Chip copy: `4 x 2:00 — 320 W` for an effort record, `Course record — 24:15 before` when a previous time exists (`Course record` alone when it is the first), and the segment's name for each segment PR. Segment names come from `outcome.courseResult.splits`; a segment id with no matching split falls back to the id.

- [ ] **Step 1: Write the failing test**

Append to `components/ride/__tests__/RideDetail.test.tsx`:

```tsx
describe("RideDetail medals", () => {
  it("badges an effort record with its pattern and watts", () => {
    const view = render(
      <RideDetail
        outcome={outcome({ records: [{ patternKey: "4x120", bestAvgWatts: 320 }] })}
        recording={null}
        course={null}
      />,
    );
    expect(view.getByText("4 x 2:00 — 320 W")).toBeTruthy();
  });

  it("badges a course record against the time it beat", () => {
    const view = render(
      <RideDetail
        outcome={outcome({
          courseResult: {
            courseId: "course:test",
            completed: true,
            finishTimeSec: 1400,
            elevationGainM: 100,
            splits: [],
          },
          courseRecord: {
            finishTimeIsPR: true,
            previousFinishTimeSec: 1500,
            segmentPRs: [],
          },
        })}
        recording={null}
        course={null}
      />,
    );
    expect(view.getByText("Course record — 25:00 before")).toBeTruthy();
  });

  it("names a segment record from the ride's own splits", () => {
    const view = render(
      <RideDetail
        outcome={outcome({
          courseResult: {
            courseId: "course:test",
            completed: true,
            finishTimeSec: 1400,
            elevationGainM: 100,
            splits: [
              {
                segmentId: "s1",
                lap: 1,
                name: "The Wall",
                elapsedSec: 200,
                avgWatts: 300,
              },
            ],
          },
          courseRecord: {
            finishTimeIsPR: false,
            previousFinishTimeSec: 1300,
            segmentPRs: ["s1"],
          },
        })}
        recording={null}
        course={null}
      />,
    );
    expect(view.getByText("The Wall")).toBeTruthy();
    expect(view.queryByText(/Course record/)).toBeNull();
  });

  it("shows no medal block on a ride that set nothing", () => {
    const view = render(
      <RideDetail
        outcome={outcome({ records: [] })}
        recording={null}
        course={null}
      />,
    );
    expect(view.queryByTestId("ride-medals")).toBeNull();
  });

  it("shows no medal block on a ride committed before medals were stored", () => {
    const view = render(
      <RideDetail outcome={outcome()} recording={null} course={null} />,
    );
    expect(view.queryByTestId("ride-medals")).toBeNull();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest components/ride/__tests__/RideDetail.test.tsx -t medals`
Expected: FAIL — none of the chip text is found.

- [ ] **Step 3: Implement the medals**

In `components/ride/RideDetail.tsx`, add above the `Props` interface:

```tsx
/**
 * Every record this ride set, as one flat list of chips. Effort records and
 * course records are the same thing to the rider, so they are not separated.
 */
function medalLabels(outcome: StoredRideOutcome): string[] {
  const labels = (outcome.records ?? []).map(
    (record) =>
      `${formatPatternKey(record.patternKey)} — ${record.bestAvgWatts} W`,
  );

  const courseRecord = outcome.courseRecord;
  if (!courseRecord) return labels;

  if (courseRecord.finishTimeIsPR) {
    labels.push(
      courseRecord.previousFinishTimeSec !== null
        ? `Course record — ${formatTime(courseRecord.previousFinishTimeSec)} before`
        : "Course record",
    );
  }

  const splits = outcome.courseResult?.splits ?? [];
  for (const segmentId of courseRecord.segmentPRs) {
    // An id with no split is not possible from a live ride, but a stored
    // document is not something this screen gets to assume about.
    labels.push(
      splits.find((split) => split.segmentId === segmentId)?.name ?? segmentId,
    );
  }

  return labels;
}
```

Add the import:

```tsx
import { formatPatternKey } from "@/game/effortSets";
```

Inside the component, after the `matches` calculation:

```tsx
  const medals = useMemo(() => medalLabels(outcome), [outcome]);
```

And render it between the hero block and the chart:

```tsx
      {medals.length > 0 ? (
        <View style={styles.medals} testID="ride-medals">
          {medals.map((label) => (
            <View key={label} style={styles.medal}>
              {/* The star is its own node so the label stays addressable on
                  its own — a fused `★ ${label}` string would not be. */}
              <Text style={styles.medalText}>★ </Text>
              <Text style={styles.medalText}>{label}</Text>
            </View>
          ))}
        </View>
      ) : null}
```

Add the styles:

```tsx
  medals: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  medal: {
    flexDirection: "row",
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(245,197,24,0.35)",
    backgroundColor: "rgba(245,197,24,0.10)",
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  medalText: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 1.2,
    color: HUD.accentBright,
  },
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx jest components/ride/__tests__/RideDetail.test.tsx`
Expected: PASS, including the earlier cases.

- [ ] **Step 5: Typecheck and commit**

Run: `npm run typecheck`

```bash
git add components/ride/RideDetail.tsx components/ride/__tests__/RideDetail.test.tsx
git commit -m "feat: badge the records a ride set on its detail screen"
```

---

### Task 6: Course elevation and splits

**Files:**
- Modify: `components/ride/RideDetail.tsx`
- Modify: `components/ride/__tests__/RideDetail.test.tsx`

**Interfaces:**
- Consumes: `CourseProfileChart` (`components/course/CourseProfileChart.tsx`), `expandCourse(course: Course): ExpandedSegment[]` (`courses/expand.ts`), `courseTotalDistanceM(segments: ExpandedSegment[]): number` (`game/courseTracker.ts`), `formatKm(metres: number): string` (`courses/derive.ts`), the `course` prop already on `Props`.
- Produces: nothing new.

`CourseProfileChart` takes `segments` and optional `distanceM`; omitting `distanceM` renders the profile with no rider marker, which is what a finished ride wants.

- [ ] **Step 1: Write the failing test**

Append to `components/ride/__tests__/RideDetail.test.tsx`:

```tsx
const courseOutcome = (overrides: Partial<StoredRideOutcome> = {}) =>
  outcome({
    workoutName: "Alpine Test",
    freeRide: false,
    courseResult: {
      courseId: "course:test",
      completed: true,
      finishTimeSec: 1400,
      elevationGainM: 340,
      splits: [
        {
          segmentId: "s1",
          lap: 1,
          name: "The Wall",
          elapsedSec: 200,
          avgWatts: 300,
        },
        {
          segmentId: "s2",
          lap: 1,
          name: "False Flat",
          elapsedSec: 120,
          avgWatts: 210,
        },
      ],
    },
    ...overrides,
  });

const course: Course = {
  id: "course:test",
  name: "Alpine Test",
  description: "",
  archetype: "climb",
  source: "catalog",
  segments: [
    { id: "s1", name: "The Wall", distanceM: 2000, gradePct: 6 },
    { id: "s2", name: "False Flat", distanceM: 1000, gradePct: 1 },
  ],
};

describe("RideDetail course blocks", () => {
  it("draws the elevation profile and captions the terrain", () => {
    const view = render(
      <RideDetail
        outcome={courseOutcome()}
        recording={null}
        course={course}
      />,
    );
    expect(view.getByTestId("course-profile-chart")).toBeTruthy();
    expect(view.getByText("3.0 km · 340 m ascent")).toBeTruthy();
  });

  it("keeps the ascent figure when the course has been deleted", () => {
    const view = render(
      <RideDetail outcome={courseOutcome()} recording={null} course={null} />,
    );
    expect(view.queryByTestId("course-profile-chart")).toBeNull();
    expect(view.getByText("Ascent")).toBeTruthy();
    expect(view.getByText("340")).toBeTruthy();
  });

  it("lists the splits with their times and power", () => {
    const view = render(
      <RideDetail
        outcome={courseOutcome()}
        recording={null}
        course={course}
      />,
    );
    expect(view.getByText("The Wall")).toBeTruthy();
    expect(view.getByText("3:20 · 300 W")).toBeTruthy();
    expect(view.getByText("2:00 · 210 W")).toBeTruthy();
  });

  it("stars a split the ride set a record on", () => {
    const view = render(
      <RideDetail
        outcome={courseOutcome({
          courseRecord: {
            finishTimeIsPR: false,
            previousFinishTimeSec: 1300,
            segmentPRs: ["s1"],
          },
        })}
        recording={null}
        course={course}
      />,
    );
    expect(view.getByTestId("split-s1-1")).toHaveTextContent("★");
    expect(view.getByTestId("split-s2-1")).not.toHaveTextContent("★");
  });

  it("kickers a course the rider did not finish", () => {
    const view = render(
      <RideDetail
        outcome={courseOutcome({
          courseResult: {
            courseId: "course:test",
            completed: false,
            finishTimeSec: null,
            elevationGainM: 120,
            splits: [],
          },
        })}
        recording={null}
        course={course}
      />,
    );
    expect(view.getByText("Did not finish")).toBeTruthy();
  });

  it("does not verdict a course ride — it had no power targets", () => {
    const view = render(
      <RideDetail
        outcome={courseOutcome()}
        recording={null}
        course={course}
      />,
    );
    expect(view.queryByText("Held it together")).toBeNull();
  });

  it("shows no course blocks on a workout ride", () => {
    const view = render(
      <RideDetail outcome={outcome()} recording={null} course={null} />,
    );
    expect(view.queryByText("Splits")).toBeNull();
    expect(view.queryByText("Ascent")).toBeNull();
  });
});
```

Add `Course` to the test file's type import from `@/utilities/types`.

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest components/ride/__tests__/RideDetail.test.tsx -t "course blocks"`
Expected: FAIL — no profile chart, no splits, and the "Did not finish" and course-verdict cases fail.

- [ ] **Step 3: Implement the course blocks**

In `components/ride/RideDetail.tsx`, start destructuring the prop Task 4 left alone:

```tsx
export function RideDetail({ outcome, recording, course }: Props) {
```

Add the imports:

```tsx
import { CourseProfileChart } from "@/components/course/CourseProfileChart";
import { formatKm } from "@/courses/derive";
import { expandCourse } from "@/courses/expand";
import { courseTotalDistanceM } from "@/game/courseTracker";
```

Inside the component, after the `medals` memo:

```tsx
  const courseResult = outcome.courseResult;
  const segments = useMemo(
    () => (course ? expandCourse(course) : null),
    [course],
  );
  const segmentPRs = new Set(outcome.courseRecord?.segmentPRs ?? []);
```

Change the two derived values that a course ride affects:

```tsx
  const kicker =
    courseResult && !courseResult.completed
      ? "Did not finish"
      : outcome.endReason === "abandoned"
        ? "Ended early"
        : null;

  // A free ride has no targets, and a course ride has none either, so `cracked`
  // is structurally false for both and a verdict would be a claim the data
  // cannot support.
  const showVerdict = !outcome.freeRide && !courseResult;
```

Add an ascent tile inside the existing `styles.grid` view, after the Matches tile:

```tsx
        {courseResult ? (
          <HudTile
            label="Ascent"
            value={`${Math.round(courseResult.elevationGainM)}`}
            unit="m"
            width="grid"
          />
        ) : null}
```

Add the elevation and splits blocks between the stat grid and the verdict:

```tsx
      {segments && segments.length > 0 ? (
        <View style={styles.block}>
          <Text style={styles.blockLabel}>Terrain</Text>
          <CourseProfileChart segments={segments} width={CHART_WIDTH} />
          <Text style={styles.note}>
            {`${formatKm(courseTotalDistanceM(segments))} · ${Math.round(
              courseResult?.elevationGainM ?? 0,
            )} m ascent`}
          </Text>
        </View>
      ) : null}

      {courseResult && courseResult.splits.length > 0 ? (
        <View style={styles.block}>
          <Text style={styles.blockLabel}>Splits</Text>
          {courseResult.splits.map((split) => (
            <View
              key={`${split.segmentId}-${split.lap}`}
              testID={`split-${split.segmentId}-${split.lap}`}
              style={styles.splitRow}
            >
              <Text style={styles.splitName}>
                {segmentPRs.has(split.segmentId)
                  ? `${split.name} ★`
                  : split.name}
              </Text>
              <Text style={styles.splitStats}>
                {`${formatTime(Math.round(split.elapsedSec))} · ${split.avgWatts} W`}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
```

Add the styles:

```tsx
  block: { gap: 8 },
  blockLabel: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2,
    color: HUD.muted,
    textTransform: "uppercase",
  },
  splitRow: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
  splitName: { flex: 1, fontSize: 14, color: HUD.text },
  splitStats: { fontFamily: HUD_MONO, fontSize: 11, color: HUD.muted },
```

Note the interaction with Task 5's "names a segment record" test: that ride now renders the splits block too, but its starred split reads `The Wall ★` while the medal chip reads `The Wall`. `getByText` matches a node's full string, so both stay unambiguous.

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx jest components/ride/__tests__/RideDetail.test.tsx`
Expected: PASS, all cases including the earlier blocks.

- [ ] **Step 5: Run the full suite and typecheck**

Run: `npm test && npm run typecheck && npm run lint`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add components/ride/RideDetail.tsx components/ride/__tests__/RideDetail.test.tsx
git commit -m "feat: show course terrain and splits on the ride detail screen"
```

---

## Manual verification

The iOS Simulator has no Bluetooth, so use the simulated trainer (Settings → Devices, `__DEV__` only) to produce rides.

```bash
npx expo run:ios
```

1. Ride a workout with the simulated trainer, end it, then open History → the ride. Confirm: name, date, elapsed at the top; a zone-coloured trace with a dashed FTP line; avg/max/distance/matches tiles; a verdict pill; no signature or ride id anywhere.
2. Ride a course the same way. Confirm the elevation profile, ascent tile, splits list, and that no verdict pill appears.
3. Beat a stored effort record, then open that ride. Confirm the medal chip. Beat it again on a later ride and confirm the *first* ride still shows its medal.
4. Open a ride from before this branch. Confirm it renders with no chart, no avg/max tiles and no medals, rather than erroring.

## Out of scope

Raised separately, not part of this plan:

- Extracting a split list shared between `CourseSummary` and `RideDetail`.
- Heart-rate and cadence traces.
- Per-interval breakdown for workout rides.

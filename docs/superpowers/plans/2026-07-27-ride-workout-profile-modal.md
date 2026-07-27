# Ride Workout Profile Modal Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the ride HUD Interval/Step badge open a modal showing the workout profile chart with a live playhead and current-interval highlight.

**Architecture:** Extend `WorkoutProfileChart` with optional `progressPct` and `activeIntervalIndex`. Add `WorkoutProfileModal` (ExitPrompt-style overlay). Expose the session’s plan `intervals` from `useRideSession`. Wire the badge in `ride.tsx` to open the modal with live session props.

**Tech Stack:** React Native, `react-native-svg`, Expo Router ride screen, Jest + `@testing-library/react-native`.

**Spec:** [`docs/superpowers/specs/2026-07-27-ride-workout-profile-modal-design.md`](../specs/2026-07-27-ride-workout-profile-modal-design.md)

## Global Constraints

- Modal contents: chart + marker only (no interval list, stats, scrubbing)
- Marker: current block highlighted **and** vertical playhead; both update live while open
- Optional chart props: omit → existing static chart unchanged (cards / workout detail)
- Overlay pattern matches `ExitPrompt` / `ConnectTrainerModal` (dimmed backdrop + HUD sheet)
- Works for standard and FTP ramp; dismiss via backdrop tap or Close
- When ride `ended`, do not render the modal
- Progress source: `storyProgressPct`; active index: `landmarkIndex` (1:1 with intervals)

## File Structure

| File | Responsibility |
|---|---|
| `components/WorkoutProfileChart.tsx` | Optional progress playhead + active-block highlight |
| `components/__tests__/WorkoutProfileChart-test.tsx` | Playhead / dimming / omit-props regression |
| `components/ride/WorkoutProfileModal.tsx` | Overlay sheet hosting the live chart |
| `components/ride/__tests__/WorkoutProfileModal-test.tsx` | Visible/dismiss / chart present |
| `hooks/useRideSession.ts` | Expose plan `intervals` on the session API |
| `app/ride.tsx` | Pressable badge + modal open state + live props |

---

### Task 1: Progress + highlight on `WorkoutProfileChart`

**Files:**
- Modify: `components/WorkoutProfileChart.tsx`
- Modify: `components/__tests__/WorkoutProfileChart-test.tsx`

**Interfaces:**
- Consumes: existing `profileBlocks`, `ZONE_COLORS`, `RideInterval`
- Produces:
  ```ts
  interface Props {
    intervals: RideInterval[];
    ftp: number;
    width?: number;
    height?: number;
    /** 0–100 overall workout progress; when set, draws the playhead. */
    progressPct?: number;
    /** Index of the current interval block to emphasize; when set, dims others. */
    activeIntervalIndex?: number;
  }
  ```
  - Playhead `testID="profile-playhead"`
  - When `progressPct` omitted → no playhead
  - When `activeIntervalIndex` omitted → all blocks full opacity (no stroke)
  - Clamp `progressPct` to `[0, 100]` before computing `x`

- [ ] **Step 1: Write the failing tests**

Append to `components/__tests__/WorkoutProfileChart-test.tsx` inside the `WorkoutProfileChart` describe:

```ts
  it("does not render a playhead when progressPct is omitted", async () => {
    const { queryByTestId } = await render(
      <WorkoutProfileChart intervals={[pct("a", 60, 50), pct("b", 60, 100)]} ftp={250} />,
    );
    expect(queryByTestId("profile-playhead")).toBeNull();
  });

  it("renders a playhead when progressPct is set", async () => {
    const { getByTestId } = await render(
      <WorkoutProfileChart
        intervals={[pct("a", 60, 50), pct("b", 60, 100)]}
        ftp={250}
        width={200}
        height={100}
        progressPct={25}
      />,
    );
    expect(getByTestId("profile-playhead")).toBeTruthy();
  });

  it("dims non-active blocks when activeIntervalIndex is set", async () => {
    const { getByTestId } = await render(
      <WorkoutProfileChart
        intervals={[pct("a", 60, 50), pct("b", 60, 100)]}
        ftp={250}
        activeIntervalIndex={1}
      />,
    );
    expect(getByTestId("profile-block-a").props.opacity).toBe(0.45);
    expect(getByTestId("profile-block-b").props.opacity).toBe(1);
  });

  it("leaves all blocks full opacity when activeIntervalIndex is omitted", async () => {
    const { getByTestId } = await render(
      <WorkoutProfileChart intervals={[pct("a", 60, 50), pct("b", 60, 100)]} ftp={250} />,
    );
    expect(getByTestId("profile-block-a").props.opacity ?? 1).toBe(1);
    expect(getByTestId("profile-block-b").props.opacity ?? 1).toBe(1);
  });
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -- --watchman=false components/__tests__/WorkoutProfileChart-test.tsx`

Expected: FAIL — `profile-playhead` missing; `opacity` undefined / not `0.45`.

- [ ] **Step 3: Implement progress props on the chart**

Update `components/WorkoutProfileChart.tsx`:

1. Import `Line` from `react-native-svg` and `HUD` from `@/constants/hud`.
2. Extend `Props` with optional `progressPct?: number` and `activeIntervalIndex?: number`.
3. Destructure them in the component (default both `undefined`).
4. When rendering each `Polygon`:
   - If `activeIntervalIndex != null`: set `opacity={index === activeIntervalIndex ? 1 : 0.45}`; for the active block also set `stroke="rgba(255,255,255,0.55)"` and `strokeWidth={1}`.
   - Else: omit opacity/stroke (static chart).
5. After the polygons, if `progressPct != null`, clamp and draw:

```tsx
const clamped = Math.min(100, Math.max(0, progressPct));
const x = (clamped / 100) * width;

<Line
  testID="profile-playhead"
  x1={x}
  y1={0}
  x2={x}
  y2={height}
  stroke={HUD.accent}
  strokeWidth={2}
/>
```

Use block **array index** (not `block.id`) when comparing to `activeIntervalIndex`.

Full component shape after the change:

```tsx
import React, { useMemo } from "react";
import Svg, { Line, Polygon } from "react-native-svg";

import { HUD } from "@/constants/hud";
import { ZONE_COLORS } from "@/constants/zoneColors";
// ... existing imports and profileBlocks unchanged ...

interface Props {
  intervals: RideInterval[];
  ftp: number;
  width?: number;
  height?: number;
  progressPct?: number;
  activeIntervalIndex?: number;
}

export function WorkoutProfileChart({
  intervals,
  ftp,
  width = 320,
  height = 120,
  progressPct,
  activeIntervalIndex,
}: Props) {
  const blocks = useMemo(
    () => profileBlocks(intervals, ftp, width, height),
    [intervals, ftp, width, height],
  );

  if (blocks.length === 0) return null;

  const showProgress = progressPct != null;
  const clampedPct = showProgress
    ? Math.min(100, Math.max(0, progressPct))
    : 0;
  const playheadX = (clampedPct / 100) * width;
  const highlight = activeIntervalIndex != null;

  return (
    <Svg width={width} height={height} testID="workout-profile-chart">
      {blocks.map((block, index) => {
        const isActive = highlight && index === activeIntervalIndex;
        return (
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
            opacity={highlight ? (isActive ? 1 : 0.45) : 1}
            stroke={isActive ? "rgba(255,255,255,0.55)" : undefined}
            strokeWidth={isActive ? 1 : undefined}
          />
        );
      })}
      {showProgress ? (
        <Line
          testID="profile-playhead"
          x1={playheadX}
          y1={0}
          x2={playheadX}
          y2={height}
          stroke={HUD.accent}
          strokeWidth={2}
        />
      ) : null}
    </Svg>
  );
}
```

Keep `profileBlocks` and its export unchanged.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -- --watchman=false components/__tests__/WorkoutProfileChart-test.tsx`

Expected: PASS (including prior geometry tests).

- [ ] **Step 5: Commit**

```bash
git add components/WorkoutProfileChart.tsx components/__tests__/WorkoutProfileChart-test.tsx
git commit -m "$(cat <<'EOF'
feat: add live playhead and active block to workout profile chart

EOF
)"
```

---

### Task 2: `WorkoutProfileModal` overlay

**Files:**
- Create: `components/ride/WorkoutProfileModal.tsx`
- Create: `components/ride/__tests__/WorkoutProfileModal-test.tsx`

**Interfaces:**
- Consumes: `WorkoutProfileChart` with progress props from Task 1; `HUD` / `HUD_MONO`
- Produces:
  ```ts
  type Props = {
    visible: boolean;
    onClose: () => void;
    intervals: RideInterval[];
    ftp: number;
    progressPct: number;
    activeIntervalIndex: number;
  };

  export function WorkoutProfileModal(props: Props): React.ReactElement | null;
  ```
  - `visible === false` → return `null`
  - Backdrop press and Close button both call `onClose`
  - Chart height `140`; width from `onLayout` of a full-width chart host view

- [ ] **Step 1: Write the failing tests**

Create `components/ride/__tests__/WorkoutProfileModal-test.tsx`:

```ts
import { fireEvent, render } from "@testing-library/react-native";
import React from "react";

import { WorkoutProfileModal } from "@/components/ride/WorkoutProfileModal";
import type { RideInterval } from "@/workouts/types";

const intervals: RideInterval[] = [
  { id: "a", duration: 60, powerValue: 50, powerType: "percent" },
  { id: "b", duration: 60, powerValue: 100, powerType: "percent" },
];

describe("WorkoutProfileModal", () => {
  it("renders nothing when not visible", async () => {
    const view = await render(
      <WorkoutProfileModal
        visible={false}
        onClose={jest.fn()}
        intervals={intervals}
        ftp={250}
        progressPct={10}
        activeIntervalIndex={0}
      />,
    );
    expect(view.toJSON()).toBeNull();
  });

  it("shows profile copy and chart when visible", async () => {
    const view = await render(
      <WorkoutProfileModal
        visible
        onClose={jest.fn()}
        intervals={intervals}
        ftp={250}
        progressPct={25}
        activeIntervalIndex={0}
      />,
    );
    expect(view.getByText("Workout profile")).toBeTruthy();
    expect(view.getByTestId("workout-profile-chart")).toBeTruthy();
    expect(view.getByTestId("profile-playhead")).toBeTruthy();
  });

  it("calls onClose when Close is pressed", async () => {
    const onClose = jest.fn();
    const view = await render(
      <WorkoutProfileModal
        visible
        onClose={onClose}
        intervals={intervals}
        ftp={250}
        progressPct={25}
        activeIntervalIndex={0}
      />,
    );
    fireEvent.press(view.getByLabelText("Close"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("calls onClose when the backdrop is pressed", async () => {
    const onClose = jest.fn();
    const view = await render(
      <WorkoutProfileModal
        visible
        onClose={onClose}
        intervals={intervals}
        ftp={250}
        progressPct={25}
        activeIntervalIndex={0}
      />,
    );
    fireEvent.press(view.getByTestId("workout-profile-backdrop"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -- --watchman=false components/ride/__tests__/WorkoutProfileModal-test.tsx`

Expected: FAIL — module not found / component missing.

- [ ] **Step 3: Implement the modal**

Create `components/ride/WorkoutProfileModal.tsx`:

```tsx
import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { WorkoutProfileChart } from "@/components/WorkoutProfileChart";
import { HUD, HUD_MONO } from "@/constants/hud";
import type { RideInterval } from "@/workouts/types";

type Props = {
  visible: boolean;
  onClose: () => void;
  intervals: RideInterval[];
  ftp: number;
  progressPct: number;
  activeIntervalIndex: number;
};

export function WorkoutProfileModal({
  visible,
  onClose,
  intervals,
  ftp,
  progressPct,
  activeIntervalIndex,
}: Props) {
  const [chartWidth, setChartWidth] = useState(280);

  if (!visible) return null;

  return (
    <View
      style={styles.backdrop}
      testID="workout-profile-backdrop"
      accessibilityViewIsModal
    >
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
      <View style={styles.sheet}>
        <Text style={styles.kicker}>During the ride</Text>
        <Text style={styles.title}>Workout profile</Text>

        <View
          style={styles.chartHost}
          onLayout={(e) => setChartWidth(e.nativeEvent.layout.width)}
        >
          <WorkoutProfileChart
            intervals={intervals}
            ftp={ftp}
            width={chartWidth}
            height={140}
            progressPct={progressPct}
            activeIntervalIndex={activeIntervalIndex}
          />
        </View>

        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close"
          style={styles.close}
          hitSlop={8}
        >
          <Text style={styles.closeText}>Close</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(7,8,10,0.88)",
    justifyContent: "center",
    paddingHorizontal: 20,
    zIndex: 50,
  },
  sheet: {
    borderRadius: 24,
    borderWidth: 1,
    borderColor: HUD.hairline,
    backgroundColor: HUD.cardTop,
    padding: 20,
    gap: 12,
  },
  kicker: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.5,
    color: HUD.muted,
    textTransform: "uppercase",
  },
  title: {
    fontSize: 22,
    fontWeight: "700",
    letterSpacing: -0.4,
    color: HUD.text,
  },
  chartHost: {
    width: "100%",
    alignItems: "center",
  },
  close: {
    alignSelf: "center",
    paddingVertical: 8,
  },
  closeText: {
    fontFamily: HUD_MONO,
    fontSize: 12,
    letterSpacing: 1.4,
    color: HUD.accent,
    textTransform: "uppercase",
  },
});
```

Note: the full-screen `Pressable` behind the sheet dismisses on backdrop tap; presses on the sheet itself must not bubble to it (sheet is a sibling after the fill Pressable, so sheet touches hit the sheet View, not the fill).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -- --watchman=false components/ride/__tests__/WorkoutProfileModal-test.tsx`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add components/ride/WorkoutProfileModal.tsx components/ride/__tests__/WorkoutProfileModal-test.tsx
git commit -m "$(cat <<'EOF'
feat: add workout profile modal overlay for the ride HUD

EOF
)"
```

---

### Task 3: Expose session intervals and wire the ride badge

**Files:**
- Modify: `hooks/useRideSession.ts`
- Modify: `app/ride.tsx`

**Interfaces:**
- Consumes: Task 2 `WorkoutProfileModal`; session `storyProgressPct`, `landmarkIndex`, `ftp`, `ended`
- Produces on `RideSession`:
  ```ts
  /** Plan intervals the stage was built from (standard arg or FTP ramp plan). */
  intervals: RideInterval[];
  ```

- [ ] **Step 1: Expose `intervals` from `useRideSession`**

In `hooks/useRideSession.ts`:

1. After `stage` is computed, derive the plan intervals once:

```ts
  const planIntervals = useMemo(
    () => (isFtpRamp ? buildFtpRampIntervals(seedFtp) : intervals),
    [isFtpRamp, seedFtp, intervals],
  );
```

(`buildFtpRampIntervals` is already importable from `@/game/ftpRamp` — add the named import next to the existing ftpRamp imports.)

2. Add `intervals: RideInterval[]` to the `RideSession` interface (near `elapsedSec`).

3. Include `intervals: planIntervals` in the returned object.

Do not change stage construction — still use `intervals` / `buildFtpRampStage` as today; `planIntervals` is only for UI consumers that need `RideInterval[]` for the chart.

- [ ] **Step 2: Wire the badge and modal in `ride.tsx`**

1. Import `WorkoutProfileModal` from `@/components/ride/WorkoutProfileModal`.

2. Destructure from `session`:
   - `intervals` (plan intervals)
   - `storyProgressPct`
   - (already have `landmarkIndex`, `ftp`, `ended`)

3. Add state next to `exitPromptOpen`:

```ts
  const [profileModalOpen, setProfileModalOpen] = useState(false);
```

4. Replace the badge `View` with a `Pressable`:

```tsx
            <Pressable
              onPress={() => setProfileModalOpen(true)}
              accessibilityRole="button"
              accessibilityLabel="Workout profile"
              style={styles.intervalBadge}
            >
              <Text style={styles.intervalBadgeLabel}>
                {isFtpRamp ? "Step" : "Interval"}
              </Text>
              <Text style={styles.intervalBadgeValue}>
                {Math.min(landmarkIndex + 1, landmarkCount)}
                <Text style={styles.intervalBadgeTotal}>/{landmarkCount}</Text>
              </Text>
            </Pressable>
```

5. Render the modal beside `ExitPrompt` (still inside the outer page `View`, after `HudCard`):

```tsx
      {profileModalOpen && !ended ? (
        <WorkoutProfileModal
          visible
          onClose={() => setProfileModalOpen(false)}
          intervals={intervals}
          ftp={ftp}
          progressPct={storyProgressPct}
          activeIntervalIndex={Math.min(
            landmarkIndex,
            Math.max(intervals.length - 1, 0),
          )}
        />
      ) : null}
```

Because the early `if (ended)` return already swaps to summary, the `!ended` guard is belt-and-suspenders when closing out; keep it anyway so a stale open flag cannot flash over the summary if state races.

6. No new styles required — reuse `intervalBadge*`.

- [ ] **Step 3: Typecheck**

Run: `npm run typecheck`

Expected: PASS (no new errors from `RideSession.intervals` or modal props).

- [ ] **Step 4: Run related tests**

Run:

```bash
npm test -- --watchman=false components/__tests__/WorkoutProfileChart-test.tsx components/ride/__tests__/WorkoutProfileModal-test.tsx
```

Expected: PASS.

- [ ] **Step 5: Manual smoke (optional but recommended)**

1. Start a standard ride → tap Interval badge → profile sheet with playhead on early warmup → Close / backdrop dismisses.
2. Leave modal open ~10s → playhead advances.
3. Start FTP ramp → Step badge opens the same modal with the ramp shape.

- [ ] **Step 6: Commit**

```bash
git add hooks/useRideSession.ts app/ride.tsx
git commit -m "$(cat <<'EOF'
feat: open live workout profile from the ride interval badge

EOF
)"
```

---

## Spec coverage checklist

| Spec requirement | Task |
|---|---|
| Pressable Interval/Step badge | 3 |
| Modal chart + marker only | 2 |
| Playhead + current-block highlight | 1 |
| Live updates while open | 3 (passes live session props) |
| Extend chart with optional props; static call sites unchanged | 1 |
| ExitPrompt-style overlay | 2 |
| Standard + FTP ramp | 3 (`planIntervals`) |
| Dismiss backdrop + Close | 2 |
| Hide when ended | 3 |
| Expose session intervals | 3 |
| Chart unit tests | 1 |
| Modal open/dismiss tests | 2 |

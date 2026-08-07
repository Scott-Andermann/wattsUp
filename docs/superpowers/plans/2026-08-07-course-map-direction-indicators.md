# Course Map Direction Indicators — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Paint small chevron arrows along the course map route at regular pixel intervals so the rider can see which way the route travels.

**Architecture:** A single task. A new `chevronPoints(vertices, intervalPx)` pure function walks the drawn vertices, placing a chevron every `CHEVRON_INTERVAL_PX` pixels and computing a rotation angle from the local tangent. A `directionChevrons` memo inside `CourseMap` calls it on the existing `vertices`. Each chevron renders as a 3-point `<Path>` with a `translate/rotate` transform. No new props, no new files, no type changes.

**Tech Stack:** React Native, TypeScript, `react-native-svg`, Jest with `@testing-library/react-native`.

**Spec:** [`docs/superpowers/specs/2026-08-07-course-map-direction-indicators-design.md`](../specs/2026-08-07-course-map-direction-indicators-design.md)

## Global Constraints

- TDD, no exceptions: failing test first, watch it fail, then the minimal implementation.
- Tests are colocated in `__tests__/<name>.test.ts(x)` beside the file they cover.
- Never claim a change works without running `npm test` and `npm run typecheck` first.
- Touch only what the request requires — `CourseMap.tsx` and its test file only. No new props, no new files, no type changes.
- In-ride behaviour must be unchanged. The chevron memo depends only on `vertices`, which the pre-existing `visible` memo already feeds.
- Conventional commits, one logical change each.

## File Structure

| File | Change | Responsibility |
|---|---|---|
| `components/course/CourseMap.tsx` | Modify (add ~40 lines) | `chevronPoints`, `CHEVRON_INTERVAL_PX`, `directionChevrons` memo, JSX group |
| `components/course/__tests__/CourseMap.test.tsx` | Modify (add ~100 lines) | Constants pin, `chevronPoints` geometry tests, component integration tests |

No files are created. No types change.

---

### Task 1: Paint direction chevrons on the course map

**Files:**
- Modify: `components/course/CourseMap.tsx` (import `G`, add `chevronPoints`, `CHEVRON_INTERVAL_PX`, `directionChevrons` memo, JSX group)
- Test: `components/course/__tests__/CourseMap.test.tsx`

**Interfaces:**
- Consumes: `vertices` (from the existing `courseMapProjection` memo), which carries `{ x: number; y: number; distanceM: number }` per corner. `MapVertex` already matches because it extends `Point2`.
- Produces: `chevronPoints(vertices: MapVertex[], intervalPx: number): { x: number; y: number; angle: number }[]` — a pure exported function. `CHEVRON_INTERVAL_PX = 50` — exported constant. No later tasks depend on either.

- [ ] **Step 1: Write the failing tests**

Append these tests at the end of `components/course/__tests__/CourseMap.test.tsx`. First update the import block — add `G` isn't a test import, but `chevronPoints` and `CHEVRON_INTERVAL_PX` and `MapVertex` are:

```tsx
// At line 5, expand the existing import from "@/components/course/CourseMap" to include
// CHEVRON_INTERVAL_PX and chevronPoints:
import {
  CHEVRON_INTERVAL_PX,
  CourseMap,
  courseMapGeometry,
  courseMapProjection,
  DISPLAY_TOLERANCE_PX,
  FOLLOW_RADIUS_M,
  chevronPoints,
  stretchPath,
} from "@/components/course/CourseMap";
import type { MapVertex } from "@/components/course/CourseMap";
```

Then append these tests at the end of the file (after line 428):

```tsx
describe("chevronPoints", () => {

describe("chevronPoints", () => {
  const line = (count: number, xStep: number): MapVertex[] =>
    Array.from({ length: count }, (_, i) => ({
      x: 6 + i * xStep,
      y: 45,
      distanceM: i * 100,
    }));

  it("returns empty for fewer than two vertices", () => {
    expect(chevronPoints([], 50)).toEqual([]);
    expect(chevronPoints([{ x: 0, y: 0, distanceM: 0 }], 50)).toEqual([]);
  });

  it("returns empty for a route shorter than half the interval", () => {
    // Two points 10 px apart, interval 50: 10 < 25, no chevrons.
    expect(chevronPoints(line(2, 10), 50)).toEqual([]);
  });

  it("places chevrons at regular pixel intervals along a straight line", () => {
    // 5 points at 0, 75, 150, 225, 300 — 300 px drawn, interval 50.
    const result = chevronPoints(line(5, 75), 50);

    // 50, 100, 150, 200, 250, 300 = six chevrons.
    expect(result.length).toBe(6);
    expect(result[0].x).toBeCloseTo(50, 6);
    expect(result[result.length - 1].x).toBeCloseTo(300, 6);
    // Straight east — all angles zero.
    expect(result.every((c) => c.angle === 0)).toBe(true);
  });

  it("angles each chevron along its segment", () => {
    // Four vertices forming a diamond: the angle flips direction twice.
    const diamond: MapVertex[] = [
      { x: 6, y: 45, distanceM: 0 },
      { x: 150, y: 6, distanceM: 100 },  // northeast
      { x: 294, y: 45, distanceM: 200 }, // east
      { x: 150, y: 84, distanceM: 300 }, // southwest
    ];

    const result = chevronPoints(diamond, 60);

    expect(result.length).toBeGreaterThan(0);
    // First segment goes northeast (up and right): angle < 0 in SVG y-down.
    expect(result[0].angle).toBeLessThan(0);
    // The segment flipping back should produce different angles.
    const angles = result.map((c) => c.angle);
    expect(new Set(angles).size).toBeGreaterThan(1);
  });

  it("places a trailing chevron when the remaining tail is at least half an interval", () => {
    // Two points 80 px apart. Interval 50. One at 50, remaining 30 >= 25 → one
    // at the end. Total 2.
    const result = chevronPoints(line(2, 80), 50);
    expect(result.length).toBe(2);
    expect(result[0].x).toBeCloseTo(50, 6);
    expect(result[1].x).toBeCloseTo(86, 6);
  });

  it("skips the trailing chevron when the tail is shorter than half an interval", () => {
    // Two points 60 px apart. Interval 50. One at 50, remaining 10 < 25 → skip.
    const result = chevronPoints(line(2, 60), 50);
    expect(result.length).toBe(1);
  });
});

describe("CourseMap direction chevrons", () => {
  it("renders direction chevrons on a route", async () => {
    const { getByTestId } = await render(
      <CourseMap route={eastward(11)} />,
    );

    expect(getByTestId("course-map-direction")).toBeTruthy();
    // At least one chevron rendered on a 1 km route drawn at 300 px.
    expect(getByTestId("direction-chevron-0")).toBeTruthy();
  });

  it("renders no chevrons without a route", async () => {
    const { queryByTestId } = await render(
      <CourseMap route={[]} />,
    );

    expect(queryByTestId("course-map-direction")).toBeNull();
  });

  it("renders no chevrons on a single-point route", async () => {
    const { queryByTestId } = await render(
      <CourseMap route={eastward(1)} />,
    );

    expect(queryByTestId("course-map-direction")).toBeNull();
  });

  it("paints chevrons in the muted colour", async () => {
    const { getByTestId } = await render(
      <CourseMap route={eastward(11)} />,
    );

    expect(
      getByTestId("direction-chevron-0").props.stroke.payload,
    ).toBe(processColor(HUD.muted));
  });

  it("draws chevrons behind stretch highlights", async () => {
    // The chevron group renders before stretch highlights, so a stretch
    // covers a chevron at the same test point — same stacking as the base line.
    const { getByTestId } = await render(
      <CourseMap
        route={eastward(11)}
        stretches={[climb(250, 500)]}
      />,
    );

    // Both draw, and the chevron group appears in the tree.
    expect(getByTestId("course-map-direction")).toBeTruthy();
    expect(getByTestId("course-map-stretch-k0")).toBeTruthy();
  });
});
```

Note: the existing `describe("constants", ...)` block at line 221-226 already checks `FOLLOW_RADIUS_M` and `DISPLAY_TOLERANCE_PX`. Add the `CHEVRON_INTERVAL_PX` pin as a new `it(...)` call inside that same block — do not create a second `describe("constants")`. The import additions go at lines 5-12 (add `CHEVRON_INTERVAL_PX` and `chevronPoints`) and a new import line for `MapVertex`.

- [ ] **Step 2: Run the tests to verify they fail**

```bash
npm test -- components/course/__tests__/CourseMap.test.tsx -t "chevron|chevronPoints|direction chevrons"
```

Expected: all new tests FAIL — `chevronPoints` is not exported, `CHEVRON_INTERVAL_PX` is not exported, `course-map-direction` testID doesn't exist in the component. The pre-existing tests still pass.

- [ ] **Step 3: Write the minimal implementation**

In `components/course/CourseMap.tsx`:

**3a.** Import `G` from react-native-svg (line 2):

```tsx
import Svg, { Circle, G, Path } from "react-native-svg";
```

**3b.** Add the constant and `chevronPoints` function after `DISPLAY_TOLERANCE_PX` (after line 15):

```tsx
/** Pixel interval between direction chevrons along the drawn route. */
export const CHEVRON_INTERVAL_PX = 50;
```

**3c.** Add `chevronPoints` after `stretchPath` (after line 167):

```tsx
/**
 * Direction chevron positions on the drawn line.
 *
 * Walks the already-thinned vertices and places a chevron every intervalPx
 * pixels, rotated to match the local tangent. The first chevron sits intervalPx
 * from the start. When the remaining tail after the last full interval is at
 * least half an interval, one more chevron lands at the very end so the route
 * doesn't look unfinished.
 */
export function chevronPoints(
  vertices: MapVertex[],
  intervalPx: number,
): { x: number; y: number; angle: number }[] {
  if (vertices.length < 2) return [];

  let totalPx = 0;
  for (let i = 1; i < vertices.length; i++) {
    const dx = vertices[i].x - vertices[i - 1].x;
    const dy = vertices[i].y - vertices[i - 1].y;
    totalPx += Math.sqrt(dx * dx + dy * dy);
  }

  if (totalPx < intervalPx / 2) return [];

  const results: { x: number; y: number; angle: number }[] = [];
  let accumulated = 0;
  let nextChevron = intervalPx;

  for (let i = 1; i < vertices.length; i++) {
    const dx = vertices[i].x - vertices[i - 1].x;
    const dy = vertices[i].y - vertices[i - 1].y;
    const segLen = Math.sqrt(dx * dx + dy * dy);
    const segEnd = accumulated + segLen;
    const angle =
      (Math.atan2(dy, dx) * 180) / Math.PI;

    while (nextChevron <= segEnd) {
      const t = (nextChevron - accumulated) / segLen;
      results.push({
        x: vertices[i - 1].x + dx * t,
        y: vertices[i - 1].y + dy * t,
        angle,
      });
      nextChevron += intervalPx;
    }

    accumulated = segEnd;
  }

  const lastPlacedAt = nextChevron - intervalPx;
  if (totalPx - lastPlacedAt >= intervalPx / 2) {
    const i = vertices.length - 1;
    const dx = vertices[i].x - vertices[i - 1].x;
    const dy = vertices[i].y - vertices[i - 1].y;
    results.push({
      x: vertices[i].x,
      y: vertices[i].y,
      angle: (Math.atan2(dy, dx) * 180) / Math.PI,
    });
  }

  return results;
}
```

**3d.** Add the `directionChevrons` memo after the `donePath` memo (after line 242):

```tsx
  const directionChevrons = useMemo(
    () => chevronPoints(vertices, CHEVRON_INTERVAL_PX),
    [vertices],
  );
```

**3e.** Add the JSX group between the base line `<Path>` and the `donePath` `<Path>` (after line 319, the closing `/>` of the base line `<Path>`):

```tsx
      {directionChevrons.length > 0 && (
        <G testID="course-map-direction">
          {directionChevrons.map((chevron, i) => (
            <Path
              key={i}
              testID={`direction-chevron-${i}`}
              d="M -3 4 L 0 0 L -3 -4"
              fill="none"
              stroke={HUD.muted}
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              transform={`translate(${chevron.x.toFixed(2)},${chevron.y.toFixed(2)}) rotate(${chevron.angle.toFixed(2)})`}
            />
          ))}
        </G>
      )}
```

The group goes after the base line (`<Path d={path} ... />`) and before the `donePath` block — the grey line sits under chevrons, chevrons sit under stretch highlights per the rendering order in the spec.

- [ ] **Step 4: Run the tests to verify they pass**

```bash
npm test -- components/course/__tests__/CourseMap.test.tsx
```

Expected: PASS, the whole file. All pre-existing `courseMapGeometry`, `CourseMap`, `stretchPath`, and `CourseMap key stretches` tests must still pass — they are the in-ride regression guard.

- [ ] **Step 5: Run the full suite and typecheck**

```bash
npm test
```

```bash
npm run typecheck
```

```bash
npm run lint
```

Expected: all pass. `app/__tests__/courseRide-terrain.test.tsx` and `app/course/__tests__/course-detail.test.tsx` are the integration guards — the in-ride and preview maps must still render.

- [ ] **Step 6: Commit**

```bash
git add components/course/CourseMap.tsx components/course/__tests__/CourseMap.test.tsx
git commit -m "feat(course): paint direction chevrons on the course map"
```

---

## Verification

1. Build and launch: `npx expo run:ios`. Watch for the worktree Metro port collision.
2. Open any course detail screen with a route — confirm small chevrons appear at regular intervals along the route line, pointing the direction of travel.
3. Start a course ride — confirm chevrons still appear on the in-ride map, and they move with the follow window.
4. Confirm the existing map elements (base line, stretch highlights, rider dot, finish flag, ridden stretch) all still paint correctly.

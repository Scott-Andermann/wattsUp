# Course Map on the Detail Screen — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show an imported course's route, with its key stretches painted on it, above the elevation profile on `app/course/[id].tsx`.

**Architecture:** Two changes. `CourseMap` already renders a route with no rider when `distanceM` is omitted; it gains one conditional so that the same absence also means "paint every stretch" instead of the in-ride "current and next" lookahead. Then `app/course/[id].tsx` renders `CourseMap` above `CourseProfileChart`, guarded on `course.route`, passing the `stretchRows` array it already builds for the list below.

**Tech Stack:** React Native, TypeScript, `react-native-svg`, Jest with `@testing-library/react-native`.

**Spec:** [`docs/superpowers/specs/2026-08-06-course-map-detail-screen-design.md`](../specs/2026-08-06-course-map-detail-screen-design.md)

## Global Constraints

- TDD, no exceptions: failing test first, watch it fail, then the minimal implementation. Project rule from `CLAUDE.md`.
- Tests are colocated in `__tests__/<name>.test.ts(x)` beside the file they cover.
- Never claim a change works without running `npm test` and `npm run typecheck`.
- Touch only what the request requires. No new props, no new modules, no restructuring of `CourseMap`.
- In-ride behaviour on `app/courseRide.tsx` must be unchanged: it always passes `distanceM`, so it must keep taking the current/next branch.
- Conventional commits, one logical change each.

## File Structure

| File | Change | Responsibility |
|---|---|---|
| `components/course/CourseMap.tsx` | Modify (`highlights` memo, ~lines 244–287) | Choose which stretches to paint: all of them with no rider, current + next with one |
| `components/course/__tests__/CourseMap.test.tsx` | Modify (append to `describe("CourseMap key stretches")`) | Cover both selections |
| `app/course/[id].tsx` | Modify (import block + ~line 109) | Render the map above the profile when the course has a route |
| `app/course/__tests__/course-detail.test.tsx` | Modify (fixture + new `describe`) | Map present for a routed course, absent for a catalog one, painted from the same stretches the list shows |

No files are created. No types change.

---

### Task 1: Paint every stretch when there is no rider

`CourseMap`'s `highlights` memo currently narrows to the rider's current stretch and the next one. It reads the rider as `distanceM ?? 0`, so a preview with no rider is treated as a rider sitting on the start line — which paints exactly one stretch, the first. This task makes the absence of `distanceM` mean "no lookahead, paint them all".

**Files:**
- Modify: `components/course/CourseMap.tsx:244-287`
- Test: `components/course/__tests__/CourseMap.test.tsx`

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces: `CourseMap`'s existing public props, unchanged —
  `CourseMap({ route: RoutePoint[]; distanceM?: number; followRadiusM?: number; stretches?: KeyStretch[]; width?: number; height?: number })`.
  The behavioural contract Task 2 relies on: with `stretches` given and `distanceM` omitted, every stretch in `stretches` that intersects the drawn line renders a `<Path testID={`course-map-stretch-${stretch.id}`}>`.

- [ ] **Step 1: Write the failing tests**

Append these two tests inside the existing `describe("CourseMap key stretches", ...)` block in `components/course/__tests__/CourseMap.test.tsx`, after the final `it("shows both the current stretch and the next one together", ...)`. They reuse the `eastward`, `climb` and `climb2` helpers already in that file.

```tsx
  /** A third stretch, so "all" cannot be mistaken for "the first two". */
  const climb3 = (
    startDistanceM: number,
    distanceM: number,
  ): KeyStretch => ({
    id: "k2",
    lap: 0,
    name: "Climb 3",
    kind: "climb",
    startDistanceM,
    distanceM,
    gradePct: 4,
    reliefM: 60,
  });

  it("paints every stretch when there is no rider on the line", async () => {
    // The course-detail preview: a route and its stretches, nobody riding it.
    // With no rider there is no "current" and no "next" to mean anything.
    const { getByTestId } = await render(
      <CourseMap
        route={eastward(101)}
        stretches={[climb(250, 500), climb2(2000, 500), climb3(5000, 500)]}
        width={300}
        height={90}
      />,
    );

    expect(getByTestId("course-map-stretch-k0")).toBeTruthy();
    expect(getByTestId("course-map-stretch-k1")).toBeTruthy();
    expect(getByTestId("course-map-stretch-k2")).toBeTruthy();
  });

  it("still looks ahead from a rider sitting on the start line", async () => {
    // Distance 0 is a rider, not an absence: the lookahead still applies and
    // the third climb stays off the line.
    const { getByTestId, queryByTestId } = await render(
      <CourseMap
        route={eastward(101)}
        distanceM={0}
        stretches={[climb(250, 500), climb2(2000, 500), climb3(5000, 500)]}
        width={300}
        height={90}
      />,
    );

    // Nothing is current at 0 m; the first climb is next.
    expect(getByTestId("course-map-stretch-k0")).toBeTruthy();
    expect(queryByTestId("course-map-stretch-k1")).toBeNull();
    expect(queryByTestId("course-map-stretch-k2")).toBeNull();
  });
```

- [ ] **Step 2: Run the tests to verify the first fails**

```bash
npm test -- components/course/__tests__/CourseMap.test.tsx -t "stretch"
```

Expected: `paints every stretch when there is no rider on the line` FAILS — `getByTestId("course-map-stretch-k1")` throws "Unable to find an element with testID: course-map-stretch-k1", because `distanceM ?? 0` makes the rider 0 and only the next stretch (`k0`) is picked.

Expected: `still looks ahead from a rider sitting on the start line` PASSES already. It is the pin that stops the fix from being "delete the lookahead" — keep it.

- [ ] **Step 3: Write the minimal implementation**

In `components/course/CourseMap.tsx`, replace the body of the `highlights` memo between the `lastM` line and the `return picked.flatMap(...)` line. The current code is:

```tsx
    const rider = distanceM ?? 0;

    const current = stretches.find(
      (s) =>
        rider >= s.startDistanceM &&
        rider < s.startDistanceM + s.distanceM,
    );

    const next = stretches.find((s) => s.startDistanceM > rider);

    const picked = [current, next].filter(
      (s): s is KeyStretch => s !== undefined,
    );
```

Replace it with:

```tsx
    // Bound to a const so the narrowing below survives into the callbacks —
    // a destructured prop is a parameter binding, and TypeScript drops
    // narrowing on those inside a closure.
    const rider = distanceM;

    const picked =
      rider === undefined
        ? stretches
        : [
            stretches.find(
              (s) =>
                rider >= s.startDistanceM &&
                rider < s.startDistanceM + s.distanceM,
            ),
            stretches.find((s) => s.startDistanceM > rider),
          ].filter((s): s is KeyStretch => s !== undefined);
```

Then replace the comment block directly above the memo (currently beginning "Show only the stretch the rider is in") with:

```tsx
  // With a rider on the line, show only the stretch they are in and the one
  // they are riding towards. The HUD grade readout already says where they
  // are, and a handful of coloured bands already tells enough of the story
  // without painting every stretch at once.
  //
  // With no rider — the course-detail preview — there is nothing for
  // "current" and "next" to denote, so paint them all. The absence of a
  // distance is the signal rather than a flag, because a flag would let a
  // caller ask for a lookahead with no rider to look ahead from.
```

`KeyStretch` is already imported at the top of the file, and the `flatMap` below is untouched.

- [ ] **Step 4: Run the tests to verify they pass**

```bash
npm test -- components/course/__tests__/CourseMap.test.tsx
```

Expected: PASS, the whole file. The pre-existing `shows only the current stretch and the next one` and `shows both the current stretch and the next one together` must still pass — they are the in-ride regression guard.

- [ ] **Step 5: Typecheck**

```bash
npm run typecheck
```

Expected: no errors. If `rider` is reported as possibly `undefined` inside a `.find` callback, the `const rider = distanceM` line from Step 3 was skipped.

- [ ] **Step 6: Commit**

```bash
git add components/course/CourseMap.tsx components/course/__tests__/CourseMap.test.tsx
git commit -m "feat(course): paint every key stretch when the map has no rider"
```

---

### Task 2: Render the map on the course detail screen

**Files:**
- Modify: `app/course/[id].tsx` (import block, and the `CourseProfileChart` line at :109)
- Test: `app/course/__tests__/course-detail.test.tsx`

**Interfaces:**
- Consumes: `CourseMap` from Task 1, with `stretches` given and `distanceM` omitted.
- Produces: nothing later tasks depend on. This is the last task.

Context the implementer needs about the screen as it stands:

- Line 61–64 already derives the rows the list renders. Reuse this array; do **not** call `courseKeyStretches` a second time.

  ```tsx
  const stretches = courseKeyStretches(course);
  const stretchRows = stretches.filter(
    (stretch) => stretch.lap === 0 || stretch.kind === "finale",
  );
  ```

- Line 109 is the profile chart the map goes above:

  ```tsx
  <CourseProfileChart segments={expandCourse(course)} width={320} height={120} />
  ```

- `course.route` is optional and present only on GPX imports. Catalog courses (`courses/catalog/*.json`) have none, and the map must not render for them.

- [ ] **Step 1: Write the failing tests**

Two edits to `app/course/__tests__/course-detail.test.tsx`.

First, add a routed fixture beside the existing `importedCourse` (after it, around line 62). A 4 km course whose middle 800 m climbs at 6% gains 48 m — over `MIN_RELIEF_M` (20), so it ranks as a climb — and the finale is the last 1 km. That gives two key stretches to paint.

```tsx
const routedCourse = {
  id: "routed",
  name: "Ventoux Sample",
  description: "",
  archetype: "rolling" as const,
  source: "user" as const,
  segments: [
    { id: "s0", name: "Approach", distanceM: 1000, gradePct: 0 },
    { id: "s1", name: "The wall", distanceM: 800, gradePct: 6 },
    { id: "s2", name: "Run-in", distanceM: 2200, gradePct: 0 },
  ],
  // Due east along the equator, a point every kilometre. The last point's
  // distance is the course total, which is the invariant the map indexes on.
  route: Array.from({ length: 5 }, (_, i) => ({
    lat: 0,
    lon: i * 0.00898,
    eleM: 0,
    distanceM: i * 1000,
  })),
};
```

Second, add this `describe` block at the end of the file. It imports `courseKeyStretches` and the `Course` type — add those to the import block at the top of the file, beside the existing `import CourseDetailScreen from "@/app/course/[id]";`:

```tsx
import { courseKeyStretches } from "@/courses/keyStretches";
import type { Course } from "@/utilities/types";
```

```tsx
describe("the route map", () => {
  it("draws the route of an imported course", async () => {
    mockListUserCourses.mockResolvedValue([routedCourse]);
    mockCourseId = "routed";

    const view = await renderScreen();

    await waitFor(() => expect(view.getByText("Ventoux Sample")).toBeTruthy());
    expect(view.getByTestId("course-map")).toBeTruthy();
    // The profile stays. The two answer different questions.
    expect(view.getByTestId("course-profile-chart")).toBeTruthy();
  });

  it("draws no map for a catalog course, which has no route", async () => {
    const view = await renderScreen();

    await waitFor(() => expect(view.getByText("The Crit")).toBeTruthy());
    expect(view.queryByTestId("course-map")).toBeNull();
    expect(view.getByTestId("course-profile-chart")).toBeTruthy();
  });

  it("paints the same stretches the list names", async () => {
    mockListUserCourses.mockResolvedValue([routedCourse]);
    mockCourseId = "routed";

    const view = await renderScreen();

    await waitFor(() => expect(view.getByText("Ventoux Sample")).toBeTruthy());

    // Single-pass, so every derived stretch survives the screen's lap filter.
    const stretches = courseKeyStretches(routedCourse as Course);
    expect(stretches.length).toBeGreaterThan(1);

    for (const stretch of stretches) {
      expect(view.getByText(stretch.name)).toBeTruthy();
      expect(view.getByTestId(`course-map-stretch-${stretch.id}`)).toBeTruthy();
    }
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

```bash
npm test -- app/course/__tests__/course-detail.test.tsx -t "route map"
```

Expected: `draws the route of an imported course` and `paints the same stretches the list names` FAIL with "Unable to find an element with testID: course-map" — the screen renders no map yet. `draws no map for a catalog course` PASSES already; it is the guard that stops the fix from rendering a map unconditionally.

- [ ] **Step 3: Write the minimal implementation**

In `app/course/[id].tsx`, add the import beside the existing `CourseProfileChart` import on line 15:

```tsx
import { CourseMap } from "@/components/course/CourseMap";
import { CourseProfileChart } from "@/components/course/CourseProfileChart";
```

Then replace line 109 with:

```tsx
        {course.route ? (
          <CourseMap
            route={course.route}
            stretches={stretchRows}
            width={320}
            height={160}
          />
        ) : null}
        <CourseProfileChart segments={expandCourse(course)} width={320} height={120} />
```

`stretchRows` is already in scope from line 62. No `distanceM` — there is no rider on this screen, which is what makes the map paint every stretch.

- [ ] **Step 4: Run the tests to verify they pass**

```bash
npm test -- app/course/__tests__/course-detail.test.tsx
```

Expected: PASS, the whole file. The pre-existing key-stretch list and delete tests must still pass.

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

Expected: all pass. `app/__tests__/courseRide-terrain.test.tsx` and `components/course/__tests__/CourseMap.test.tsx` are the ones to watch — they cover the in-ride behaviour Task 1 must have left alone.

- [ ] **Step 6: Commit**

```bash
git add app/course/[id].tsx app/course/__tests__/course-detail.test.tsx
git commit -m "feat(course): show the route map on the course detail screen"
```

---

## Verification

The suite covers the logic, but this feature is a layout, and the layout is the point. Before calling it done, look at it:

1. Build and launch: `npx expo run:ios` — **not** Expo Go. Watch for the worktree Metro port collision: if another checkout is already serving :8081, this build attaches to the wrong branch's JS and the map will look absent. Kill the other bundler or start this one on its own port.
2. Import a GPX (Courses → import), open the imported course, and confirm the map sits above the profile, is not sheared, and shows coloured bands where the list names stretches.
3. Open a catalog course (The Crit) and confirm there is no map, no gap and no empty frame.
4. Start a course ride and confirm the in-ride map still shows only the current and next stretch, and still cycles profile → route → follow on tap.

Step 4 is the one that matters: it is the behaviour Task 1 modified around.

# Course Rides 3/3 — Screens Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put courses in front of the rider — an elevation profile chart, a library and detail screen, the ride HUD, the post-ride summary, and an entry point on Home.

**Architecture:** Screens follow the existing library → detail → ride flow that Workouts already uses, and the HUD is built from the shared ride chrome (`HudCard`, `Tile`, `PowerRing`, `MetricTiles`, `TrainerStatus`, `ConfirmExit`). ERG is excluded structurally rather than by a flag: the HUD releases it on entry and renders no ERG control, so there is no path to it.

**Tech Stack:** TypeScript, React Native 0.83 / Expo 55, expo-router, react-native-svg, `@tanstack/react-query`, Jest via `jest-expo`, `@testing-library/react-native`.

**Design doc:** `docs/superpowers/specs/2026-07-28-course-ride-design.md`

**This is plan 3 of 3.** Plans 1 (`2026-07-28-course-rides-1-model.md`) and 2 (`2026-07-28-course-rides-2-session.md`) must both be complete and merged before starting.

## Global Constraints

- Test command is `npm test`. Run a single file with `npx jest <path> --watchman=false`.
- Typecheck with `npm run typecheck`. It must pass before every commit.
- Path alias `@/` maps to the repo root. Use it in all imports, including tests.
- `gradePct` is a percentage everywhere: `6.5` means 6.5%. Descents are negative.
- **No projected finish time on the HUD.** It jitters badly at low speed on steep pitches; explicitly deferred.
- **No ERG control anywhere on a course screen.** The restriction is structural.
- Match the existing HUD palette and type scale (`constants/hud.ts`, `HUD` and `HUD_MONO`). Do not introduce new colours outside `constants/gradeColors.ts`.
- Commit style: `feat:` / `fix:` / `test:` / `refactor:` / `docs:` prefixes, lowercase subject.

## Prerequisites — the API plans 1 and 2 produced

Every one of these already exists. Do not redefine or re-derive them.

```ts
// @/courses/types
interface CourseSegment { id: string; name: string; distanceM: number; gradePct: number }
interface Course {
  id: string; name: string; description: string;
  archetype: "climb" | "rolling" | "crit" | "flat";
  segments: CourseSegment[]; laps?: number;
}
interface ExpandedSegment {
  segmentId: string; lap: number; name: string;
  startDistanceM: number; distanceM: number; gradePct: number;
}

// @/courses/expand
function expandCourse(course: Course): ExpandedSegment[];

// @/courses/derive
function deriveCourseMetadata(course: Course): {
  totalDistanceM: number; elevationGainM: number; maxGradePct: number;
};
const formatKm: (metres: number) => string;   // "15.0 km"

// @/courses/catalog
function loadCourseCatalog(): Promise<Course[]>;
function findCourse(courses: Course[], id: string): Course | null;
// The four shipped courses: course:rolling-road-race (28.0 km, 348 m),
// course:alpine-climb (15.0 km, 730 m), course:the-crit (19.2 km, 180 m,
// 8 laps), course:flat-time-trial (20.0 km, 80 m).

// @/game/courseTracker
function courseTotalDistanceM(segments: ExpandedSegment[]): number;

// @/game/courseSplits
interface CourseSplit {
  segmentId: string; lap: number; name: string; elapsedSec: number; wattSum: number;
}
function splitAvgWatts(split: CourseSplit): number;

// @/services/courseRecords
interface CourseRecordDelta {
  finishTimeIsPR: boolean;
  previousFinishTimeSec: number | null;
  segmentPRs: string[];   // authored segment ids improved on this ride
}

// @/hooks/useCourseSession
interface CourseSession {
  state: CourseRideState;      // carries `splits` and `segments`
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
  position: CoursePosition | null;   // `.next` is the lookahead
  paused: boolean;
  ended: boolean;
  completed: boolean;
  commitStatus: "pending" | "saving" | "saved" | "error";
  commitError: string | null;
  sampleError: string | null;
  recordDelta: CourseRecordDelta | null;
  pause: () => void;
  resume: () => void;
  end: () => void;
  retryCommit: () => void;
}
function useCourseSession(
  lastTick: SensorTick | null,
  course: Course,
  options?: { onSimGrade?: (gradePct: number) => void },
): CourseSession;

// @/hooks/useTrainer — plan 2 added these three
setSimGrade: (gradePct: number) => Promise<void>;
releaseSim: () => Promise<void>;
simError: string | null;

// @/hooks/useStartRideGate — '/courseRide' is already an allowed RidePathname
```

`CoursePosition.next` is `{ segment: ExpandedSegment; distanceToM: number } | null`.

## File Structure

**Created**

| Path | Responsibility |
|---|---|
| `constants/gradeColors.ts` | Gradient → colour ramp |
| `components/course/CourseProfileChart.tsx` | Elevation profile geometry + SVG |
| `components/course/CourseSummary.tsx` | Post-ride summary |
| `app/courses.tsx` | Library |
| `app/course/[id].tsx` | Detail + Start |
| `app/courseRide.tsx` | HUD |

**Modified**

| Path | Change |
|---|---|
| `app/_layout.tsx` | Register `courses`, `course/[id]`, `courseRide` |
| `app/(tabs)/index.tsx` | Courses entry on Home |

## Definition of Done

`npm test`, `npm run typecheck` and `npm run lint` all pass, and the manual
device checklist in the final task has been run on a real trainer. That
checklist is the only coverage the physics, the BLE writes and the feel get —
do not skip it.

---

## Task 1: Course profile chart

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

## Task 2: Course library and detail screens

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

## Task 3: Course summary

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

## Task 4: Course ride HUD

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

## Task 5: Home entry and full-suite verification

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

- **The HUD must never render an ERG control.** ERG exclusion is structural,
  not a toggle — `releaseErg()` on entry plus the absence of any control is the
  whole mechanism. Adding an ERG affordance "for consistency with the workout
  HUD" breaks the feature's core promise.
- **No projected finish time.** Explicitly deferred: it jitters badly at low
  speed on steep pitches and would need smoothing to be worth showing.
- **The summary stars by `segmentId`, so every lap of a record-setting segment
  gets a star.** That is intentional — the record is the segment's, not one
  lap's. Do not try to attribute the star to the single fastest lap.
- **The manual device checklist in the final task is not optional.** The
  physics, the BLE writes and the feel have no automated coverage; that
  checklist is the only thing standing behind them.

If 8% gradients ride badly on real hardware, report it rather than scaling the
grade. The trainer-difficulty setting was deferred deliberately, and if it is
ever added it must scale only the value written to the trainer, never the value
the physics model uses — otherwise finish times stop being comparable.

This is the last of the three plans. Once the checklist passes, the feature is
complete.


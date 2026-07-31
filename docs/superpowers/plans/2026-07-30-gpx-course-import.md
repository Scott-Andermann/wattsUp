# GPX Course Import Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A rider picks a `.gpx` file from their device and gets a saved, rideable course out of it.

**Architecture:** A pure pipeline under `courses/gpx/` turns GPX text into a `Course` — parse trackpoints, resample to fixed 100 m stretches with clamped average grades, merge adjacent stretches of similar grade into named segments. A new Firestore collection `users/{uid}/courses` stores the result, and a `useCourseLibrary` hook merges catalog and user courses so every existing course screen sees both. Nothing downstream of the `Course` model changes.

**Tech Stack:** TypeScript, React Native / Expo SDK 55, expo-router, `@react-native-firebase/firestore`, `@tanstack/react-query`, `fast-xml-parser`, `expo-document-picker`, `expo-file-system`, Jest (`jest-expo`) + `@testing-library/react-native`.

**Design spec:** `docs/superpowers/specs/2026-07-30-gpx-course-import-design.md`

## Global Constraints

- **TDD, no exceptions.** Every task writes the failing test first, watches it fail, then implements. Per `CLAUDE.md`.
- **Never claim a change works without running `npm test` and `npm run typecheck`.**
- **Layering** (`CLAUDE.md`): `courses/` holds pure domain logic — no React, no I/O. `services/` holds side effects. `hooks/` binds them. `app/` is wiring only.
- **Grade caps:** `MAX_AUTHORED_GRADE_PCT = 8` (catalog courses), `MAX_IMPORTED_GRADE_PCT = 15` (user courses). Both live in `courses/catalog.ts`.
- **Sampling constants:** `SAMPLE_LENGTH_M = 100`, `MIN_TRAILING_SAMPLE_M = 50`, `MERGE_TOLERANCE_PCT = 1.5`.
- **Segment naming:** Climb (≥ 3%), Rise (≥ 0.5%), Flat (−0.5% … 0.5%), Descent (≤ −0.5%), numbered within their own kind starting at 1.
- **Archetype thresholds:** elevation gain per km ≥ 25 → `climb`, ≥ 10 → `rolling`, else `flat`. Never infer `crit`.
- **Rider-facing parse errors, verbatim:** `"This file has no track data."`, `"This GPX has no elevation data."`, `"This route is too short to ride."`
- **Firestore rejects `undefined`.** Only write optional fields when they are set — the pattern `saveUserWorkout` already uses (`services/workouts.ts:82-99`).
- **Commit style:** conventional commits, one logical change each.
- **Native rebuild:** `expo-document-picker` and `expo-file-system` are native modules. After Task 1, `npx expo run:ios` is required before the import screen works on device. `fast-xml-parser` is pure JS. **Never suggest Expo Go.**

---

## File Structure

**Created:**

| File | Responsibility |
|---|---|
| `courses/gpx/geo.ts` | `TrackPoint`, haversine, cumulative distance |
| `courses/gpx/parse.ts` | GPX text → `ParsedGpx` (name, description, points), with rider-facing rejections |
| `courses/gpx/sample.ts` | points → fixed 100 m `GradeSample[]`, grades clamped |
| `courses/gpx/merge.ts` | samples → named `CourseSegment[]` |
| `courses/gpx/import.ts` | the one entry point: GPX text + filename → `{ course, notices }` |
| `services/courses.ts` | Firestore CRUD on `users/{uid}/courses` |
| `hooks/useCourseLibrary.ts` | merged catalog + user course queries |
| `app/course/import.tsx` | pick, preview, save |

**Modified:**

| File | Change |
|---|---|
| `utilities/types.ts` | `Course` gains `source: "catalog" \| "user"` |
| `courses/catalog.ts` | stamp `source: "catalog"`; source-aware `validateCourse`; add `MAX_IMPORTED_GRADE_PCT` |
| `app/courses.tsx` | use `useCourseLibrary`; add Import button |
| `app/course/[id].tsx` | use `useCourse`; add Delete for user courses |
| `app/courseRide.tsx` | use `useCourse` |
| 7 test files with `Course` literals | add `source: "catalog"` |

---

### Task 1: Dependencies, `Course.source`, and the source-aware grade cap

**Files:**
- Modify: `package.json` (via `npx expo install`)
- Modify: `utilities/types.ts:245-252`
- Modify: `courses/catalog.ts:1-62`
- Test: `courses/__tests__/catalog.test.ts` (extend)
- Modify (add `source: "catalog"` to `Course` literals):
  - `game/__tests__/courseTracker.test.ts:5`
  - `game/__tests__/courseCommit.test.ts:14`
  - `game/__tests__/courseReducer.test.ts:10`
  - `game/__tests__/courseSplits.test.ts:5`
  - `components/course/__tests__/CourseProfileChart.test.tsx:14`
  - `hooks/__tests__/useCourseSession.test.ts:39`
  - `courses/__tests__/derive.test.ts:4`
  - `courses/__tests__/expand.test.ts:4`

**Interfaces:**
- Produces:
  - `Course.source: "catalog" | "user"` (required field)
  - `MAX_IMPORTED_GRADE_PCT = 15` exported from `courses/catalog.ts`
  - `validateCourse(course: Course): { ok: boolean; errors: string[] }` — unchanged signature, now reads `course.source` to pick the cap

- [ ] **Step 1: Install dependencies**

```bash
npx expo install fast-xml-parser expo-document-picker expo-file-system
```

- [ ] **Step 2: Write the failing test**

Append to `courses/__tests__/catalog.test.ts`, inside the existing `describe("validateCourse", ...)` block:

```ts
  it("allows an imported course up to the 15% cap", () => {
    const imported = {
      ...normalizeAuthoredCourse(authored),
      source: "user" as const,
      segments: [
        { id: "s0", name: "Climb 1", distanceM: 1000, gradePct: 12 },
      ],
    };

    expect(validateCourse(imported).ok).toBe(true);
  });

  it("rejects an imported course over the 15% cap", () => {
    const imported = {
      ...normalizeAuthoredCourse(authored),
      source: "user" as const,
      segments: [
        { id: "s0", name: "Climb 1", distanceM: 1000, gradePct: 16 },
      ],
    };

    const { ok, errors } = validateCourse(imported);

    expect(ok).toBe(false);
    expect(errors[0]).toContain("15%");
  });

  it("still holds catalog courses to the 8% cap", () => {
    const steep = {
      ...normalizeAuthoredCourse(authored),
      segments: [{ id: "s0", name: "Up", distanceM: 1000, gradePct: 12 }],
    };

    expect(steep.source).toBe("catalog");
    expect(validateCourse(steep).ok).toBe(false);
  });
```

Add `MAX_IMPORTED_GRADE_PCT` to the import list at the top of the file.

- [ ] **Step 3: Run test to verify it fails**

Run: `npx jest courses/__tests__/catalog.test.ts`
Expected: FAIL — `MAX_IMPORTED_GRADE_PCT` is not exported, and the 12% imported course is rejected.

- [ ] **Step 4: Add `source` to `Course`**

In `utilities/types.ts`, in the `Course` interface (around line 245):

```ts
export interface Course {
  id: string;
  name: string;
  description: string;
  archetype: CourseArchetype;
  /** Where the course came from. Imported GPX courses are `"user"`. */
  source: "catalog" | "user";
  segments: CourseSegment[];
  /** The segment list repeats this many times. Absent means one pass. */
  laps?: number;
}
```

- [ ] **Step 5: Make the cap source-aware**

In `courses/catalog.ts`, add below `MAX_AUTHORED_GRADE_PCT`:

```ts
/**
 * The steepest gradient an imported GPX course may hold.
 *
 * Higher than the authored cap because real terrain is steeper than anything
 * worth hand-authoring: a 100 m stretch of a real climb reaches 12-15%
 * routinely. Anything above this in the source file is elevation noise on a
 * single trackpoint rather than road, and is clamped at sample time.
 */
export const MAX_IMPORTED_GRADE_PCT = 15;

const gradeCapFor = (source: Course["source"]): number =>
  source === "user" ? MAX_IMPORTED_GRADE_PCT : MAX_AUTHORED_GRADE_PCT;
```

Stamp the source in `normalizeAuthoredCourse` — add `source: "catalog",` to the returned object, after `archetype`.

In `validateCourse`, replace the gradient check:

```ts
  const cap = gradeCapFor(course.source);

  const seen = new Set<string>();
  for (const segment of course.segments) {
    if (segment.distanceM <= 0) {
      errors.push(`segment "${segment.name}" has no length`);
    }
    if (Math.abs(segment.gradePct) > cap) {
      errors.push(`segment "${segment.name}" exceeds the ${cap}% gradient cap`);
    }
    if (seen.has(segment.id)) {
      errors.push(`duplicate segment id "${segment.id}"`);
    }
    seen.add(segment.id);
  }
```

- [ ] **Step 6: Fix the `Course` literals in existing tests**

Add `source: "catalog",` to each `Course` literal listed in **Files** above. Each is a one-line addition.

- [ ] **Step 7: Run the full suite and typecheck**

```bash
npm test && npm run typecheck
```

Expected: PASS, no type errors.

- [ ] **Step 8: Commit**

```bash
git add package.json package-lock.json utilities/types.ts courses/ game/__tests__ components/course/__tests__ hooks/__tests__
git commit -m "feat: add Course.source and a source-aware grade cap"
```

---

### Task 2: Parse GPX text into trackpoints

**Files:**
- Create: `courses/gpx/geo.ts`
- Create: `courses/gpx/parse.ts`
- Test: `courses/gpx/__tests__/geo.test.ts`
- Test: `courses/gpx/__tests__/parse.test.ts`

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces:
  - `interface TrackPoint { lat: number; lon: number; eleM: number }`
  - `haversineM(a: TrackPoint, b: TrackPoint): number`
  - `cumulativeDistanceM(points: TrackPoint[]): number[]` — length equals `points.length`, first element `0`
  - `interface ParsedGpx { name: string | null; description: string; points: TrackPoint[] }`
  - `parseGpx(gpxText: string): ParsedGpx`
  - `class GpxParseError extends Error`
  - `MIN_ROUTE_DISTANCE_M = 500`

- [ ] **Step 1: Write the failing geo test**

Create `courses/gpx/__tests__/geo.test.ts`:

```ts
import { cumulativeDistanceM, haversineM } from "@/courses/gpx/geo";

describe("haversineM", () => {
  it("measures one degree of latitude at about 111 km", () => {
    const metres = haversineM(
      { lat: 0, lon: 0, eleM: 0 },
      { lat: 1, lon: 0, eleM: 0 },
    );

    expect(metres).toBeCloseTo(111194.9, 0);
  });

  it("is zero between a point and itself", () => {
    const p = { lat: 45.1234, lon: 7.5678, eleM: 900 };

    expect(haversineM(p, p)).toBe(0);
  });
});

describe("cumulativeDistanceM", () => {
  it("starts at zero and accumulates", () => {
    const cum = cumulativeDistanceM([
      { lat: 0, lon: 0, eleM: 0 },
      { lat: 0.001, lon: 0, eleM: 0 },
      { lat: 0.002, lon: 0, eleM: 0 },
    ]);

    expect(cum).toHaveLength(3);
    expect(cum[0]).toBe(0);
    expect(cum[1]).toBeCloseTo(111.19, 1);
    expect(cum[2]).toBeCloseTo(222.39, 1);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx jest courses/gpx/__tests__/geo.test.ts`
Expected: FAIL — cannot find module `@/courses/gpx/geo`.

- [ ] **Step 3: Implement `geo.ts`**

Create `courses/gpx/geo.ts`:

```ts
/**
 * Distance on the sphere. Pure — the GPX pipeline never touches I/O.
 *
 * Horizontal distance only. Distance along the slope is longer, but at the
 * gradients this app rides the difference is well under a percent, and
 * `courses/derive.ts` already treats `distanceM` as horizontal run.
 */

/** One point off a GPX track. */
export interface TrackPoint {
  lat: number;
  lon: number;
  eleM: number;
}

/** IUGG mean Earth radius. */
const EARTH_RADIUS_M = 6371008.8;

const toRadians = (degrees: number): number => (degrees * Math.PI) / 180;

export function haversineM(a: TrackPoint, b: TrackPoint): number {
  const dLat = toRadians(b.lat - a.lat);
  const dLon = toRadians(b.lon - a.lon);
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);

  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;

  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

/** Distance from the start at every point. Same length as `points`. */
export function cumulativeDistanceM(points: TrackPoint[]): number[] {
  const cumulative: number[] = [0];

  for (let i = 1; i < points.length; i++) {
    cumulative.push(cumulative[i - 1] + haversineM(points[i - 1], points[i]));
  }

  return cumulative;
}
```

- [ ] **Step 4: Run the geo test**

Run: `npx jest courses/gpx/__tests__/geo.test.ts`
Expected: PASS.

- [ ] **Step 5: Write the failing parse test**

Create `courses/gpx/__tests__/parse.test.ts`:

```ts
import { GpxParseError, parseGpx } from "@/courses/gpx/parse";

/** ~222 m between consecutive latitudes, so the fixture clears the 500 m floor. */
const trkpt = (lat: number, ele: number) =>
  `<trkpt lat="${lat}" lon="7.0"><ele>${ele}</ele></trkpt>`;

const gpxWith = (body: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1">${body}</gpx>`;

const validGpx = gpxWith(`
  <trk>
    <name>Test Climb</name>
    <desc>A test route</desc>
    <trkseg>
      ${trkpt(45.0, 1000)}
      ${trkpt(45.002, 1010)}
      ${trkpt(45.004, 1030)}
      ${trkpt(45.006, 1035)}
    </trkseg>
  </trk>`);

describe("parseGpx", () => {
  it("reads the track name, description and points", () => {
    const parsed = parseGpx(validGpx);

    expect(parsed.name).toBe("Test Climb");
    expect(parsed.description).toBe("A test route");
    expect(parsed.points).toHaveLength(4);
    expect(parsed.points[0]).toEqual({ lat: 45.0, lon: 7.0, eleM: 1000 });
  });

  it("reads points across multiple track segments", () => {
    const parsed = parseGpx(
      gpxWith(`
        <trk><trkseg>${trkpt(45.0, 1000)}${trkpt(45.002, 1010)}</trkseg>
             <trkseg>${trkpt(45.004, 1030)}${trkpt(45.006, 1035)}</trkseg></trk>`),
    );

    expect(parsed.points).toHaveLength(4);
  });

  it("strips namespace prefixes", () => {
    const namespaced = `<?xml version="1.0"?>
<gpx:gpx xmlns:gpx="http://www.topografix.com/GPX/1/1"><gpx:trk><gpx:trkseg>
  <gpx:trkpt lat="45.0" lon="7.0"><gpx:ele>1000</gpx:ele></gpx:trkpt>
  <gpx:trkpt lat="45.002" lon="7.0"><gpx:ele>1010</gpx:ele></gpx:trkpt>
  <gpx:trkpt lat="45.004" lon="7.0"><gpx:ele>1030</gpx:ele></gpx:trkpt>
  <gpx:trkpt lat="45.006" lon="7.0"><gpx:ele>1035</gpx:ele></gpx:trkpt>
</gpx:trkseg></gpx:trk></gpx:gpx>`;

    expect(parseGpx(namespaced).points).toHaveLength(4);
  });

  it("reads attributes in either order", () => {
    const reversed = gpxWith(`
      <trk><trkseg>
        <trkpt lon="7.0" lat="45.0"><ele>1000</ele></trkpt>
        <trkpt lon="7.0" lat="45.002"><ele>1010</ele></trkpt>
        <trkpt lon="7.0" lat="45.004"><ele>1030</ele></trkpt>
        <trkpt lon="7.0" lat="45.006"><ele>1035</ele></trkpt>
      </trkseg></trk>`);

    expect(parseGpx(reversed).points[0].lat).toBe(45.0);
  });

  it("falls back to route points when there is no track", () => {
    const routeOnly = gpxWith(`
      <rte>
        <rtept lat="45.0" lon="7.0"><ele>1000</ele></rtept>
        <rtept lat="45.002" lon="7.0"><ele>1010</ele></rtept>
        <rtept lat="45.004" lon="7.0"><ele>1030</ele></rtept>
        <rtept lat="45.006" lon="7.0"><ele>1035</ele></rtept>
      </rte>`);

    expect(parseGpx(routeOnly).points).toHaveLength(4);
  });

  it("has no name when the track does not name itself", () => {
    const unnamed = gpxWith(`
      <trk><trkseg>
        ${trkpt(45.0, 1000)}${trkpt(45.002, 1010)}
        ${trkpt(45.004, 1030)}${trkpt(45.006, 1035)}
      </trkseg></trk>`);

    const parsed = parseGpx(unnamed);

    expect(parsed.name).toBeNull();
    expect(parsed.description).toBe("");
  });

  it("rejects a file with no track data", () => {
    expect(() => parseGpx(gpxWith("<trk><trkseg></trkseg></trk>"))).toThrow(
      new GpxParseError("This file has no track data."),
    );
  });

  it("rejects a single point as no track data", () => {
    expect(() =>
      parseGpx(gpxWith(`<trk><trkseg>${trkpt(45.0, 1000)}</trkseg></trk>`)),
    ).toThrow("This file has no track data.");
  });

  it("rejects something that is not a GPX file at all", () => {
    expect(() => parseGpx("not xml at all")).toThrow(
      "This file has no track data.",
    );
  });

  it("rejects a track with no elevation", () => {
    const flat = gpxWith(`
      <trk><trkseg>
        <trkpt lat="45.0" lon="7.0" />
        <trkpt lat="45.002" lon="7.0" />
        <trkpt lat="45.004" lon="7.0" />
        <trkpt lat="45.006" lon="7.0" />
      </trkseg></trk>`);

    expect(() => parseGpx(flat)).toThrow("This GPX has no elevation data.");
  });

  it("rejects a track where only some points carry elevation", () => {
    const partial = gpxWith(`
      <trk><trkseg>
        ${trkpt(45.0, 1000)}
        <trkpt lat="45.002" lon="7.0" />
        ${trkpt(45.004, 1030)}
        ${trkpt(45.006, 1035)}
      </trkseg></trk>`);

    expect(() => parseGpx(partial)).toThrow("This GPX has no elevation data.");
  });

  it("rejects a route shorter than 500 m", () => {
    const short = gpxWith(`
      <trk><trkseg>
        ${trkpt(45.0, 1000)}
        ${trkpt(45.0005, 1005)}
      </trkseg></trk>`);

    expect(() => parseGpx(short)).toThrow("This route is too short to ride.");
  });
});
```

- [ ] **Step 6: Run it to verify it fails**

Run: `npx jest courses/gpx/__tests__/parse.test.ts`
Expected: FAIL — cannot find module `@/courses/gpx/parse`.

- [ ] **Step 7: Implement `parse.ts`**

Create `courses/gpx/parse.ts`:

```ts
import { XMLParser } from "fast-xml-parser";

import { cumulativeDistanceM, type TrackPoint } from "@/courses/gpx/geo";

/**
 * A GPX file the rider chose that cannot become a course. The message is
 * rider-facing and rendered verbatim by the import screen.
 */
export class GpxParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GpxParseError";
  }
}

/** Shorter than this and there is no ride in it. */
export const MIN_ROUTE_DISTANCE_M = 500;

export interface ParsedGpx {
  name: string | null;
  description: string;
  points: TrackPoint[];
}

/**
 * `removeNSPrefix` is what makes `gpx:trkpt` and `trkpt` the same tag — Garmin
 * and Strava both emit namespaced GPX. `isArray` pins the shape of every
 * repeatable element so a single-segment file and a multi-segment file are
 * read by the same code rather than one of them arriving as a bare object.
 */
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  removeNSPrefix: true,
  isArray: (name) =>
    ["trk", "trkseg", "trkpt", "rte", "rtept"].includes(name),
});

const NO_TRACK = "This file has no track data.";
const NO_ELEVATION = "This GPX has no elevation data.";
const TOO_SHORT = "This route is too short to ride.";

/** GPX may hold the elevation as a number or as text; both mean metres. */
const elevationOf = (raw: unknown): number => {
  if (raw === undefined || raw === null || raw === "") {
    throw new GpxParseError(NO_ELEVATION);
  }

  const eleM = Number(raw);
  if (!Number.isFinite(eleM)) throw new GpxParseError(NO_ELEVATION);

  return eleM;
};

const toTrackPoint = (raw: Record<string, unknown>): TrackPoint => {
  const lat = Number(raw["@_lat"]);
  const lon = Number(raw["@_lon"]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    throw new GpxParseError(NO_TRACK);
  }

  return { lat, lon, eleM: elevationOf(raw.ele) };
};

const firstString = (raw: unknown): string | null => {
  if (typeof raw === "string" && raw.trim() !== "") return raw.trim();
  if (typeof raw === "number") return String(raw);
  return null;
};

export function parseGpx(gpxText: string): ParsedGpx {
  let document: any;
  try {
    document = parser.parse(gpxText);
  } catch {
    throw new GpxParseError(NO_TRACK);
  }

  const gpx = document?.gpx;
  if (!gpx) throw new GpxParseError(NO_TRACK);

  const tracks: any[] = gpx.trk ?? [];
  const points: TrackPoint[] = [];

  for (const track of tracks) {
    for (const segment of track.trkseg ?? []) {
      for (const raw of segment.trkpt ?? []) points.push(toTrackPoint(raw));
    }
  }

  // A route-only file — a planned course that was never ridden — carries the
  // same lat/lon/ele under different tags.
  let name = firstString(tracks[0]?.name);
  let description = firstString(tracks[0]?.desc) ?? "";

  if (points.length === 0) {
    for (const route of gpx.rte ?? []) {
      for (const raw of route.rtept ?? []) points.push(toTrackPoint(raw));
    }
    name = firstString(gpx.rte?.[0]?.name);
    description = firstString(gpx.rte?.[0]?.desc) ?? "";
  }

  if (points.length < 2) throw new GpxParseError(NO_TRACK);

  const cumulative = cumulativeDistanceM(points);
  if (cumulative[cumulative.length - 1] < MIN_ROUTE_DISTANCE_M) {
    throw new GpxParseError(TOO_SHORT);
  }

  return { name, description, points };
}
```

- [ ] **Step 8: Run the parse test**

Run: `npx jest courses/gpx/__tests__/parse.test.ts`
Expected: PASS.

- [ ] **Step 9: Run the full suite and typecheck**

```bash
npm test && npm run typecheck
```

Expected: PASS, no type errors.

- [ ] **Step 10: Commit**

```bash
git add courses/gpx
git commit -m "feat: parse GPX text into trackpoints"
```

---

### Task 3: Resample the track into 100 m grade samples

**Files:**
- Create: `courses/gpx/sample.ts`
- Test: `courses/gpx/__tests__/sample.test.ts`

**Interfaces:**
- Consumes: `TrackPoint`, `cumulativeDistanceM` from `@/courses/gpx/geo`; `MAX_IMPORTED_GRADE_PCT` from `@/courses/catalog`.
- Produces:
  - `interface GradeSample { distanceM: number; gradePct: number; clamped: boolean }`
  - `sampleGrades(points: TrackPoint[]): GradeSample[]`
  - `SAMPLE_LENGTH_M = 100`, `MIN_TRAILING_SAMPLE_M = 50`

- [ ] **Step 1: Write the failing test**

Create `courses/gpx/__tests__/sample.test.ts`:

```ts
import type { TrackPoint } from "@/courses/gpx/geo";
import { sampleGrades } from "@/courses/gpx/sample";

/**
 * A ladder of points due north of each other, spaced so the total distance is
 * a known round number. One degree of latitude is ~111194.9 m, so 100 m is
 * 100 / 111194.9 degrees.
 */
const DEG_PER_M = 1 / 111194.9;

const ladder = (elevations: number[], spacingM: number): TrackPoint[] =>
  elevations.map((eleM, index) => ({
    lat: 45 + index * spacingM * DEG_PER_M,
    lon: 7,
    eleM,
  }));

describe("sampleGrades", () => {
  it("cuts a route into 100 m samples", () => {
    // Six points 100 m apart: 500 m of route.
    const samples = sampleGrades(ladder([0, 0, 0, 0, 0, 0], 100));

    expect(samples).toHaveLength(5);
    samples.forEach((sample) => expect(sample.distanceM).toBeCloseTo(100, 1));
  });

  it("computes grade as rise over run", () => {
    // Each 100 m gains 5 m: a 5% grade.
    const samples = sampleGrades(ladder([0, 5, 10, 15, 20, 25], 100));

    samples.forEach((sample) => expect(sample.gradePct).toBeCloseTo(5, 3));
  });

  it("interpolates elevation between trackpoints", () => {
    // Points 200 m apart, so every sample boundary lands mid-point.
    const samples = sampleGrades(ladder([0, 20, 40], 200));

    expect(samples).toHaveLength(4);
    samples.forEach((sample) => expect(sample.gradePct).toBeCloseTo(10, 3));
  });

  it("gives a trailing remainder of 50 m or more its own sample", () => {
    // 450 m of route: four 100 m samples and one 50 m sample.
    const samples = sampleGrades(ladder([0, 0, 0, 0, 0], 112.5));

    expect(samples).toHaveLength(5);
    expect(samples[4].distanceM).toBeCloseTo(50, 1);
  });

  it("folds a trailing remainder under 50 m into the sample before it", () => {
    // 430 m of route: three 100 m samples and one 130 m sample.
    const samples = sampleGrades(ladder([0, 0, 0, 0, 0], 107.5));

    expect(samples).toHaveLength(4);
    expect(samples[3].distanceM).toBeCloseTo(130, 1);
  });

  it("clamps a grade steeper than 15% and flags it", () => {
    // Each 100 m gains 25 m: a 25% grade, well past the cap.
    const samples = sampleGrades(ladder([0, 25, 50], 100));

    expect(samples[0].gradePct).toBe(15);
    expect(samples[0].clamped).toBe(true);
  });

  it("clamps a descent steeper than -15%", () => {
    const samples = sampleGrades(ladder([50, 25, 0], 100));

    expect(samples[0].gradePct).toBe(-15);
    expect(samples[0].clamped).toBe(true);
  });

  it("leaves a grade inside the cap alone", () => {
    const samples = sampleGrades(ladder([0, 12, 24], 100));

    expect(samples[0].gradePct).toBeCloseTo(12, 3);
    expect(samples[0].clamped).toBe(false);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx jest courses/gpx/__tests__/sample.test.ts`
Expected: FAIL — cannot find module `@/courses/gpx/sample`.

- [ ] **Step 3: Implement `sample.ts`**

Create `courses/gpx/sample.ts`:

```ts
import { MAX_IMPORTED_GRADE_PCT } from "@/courses/catalog";
import { cumulativeDistanceM, type TrackPoint } from "@/courses/gpx/geo";

/**
 * The resolution at which grade is measured. Not the resolution at which the
 * course is stored — `merge.ts` collapses these into rideable segments.
 */
export const SAMPLE_LENGTH_M = 100;

/** A shorter leftover than this is absorbed rather than left as a stub. */
export const MIN_TRAILING_SAMPLE_M = 50;

export interface GradeSample {
  distanceM: number;
  gradePct: number;
  /** True when the raw grade was steeper than the cap and had to be pulled in. */
  clamped: boolean;
}

/**
 * Resample a track onto a fixed 100 m grid.
 *
 * Clamping happens here, per sample, rather than after the merge: one noisy
 * trackpoint spiking to 30% should not drag the average of a whole merged
 * segment steep.
 */
export function sampleGrades(points: TrackPoint[]): GradeSample[] {
  const cumulative = cumulativeDistanceM(points);
  const totalM = cumulative[cumulative.length - 1];

  const boundaries: number[] = [];
  for (let d = 0; d < totalM; d += SAMPLE_LENGTH_M) boundaries.push(d);
  boundaries.push(totalM);

  if (boundaries.length >= 3) {
    const remainderM = totalM - boundaries[boundaries.length - 2];
    if (remainderM < MIN_TRAILING_SAMPLE_M) {
      boundaries.splice(boundaries.length - 2, 1);
    }
  }

  // The cursor only ever moves forward, because boundaries only ever increase.
  let cursor = 0;
  const elevationAt = (distanceM: number): number => {
    while (cursor < points.length - 2 && cumulative[cursor + 1] < distanceM) {
      cursor++;
    }

    const spanM = cumulative[cursor + 1] - cumulative[cursor];
    if (spanM <= 0) return points[cursor].eleM;

    const fraction = (distanceM - cumulative[cursor]) / spanM;
    return (
      points[cursor].eleM +
      fraction * (points[cursor + 1].eleM - points[cursor].eleM)
    );
  };

  const samples: GradeSample[] = [];
  let startEleM = elevationAt(boundaries[0]);

  for (let i = 1; i < boundaries.length; i++) {
    const distanceM = boundaries[i] - boundaries[i - 1];
    const endEleM = elevationAt(boundaries[i]);
    const rawPct = ((endEleM - startEleM) / distanceM) * 100;
    const clamped = Math.abs(rawPct) > MAX_IMPORTED_GRADE_PCT;

    samples.push({
      distanceM,
      gradePct: clamped
        ? Math.sign(rawPct) * MAX_IMPORTED_GRADE_PCT
        : rawPct,
      clamped,
    });

    startEleM = endEleM;
  }

  return samples;
}
```

- [ ] **Step 4: Run the test**

Run: `npx jest courses/gpx/__tests__/sample.test.ts`
Expected: PASS.

- [ ] **Step 5: Run the full suite and typecheck**

```bash
npm test && npm run typecheck
```

Expected: PASS, no type errors.

- [ ] **Step 6: Commit**

```bash
git add courses/gpx
git commit -m "feat: resample GPX tracks into 100 m grade samples"
```

---

### Task 4: Merge samples into named segments

**Files:**
- Create: `courses/gpx/merge.ts`
- Test: `courses/gpx/__tests__/merge.test.ts`

**Interfaces:**
- Consumes: `GradeSample` from `@/courses/gpx/sample`; `CourseSegment` from `@/utilities/types`.
- Produces:
  - `mergeSamples(samples: GradeSample[]): CourseSegment[]` — ids are `s0, s1, …`, grades rounded to one decimal
  - `MERGE_TOLERANCE_PCT = 1.5`

- [ ] **Step 1: Write the failing test**

Create `courses/gpx/__tests__/merge.test.ts`:

```ts
import type { GradeSample } from "@/courses/gpx/sample";
import { mergeSamples } from "@/courses/gpx/merge";

const sample = (gradePct: number, distanceM = 100): GradeSample => ({
  distanceM,
  gradePct,
  clamped: false,
});

describe("mergeSamples", () => {
  it("collapses a steady run into one segment", () => {
    const segments = mergeSamples([
      sample(5),
      sample(5),
      sample(5),
      sample(5),
    ]);

    expect(segments).toHaveLength(1);
    expect(segments[0].distanceM).toBe(400);
    expect(segments[0].gradePct).toBe(5);
  });

  it("keeps samples together while they stay inside the tolerance", () => {
    // Every sample is within 1.5% of the running average.
    const segments = mergeSamples([sample(5), sample(6), sample(6.4)]);

    expect(segments).toHaveLength(1);
  });

  it("starts a new segment when a sample breaks the tolerance", () => {
    const segments = mergeSamples([sample(1), sample(1), sample(8)]);

    expect(segments).toHaveLength(2);
    expect(segments[0].distanceM).toBe(200);
    expect(segments[1].distanceM).toBe(100);
    expect(segments[1].gradePct).toBe(8);
  });

  it("averages a segment's grade weighted by distance", () => {
    // 300 m at 6% then 100 m at 5%: (6*300 + 5*100) / 400 = 5.75 -> 5.8
    const segments = mergeSamples([
      sample(6, 300),
      sample(5, 100),
    ]);

    expect(segments).toHaveLength(1);
    expect(segments[0].gradePct).toBe(5.8);
  });

  it("gives every segment a stable id in order", () => {
    const segments = mergeSamples([sample(0), sample(8), sample(0)]);

    expect(segments.map((s) => s.id)).toEqual(["s0", "s1", "s2"]);
  });

  it("names segments by terrain and numbers each kind separately", () => {
    const segments = mergeSamples([
      sample(6), // Climb 1
      sample(0), // Flat 1
      sample(7), // Climb 2
      sample(-4), // Descent 1
      sample(1), // Rise 1
    ]);

    expect(segments.map((s) => s.name)).toEqual([
      "Climb 1",
      "Flat 1",
      "Climb 2",
      "Descent 1",
      "Rise 1",
    ]);
  });

  it("returns nothing for no samples", () => {
    expect(mergeSamples([])).toEqual([]);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx jest courses/gpx/__tests__/merge.test.ts`
Expected: FAIL — cannot find module `@/courses/gpx/merge`.

- [ ] **Step 3: Implement `merge.ts`**

Create `courses/gpx/merge.ts`:

```ts
import type { GradeSample } from "@/courses/gpx/sample";
import type { CourseSegment } from "@/utilities/types";

/**
 * How far a sample's grade may sit from the run it is joining.
 *
 * The number to tune after riding a real import. Too tight and a steady climb
 * shatters into dozens of near-identical segments; too loose and a descent
 * gets averaged into the climb before it.
 */
export const MERGE_TOLERANCE_PCT = 1.5;

type SegmentKind = "Climb" | "Rise" | "Flat" | "Descent";

const kindFor = (gradePct: number): SegmentKind => {
  if (gradePct >= 3) return "Climb";
  if (gradePct >= 0.5) return "Rise";
  if (gradePct > -0.5) return "Flat";
  return "Descent";
};

interface Run {
  distanceM: number;
  /** Sum of grade * distance, so the average stays distance-weighted. */
  weighted: number;
}

const gradeOf = (run: Run): number => run.weighted / run.distanceM;

const extend = (run: Run, sample: GradeSample): Run => ({
  distanceM: run.distanceM + sample.distanceM,
  weighted: run.weighted + sample.gradePct * sample.distanceM,
});

const runFrom = (sample: GradeSample): Run => ({
  distanceM: sample.distanceM,
  weighted: sample.gradePct * sample.distanceM,
});

/**
 * Collapse 100 m samples into the segments a course is actually stored as.
 *
 * A segment's grade is the distance-weighted average of its samples, so the
 * merged profile climbs exactly as much as the sampled one did — rounding to
 * one decimal, which is the resolution every screen displays anyway.
 */
export function mergeSamples(samples: GradeSample[]): CourseSegment[] {
  if (samples.length === 0) return [];

  const runs: Run[] = [];
  let current = runFrom(samples[0]);

  for (let i = 1; i < samples.length; i++) {
    const sample = samples[i];

    if (Math.abs(sample.gradePct - gradeOf(current)) <= MERGE_TOLERANCE_PCT) {
      current = extend(current, sample);
    } else {
      runs.push(current);
      current = runFrom(sample);
    }
  }
  runs.push(current);

  const counts: Record<SegmentKind, number> = {
    Climb: 0,
    Rise: 0,
    Flat: 0,
    Descent: 0,
  };

  return runs.map((run, index) => {
    const gradePct = Math.round(gradeOf(run) * 10) / 10;
    const kind = kindFor(gradePct);
    counts[kind] += 1;

    return {
      id: `s${index}`,
      name: `${kind} ${counts[kind]}`,
      distanceM: run.distanceM,
      gradePct,
    };
  });
}
```

- [ ] **Step 4: Run the test**

Run: `npx jest courses/gpx/__tests__/merge.test.ts`
Expected: PASS.

- [ ] **Step 5: Run the full suite and typecheck**

```bash
npm test && npm run typecheck
```

Expected: PASS, no type errors.

- [ ] **Step 6: Commit**

```bash
git add courses/gpx
git commit -m "feat: merge grade samples into named course segments"
```

---

### Task 5: Assemble the imported course

**Files:**
- Create: `courses/gpx/import.ts`
- Test: `courses/gpx/__tests__/import.test.ts`

**Interfaces:**
- Consumes: `parseGpx`, `GpxParseError` from `@/courses/gpx/parse`; `sampleGrades` from `@/courses/gpx/sample`; `mergeSamples` from `@/courses/gpx/merge`; `MAX_IMPORTED_GRADE_PCT` from `@/courses/catalog`.
- Produces:
  - `interface GpxImportResult { course: Course; notices: string[] }`
  - `importGpx(gpxText: string, fileName: string): GpxImportResult` — `course.id` is `""` until Firestore assigns one, `course.source` is `"user"`, `course.laps` is absent

- [ ] **Step 1: Write the failing test**

Create `courses/gpx/__tests__/import.test.ts`:

```ts
import { importGpx } from "@/courses/gpx/import";

const DEG_PER_M = 1 / 111194.9;

/** Build a GPX whose points sit `spacingM` apart, climbing per `elevations`. */
const gpxFixture = (
  elevations: number[],
  spacingM: number,
  meta: { name?: string; desc?: string } = {},
): string => {
  const points = elevations
    .map(
      (eleM, index) =>
        `<trkpt lat="${45 + index * spacingM * DEG_PER_M}" lon="7.0"><ele>${eleM}</ele></trkpt>`,
    )
    .join("");

  return `<?xml version="1.0"?>
<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1"><trk>
  ${meta.name ? `<name>${meta.name}</name>` : ""}
  ${meta.desc ? `<desc>${meta.desc}</desc>` : ""}
  <trkseg>${points}</trkseg>
</trk></gpx>`;
};

/** 2 km climbing 100 m: 50 m/km, comfortably a climb. */
const climb = gpxFixture(
  Array.from({ length: 21 }, (_, i) => i * 5),
  100,
);

describe("importGpx", () => {
  it("names the course from the track", () => {
    const { course } = importGpx(
      gpxFixture(
        Array.from({ length: 21 }, (_, i) => i * 5),
        100,
        { name: "Col de Test", desc: "Twenty hairpins" },
      ),
      "whatever.gpx",
    );

    expect(course.name).toBe("Col de Test");
    expect(course.description).toBe("Twenty hairpins");
  });

  it("falls back to the filename when the track has no name", () => {
    const { course } = importGpx(climb, "Sunday Loop.gpx");

    expect(course.name).toBe("Sunday Loop");
    expect(course.description).toBe("");
  });

  it("marks the course as the rider's own, unsaved and single-pass", () => {
    const { course } = importGpx(climb, "climb.gpx");

    expect(course.source).toBe("user");
    expect(course.id).toBe("");
    expect(course.laps).toBeUndefined();
  });

  it("produces segments that cover the whole route", () => {
    const { course } = importGpx(climb, "climb.gpx");

    const totalM = course.segments.reduce((sum, s) => sum + s.distanceM, 0);

    expect(totalM).toBeCloseTo(2000, 0);
    expect(course.segments.length).toBeGreaterThan(0);
    expect(course.segments.length).toBeLessThan(20);
  });

  it("classifies a steep route as a climb", () => {
    // 50 m of gain per km.
    expect(importGpx(climb, "c.gpx").course.archetype).toBe("climb");
  });

  it("classifies a gently undulating route as rolling", () => {
    // 2 km gaining 30 m: 15 m/km.
    const rolling = gpxFixture(
      Array.from({ length: 21 }, (_, i) => i * 1.5),
      100,
    );

    expect(importGpx(rolling, "r.gpx").course.archetype).toBe("rolling");
  });

  it("classifies a level route as flat", () => {
    const flat = gpxFixture(Array.from({ length: 21 }, () => 100), 100);

    expect(importGpx(flat, "f.gpx").course.archetype).toBe("flat");
  });

  it("never infers crit", () => {
    expect(importGpx(climb, "c.gpx").course.archetype).not.toBe("crit");
  });

  it("says nothing when no sample needed clamping", () => {
    expect(importGpx(climb, "c.gpx").notices).toEqual([]);
  });

  it("reports how many stretches were clamped", () => {
    // 1 km at 25%, then 1 km flat: the first ten samples clamp.
    const spiky = gpxFixture(
      [...Array.from({ length: 11 }, (_, i) => i * 25), ...Array(10).fill(250)],
      100,
    );

    const { notices } = importGpx(spiky, "s.gpx");

    expect(notices).toHaveLength(1);
    expect(notices[0]).toBe("10 of 20 stretches were clamped to 15%.");
  });

  it("lets a parse failure through to the caller", () => {
    expect(() => importGpx("not a gpx", "bad.gpx")).toThrow(
      "This file has no track data.",
    );
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx jest courses/gpx/__tests__/import.test.ts`
Expected: FAIL — cannot find module `@/courses/gpx/import`.

- [ ] **Step 3: Implement `import.ts`**

Create `courses/gpx/import.ts`:

```ts
import { MAX_IMPORTED_GRADE_PCT } from "@/courses/catalog";
import { mergeSamples } from "@/courses/gpx/merge";
import { parseGpx } from "@/courses/gpx/parse";
import { sampleGrades } from "@/courses/gpx/sample";
import type { Course, CourseArchetype, CourseSegment } from "@/utilities/types";

/** Gain per kilometre above which a route reads as a climb. */
const CLIMB_GAIN_PER_KM = 25;
/** ...and above which it at least rolls. */
const ROLLING_GAIN_PER_KM = 10;

export interface GpxImportResult {
  course: Course;
  /** What the rider should know before saving. Empty when nothing is notable. */
  notices: string[];
}

const stripExtension = (fileName: string): string =>
  fileName.replace(/\.gpx$/i, "").trim();

/**
 * `crit` is a lap format, not a shape of terrain, so it is never inferred —
 * an imported GPX is always a single pass.
 */
const archetypeFor = (segments: CourseSegment[]): CourseArchetype => {
  let totalM = 0;
  let gainM = 0;

  for (const segment of segments) {
    totalM += segment.distanceM;
    if (segment.gradePct > 0) {
      gainM += segment.distanceM * (segment.gradePct / 100);
    }
  }

  const gainPerKm = totalM > 0 ? gainM / (totalM / 1000) : 0;

  if (gainPerKm >= CLIMB_GAIN_PER_KM) return "climb";
  if (gainPerKm >= ROLLING_GAIN_PER_KM) return "rolling";
  return "flat";
};

/**
 * GPX text to a course the rider can save. Throws `GpxParseError` with a
 * rider-facing message rather than returning a half-built course.
 *
 * `id` is empty because Firestore assigns it on save, matching how
 * `saveUserWorkout` treats an unsaved workout.
 */
export function importGpx(
  gpxText: string,
  fileName: string,
): GpxImportResult {
  const parsed = parseGpx(gpxText);
  const samples = sampleGrades(parsed.points);
  const segments = mergeSamples(samples);

  const clampedCount = samples.filter((sample) => sample.clamped).length;
  const notices =
    clampedCount > 0
      ? [
          `${clampedCount} of ${samples.length} stretches were clamped to ${MAX_IMPORTED_GRADE_PCT}%.`,
        ]
      : [];

  return {
    course: {
      id: "",
      name: parsed.name ?? stripExtension(fileName),
      description: parsed.description,
      archetype: archetypeFor(segments),
      source: "user",
      segments,
    },
    notices,
  };
}
```

- [ ] **Step 4: Run the test**

Run: `npx jest courses/gpx/__tests__/import.test.ts`
Expected: PASS.

- [ ] **Step 5: Run the full suite and typecheck**

```bash
npm test && npm run typecheck
```

Expected: PASS, no type errors.

- [ ] **Step 6: Commit**

```bash
git add courses/gpx
git commit -m "feat: assemble an importable course from a GPX file"
```

---

### Task 6: Persist user courses to Firestore

**Files:**
- Create: `services/courses.ts`
- Test: `services/__tests__/courses.test.ts`

**Interfaces:**
- Consumes: `userDoc` from `@/services/userDoc`; `Course` from `@/utilities/types`.
- Produces:
  - `listUserCourses(): Promise<Course[]>`
  - `getUserCourse(id: string): Promise<Course | null>`
  - `saveUserCourse(course: Course): Promise<string>` — returns the doc id
  - `deleteUserCourse(id: string): Promise<void>`

- [ ] **Step 1: Write the failing test**

Create `services/__tests__/courses.test.ts`. The Firestore mock mirrors `services/__tests__/workouts.test.ts` — read the comments there before changing it, particularly the deferred `get`:

```ts
import {
  deleteUserCourse,
  getUserCourse,
  listUserCourses,
  saveUserCourse,
} from "@/services/courses";
import type { Course } from "@/utilities/types";

const mockSet = jest.fn((_data: unknown, _options?: unknown) =>
  Promise.resolve(),
);
const mockDelete = jest.fn(() => Promise.resolve());
const mockDocGet = jest.fn();
const mockCollectionGet = jest.fn();
const mockDoc = jest.fn();

jest.mock("@react-native-firebase/auth", () => ({
  getAuth: jest.fn(() => ({ currentUser: { uid: "test-uid" } })),
}));

jest.mock("@react-native-firebase/firestore", () => {
  const courseDoc = (id: string) => ({
    id,
    set: mockSet,
    delete: mockDelete,
    get: mockDocGet,
  });
  const coursesCollection = {
    // Wrapped rather than assigned: jest.mock factories are hoisted above the
    // const declarations, so a direct reference would read a binding still in
    // its temporal dead zone. Same reason as in workouts.test.ts.
    doc: (...args: unknown[]) => {
      mockDoc(...args);
      return courseDoc((args[0] as string) ?? "generated-id");
    },
    get: (...args: unknown[]) => mockCollectionGet(...args),
  };
  const userDoc = { collection: jest.fn(() => coursesCollection) };
  const usersCollection = { doc: jest.fn(() => userDoc) };
  const firestore: any = jest.fn(() => ({
    collection: jest.fn(() => usersCollection),
  }));
  firestore.FieldValue = { serverTimestamp: jest.fn(() => "SERVER_TIMESTAMP") };
  return { __esModule: true, default: firestore };
});

const course = (overrides: Partial<Course> = {}): Course => ({
  id: "c1",
  name: "Sunday Loop",
  description: "",
  archetype: "rolling",
  source: "user",
  segments: [{ id: "s0", name: "Climb 1", distanceM: 800, gradePct: 6.2 }],
  ...overrides,
});

beforeEach(() => {
  mockSet.mockClear();
  mockDelete.mockClear();
  mockDocGet.mockReset();
  mockCollectionGet.mockReset();
  mockDoc.mockClear();
});

describe("listUserCourses", () => {
  it("stamps the id and marks every course as the rider's own", async () => {
    mockCollectionGet.mockResolvedValue({
      docs: [
        {
          id: "abc",
          data: () => ({
            name: "Sunday Loop",
            description: "",
            archetype: "rolling",
            segments: [],
          }),
        },
      ],
    });

    const courses = await listUserCourses();

    expect(courses).toHaveLength(1);
    expect(courses[0].id).toBe("abc");
    expect(courses[0].source).toBe("user");
  });
});

describe("getUserCourse", () => {
  it("returns null when the course is gone", async () => {
    mockDocGet.mockResolvedValue({ exists: () => false });

    expect(await getUserCourse("abc")).toBeNull();
  });

  it("returns the course when it exists", async () => {
    mockDocGet.mockResolvedValue({
      exists: () => true,
      data: () => ({ name: "Sunday Loop", segments: [] }),
    });

    const found = await getUserCourse("abc");

    expect(found?.name).toBe("Sunday Loop");
    expect(found?.id).toBe("abc");
  });
});

describe("saveUserCourse", () => {
  it("writes the course fields and a server timestamp", async () => {
    await saveUserCourse(course());

    const payload = mockSet.mock.calls[0][0] as Record<string, unknown>;

    expect(payload).toMatchObject({
      name: "Sunday Loop",
      archetype: "rolling",
      source: "user",
      updatedAt: "SERVER_TIMESTAMP",
    });
    expect(mockSet.mock.calls[0][1]).toEqual({ merge: true });
  });

  it("omits laps rather than writing undefined", async () => {
    await saveUserCourse(course());

    const payload = mockSet.mock.calls[0][0] as Record<string, unknown>;

    expect("laps" in payload).toBe(false);
  });

  it("writes laps when the course has them", async () => {
    await saveUserCourse(course({ laps: 8 }));

    expect(mockSet.mock.calls[0][0]).toMatchObject({ laps: 8 });
  });

  it("asks Firestore for a fresh id when the course has none", async () => {
    const id = await saveUserCourse(course({ id: "" }));

    expect(mockDoc).toHaveBeenCalledWith();
    expect(id).toBe("generated-id");
  });

  it("keeps the existing id when the course has one", async () => {
    const id = await saveUserCourse(course({ id: "c1" }));

    expect(mockDoc).toHaveBeenCalledWith("c1");
    expect(id).toBe("c1");
  });
});

describe("deleteUserCourse", () => {
  it("deletes the document", async () => {
    await deleteUserCourse("abc");

    expect(mockDoc).toHaveBeenCalledWith("abc");
    expect(mockDelete).toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx jest services/__tests__/courses.test.ts`
Expected: FAIL — cannot find module `@/services/courses`.

- [ ] **Step 3: Implement `services/courses.ts`**

```ts
import firestore from "@react-native-firebase/firestore";

import { userDoc } from "@/services/userDoc";
import type { Course } from "@/utilities/types";

const coursesCollection = () => userDoc().collection("courses");

/**
 * Raw Firestore data into the domain model. `source` is stamped rather than
 * trusted from the document: anything in this collection is the rider's own by
 * definition, and the grade cap keys off it.
 */
const fromDoc = (id: string, data: Record<string, unknown>): Course =>
  ({ ...data, id, source: "user" }) as Course;

export const listUserCourses = async (): Promise<Course[]> => {
  const snapshot = await coursesCollection().get();
  return snapshot.docs.map((doc) =>
    fromDoc(doc.id, doc.data() as Record<string, unknown>),
  );
};

export const getUserCourse = async (id: string): Promise<Course | null> => {
  const doc = await coursesCollection().doc(id).get();
  if (!doc.exists()) return null;

  return fromDoc(id, doc.data() as Record<string, unknown>);
};

/**
 * Write a course and return its id. An empty `id` means Firestore assigns one,
 * which is how a freshly imported course is saved for the first time — the
 * same contract as `saveUserWorkout`.
 */
export const saveUserCourse = async (course: Course): Promise<string> => {
  const collection = coursesCollection();
  const ref = course.id ? collection.doc(course.id) : collection.doc();

  // Firestore rejects undefined values, so laps is only written when set.
  const payload: Record<string, unknown> = {
    name: course.name,
    description: course.description,
    archetype: course.archetype,
    segments: course.segments,
    source: "user",
    updatedAt: firestore.FieldValue.serverTimestamp(),
  };
  if (course.laps !== undefined) payload.laps = course.laps;

  await ref.set(payload, { merge: true });

  return ref.id;
};

export const deleteUserCourse = async (id: string): Promise<void> => {
  await coursesCollection().doc(id).delete();
};
```

- [ ] **Step 4: Run the test**

Run: `npx jest services/__tests__/courses.test.ts`
Expected: PASS.

- [ ] **Step 5: Run the full suite and typecheck**

```bash
npm test && npm run typecheck
```

Expected: PASS, no type errors.

- [ ] **Step 6: Commit**

```bash
git add services/courses.ts services/__tests__/courses.test.ts
git commit -m "feat: store user courses in Firestore"
```

---

### Task 7: One course library across catalog and user courses

**Files:**
- Create: `hooks/useCourseLibrary.ts`
- Test: `hooks/__tests__/useCourseLibrary.test.tsx`
- Modify: `app/courses.tsx:23-33` (replace the catalog query)
- Modify: `app/course/[id].tsx:29-36`
- Modify: `app/courseRide.tsx:49-55`
- Modify: `app/__tests__/courses.test.tsx`, `app/course/__tests__/course-detail.test.tsx`, `app/__tests__/courseRide.test.tsx` (mock `@/services/courses`)

**Interfaces:**
- Consumes: `loadCourseCatalog`, `findCourse` from `@/courses/catalog`; `listUserCourses` from `@/services/courses`.
- Produces:
  - `USER_COURSES_QUERY_KEY = ["userCourses"]` — the key Task 8 and Task 9 invalidate
  - `useCourseLibrary(): { courses: Course[]; isLoading: boolean }`
  - `useCourse(id: string): { course: Course | null; isLoading: boolean }`

- [ ] **Step 1: Write the failing test**

Create `hooks/__tests__/useCourseLibrary.test.tsx`:

```tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react-native";
import React from "react";

const mockListUserCourses = jest.fn();

jest.mock("@/services/courses", () => ({
  listUserCourses: (...args: unknown[]) => mockListUserCourses(...args),
}));

import { useCourse, useCourseLibrary } from "@/hooks/useCourseLibrary";

const wrapper = ({ children }: { children: React.ReactNode }) => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
};

const userCourse = {
  id: "abc",
  name: "Sunday Loop",
  description: "",
  archetype: "rolling" as const,
  source: "user" as const,
  segments: [{ id: "s0", name: "Flat 1", distanceM: 1000, gradePct: 0 }],
};

beforeEach(() => {
  mockListUserCourses.mockReset();
});

describe("useCourseLibrary", () => {
  it("lists catalog courses alongside the rider's own", async () => {
    mockListUserCourses.mockResolvedValue([userCourse]);

    const { result } = renderHook(() => useCourseLibrary(), { wrapper });

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    const names = result.current.courses.map((c) => c.name);
    expect(names).toContain("Alpine Climb");
    expect(names).toContain("Sunday Loop");
  });

  it("still shows the catalog when the rider's courses fail to load", async () => {
    mockListUserCourses.mockRejectedValue(new Error("offline"));

    const { result } = renderHook(() => useCourseLibrary(), { wrapper });

    await waitFor(() =>
      expect(result.current.courses.length).toBeGreaterThan(0),
    );
    expect(result.current.courses.every((c) => c.source === "catalog")).toBe(
      true,
    );
  });
});

describe("useCourse", () => {
  it("finds a catalog course by id", async () => {
    mockListUserCourses.mockResolvedValue([]);

    const { result } = renderHook(() => useCourse("course:the-crit"), {
      wrapper,
    });

    await waitFor(() => expect(result.current.course?.name).toBe("The Crit"));
  });

  it("finds an imported course by id", async () => {
    mockListUserCourses.mockResolvedValue([userCourse]);

    const { result } = renderHook(() => useCourse("abc"), { wrapper });

    await waitFor(() => expect(result.current.course?.name).toBe("Sunday Loop"));
  });

  it("returns null for an id that is not in the library", async () => {
    mockListUserCourses.mockResolvedValue([]);

    const { result } = renderHook(() => useCourse("nope"), { wrapper });

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.course).toBeNull();
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx jest hooks/__tests__/useCourseLibrary.test.tsx`
Expected: FAIL — cannot find module `@/hooks/useCourseLibrary`.

- [ ] **Step 3: Implement the hook**

Create `hooks/useCourseLibrary.ts`:

```ts
import { useQuery } from "@tanstack/react-query";

import { findCourse, loadCourseCatalog } from "@/courses/catalog";
import { listUserCourses } from "@/services/courses";
import type { Course } from "@/utilities/types";

/** Invalidated whenever a course is imported or deleted. */
export const USER_COURSES_QUERY_KEY = ["userCourses"];

/**
 * Every course the rider can ride, catalog and imported together.
 *
 * The rider's own courses failing — offline, signed out mid-session — leaves
 * the catalog standing rather than blanking the library, the same posture
 * `loadAuthoredCourses` takes toward a malformed seed course.
 */
export function useCourseLibrary(): { courses: Course[]; isLoading: boolean } {
  const catalog = useQuery({
    queryKey: ["courseCatalog"],
    queryFn: loadCourseCatalog,
    staleTime: Infinity,
  });

  const mine = useQuery({
    queryKey: USER_COURSES_QUERY_KEY,
    queryFn: listUserCourses,
    retry: false,
  });

  return {
    courses: [...(catalog.data ?? []), ...(mine.data ?? [])],
    isLoading: catalog.isLoading || mine.isLoading,
  };
}

export function useCourse(id: string): {
  course: Course | null;
  isLoading: boolean;
} {
  const { courses, isLoading } = useCourseLibrary();

  return { course: findCourse(courses, id), isLoading };
}
```

- [ ] **Step 4: Run the hook test**

Run: `npx jest hooks/__tests__/useCourseLibrary.test.tsx`
Expected: PASS.

- [ ] **Step 5: Rewire `app/courses.tsx`**

Replace the `useQuery` block and the `courses` line:

```tsx
  const { courses, isLoading } = useCourseLibrary();
```

Change the loading branch from `catalog.isLoading` to `isLoading`. Drop the now-unused imports of `useQuery`, `loadCourseCatalog` and the `Course` type, and add:

```tsx
import { useCourseLibrary } from "@/hooks/useCourseLibrary";
```

- [ ] **Step 6: Rewire `app/course/[id].tsx`**

Replace the `catalog` query and the `course` lookup:

```tsx
  const { course, isLoading } = useCourse(id ?? "");
```

Change `if (catalog.isLoading)` to `if (isLoading)`. Drop the `useQuery`, `findCourse` and `loadCourseCatalog` imports, and add:

```tsx
import { useCourse } from "@/hooks/useCourseLibrary";
```

- [ ] **Step 7: Rewire `app/courseRide.tsx`**

Same substitution — replace the `useQuery` + `findCourse` pair with `useCourse(courseId ?? "")`, using whatever the file already calls the loading branch. Read lines 45-60 before editing; keep every other line as it is.

- [ ] **Step 8: Mock the service in the three existing screen tests**

Add to `app/__tests__/courses.test.tsx`, `app/course/__tests__/course-detail.test.tsx` and `app/__tests__/courseRide.test.tsx`, alongside the other `jest.mock` calls at the top:

```ts
jest.mock("@/services/courses", () => ({
  listUserCourses: jest.fn().mockResolvedValue([]),
}));
```

- [ ] **Step 9: Run the full suite and typecheck**

```bash
npm test && npm run typecheck
```

Expected: PASS, no type errors. Every existing course screen test should still pass unchanged apart from the added mock.

- [ ] **Step 10: Commit**

```bash
git add hooks/useCourseLibrary.ts hooks/__tests__/useCourseLibrary.test.tsx app/courses.tsx app/course app/courseRide.tsx app/__tests__
git commit -m "refactor: read courses through one catalog-plus-user library hook"
```

---

### Task 8: The import screen

**Files:**
- Create: `app/course/import.tsx`
- Test: `app/course/__tests__/course-import.test.tsx`
- Modify: `app/courses.tsx` (header gains an Import button)

**Interfaces:**
- Consumes: `importGpx`, `GpxImportResult` from `@/courses/gpx/import`; `GpxParseError` from `@/courses/gpx/parse`; `saveUserCourse` from `@/services/courses`; `USER_COURSES_QUERY_KEY` from `@/hooks/useCourseLibrary`; `deriveCourseMetadata`, `formatKm` from `@/courses/derive`; `expandCourse` from `@/courses/expand`; `CourseProfileChart` from `@/components/course/CourseProfileChart`.
- Produces: the route `/course/import`.

**Note on `expo-file-system`:** SDK 55 exposes `new File(uri).text()`. Whether that returns a `string` or a `Promise<string>` varies by patch version; `await` handles both, so the code below awaits it unconditionally. Do not "simplify" the `await` away.

- [ ] **Step 1: Write the failing test**

Create `app/course/__tests__/course-import.test.tsx`:

```tsx
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockReplace = jest.fn();
const mockBack = jest.fn();
const mockGetDocumentAsync = jest.fn();
const mockText = jest.fn();
const mockSaveUserCourse = jest.fn();

jest.mock("expo-router", () => ({
  useRouter: () => ({ replace: mockReplace, back: mockBack, push: jest.fn() }),
}));

jest.mock("expo-document-picker", () => ({
  getDocumentAsync: (...args: unknown[]) => mockGetDocumentAsync(...args),
}));

jest.mock("expo-file-system", () => ({
  File: class {
    constructor(public uri: string) {}
    text() {
      return mockText();
    }
  },
}));

jest.mock("@/services/courses", () => ({
  saveUserCourse: (...args: unknown[]) => mockSaveUserCourse(...args),
}));

jest.mock("react-native-safe-area-context", () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require("react-native-safe-area-context/jest/mock").default,
);

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import CourseImportScreen from "@/app/course/import";

const DEG_PER_M = 1 / 111194.9;

/** 2 km climbing 100 m, named by the track. */
const validGpx = `<?xml version="1.0"?>
<gpx version="1.1"><trk><name>Col de Test</name><trkseg>${Array.from(
  { length: 21 },
  (_, i) =>
    `<trkpt lat="${45 + i * 100 * DEG_PER_M}" lon="7.0"><ele>${i * 5}</ele></trkpt>`,
).join("")}</trkseg></trk></gpx>`;

function renderScreen() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={client}>
      <CourseImportScreen />
    </QueryClientProvider>,
  );
}

const pickReturns = (gpx: string) => {
  mockGetDocumentAsync.mockResolvedValue({
    canceled: false,
    assets: [{ uri: "file:///tmp/col.gpx", name: "col.gpx" }],
  });
  mockText.mockResolvedValue(gpx);
};

beforeEach(() => {
  mockReplace.mockClear();
  mockBack.mockClear();
  mockGetDocumentAsync.mockReset();
  mockText.mockReset();
  mockSaveUserCourse.mockReset();
});

describe("CourseImportScreen", () => {
  it("previews a parsed course with its profile and stats", async () => {
    pickReturns(validGpx);
    const view = renderScreen();

    fireEvent.press(view.getByLabelText("Choose a GPX file"));

    await waitFor(() =>
      expect(view.getByTestId("course-profile-chart")).toBeTruthy(),
    );
    expect(view.getByDisplayValue("Col de Test")).toBeTruthy();
    expect(view.getByText(/2\.0 km/)).toBeTruthy();
  });

  it("shows the parse error and does not save", async () => {
    pickReturns("not a gpx at all");
    const view = renderScreen();

    fireEvent.press(view.getByLabelText("Choose a GPX file"));

    await waitFor(() =>
      expect(view.getByText("This file has no track data.")).toBeTruthy(),
    );
    expect(view.queryByLabelText("Save course")).toBeNull();
    expect(mockSaveUserCourse).not.toHaveBeenCalled();
  });

  it("does nothing when the rider cancels the picker", async () => {
    mockGetDocumentAsync.mockResolvedValue({ canceled: true });
    const view = renderScreen();

    fireEvent.press(view.getByLabelText("Choose a GPX file"));

    await waitFor(() => expect(mockGetDocumentAsync).toHaveBeenCalled());
    expect(view.queryByTestId("course-profile-chart")).toBeNull();
  });

  it("saves the course under the edited name and opens it", async () => {
    pickReturns(validGpx);
    mockSaveUserCourse.mockResolvedValue("new-id");
    const view = renderScreen();

    fireEvent.press(view.getByLabelText("Choose a GPX file"));
    await waitFor(() =>
      expect(view.getByDisplayValue("Col de Test")).toBeTruthy(),
    );

    fireEvent.changeText(view.getByLabelText("Course name"), "My Climb");
    fireEvent.press(view.getByLabelText("Save course"));

    await waitFor(() => expect(mockSaveUserCourse).toHaveBeenCalled());
    expect(mockSaveUserCourse.mock.calls[0][0]).toMatchObject({
      name: "My Climb",
      source: "user",
    });
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: "/course/[id]",
      params: { id: "new-id" },
    });
  });

  it("reports a failed save without losing the parsed course", async () => {
    pickReturns(validGpx);
    mockSaveUserCourse.mockRejectedValue(new Error("offline"));
    const view = renderScreen();

    fireEvent.press(view.getByLabelText("Choose a GPX file"));
    await waitFor(() =>
      expect(view.getByDisplayValue("Col de Test")).toBeTruthy(),
    );

    fireEvent.press(view.getByLabelText("Save course"));

    await waitFor(() =>
      expect(view.getByText("Could not save this course.")).toBeTruthy(),
    );
    expect(view.getByLabelText("Save course")).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx jest app/course/__tests__/course-import.test.tsx`
Expected: FAIL — cannot find module `@/app/course/import`.

- [ ] **Step 3: Implement the screen**

Create `app/course/import.tsx`:

```tsx
import { Ionicons } from "@expo/vector-icons";
import { useQueryClient } from "@tanstack/react-query";
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CourseProfileChart } from "@/components/course/CourseProfileChart";
import { HUD, HUD_MONO } from "@/constants/hud";
import { deriveCourseMetadata, formatKm } from "@/courses/derive";
import { expandCourse } from "@/courses/expand";
import { importGpx, type GpxImportResult } from "@/courses/gpx/import";
import { GpxParseError } from "@/courses/gpx/parse";
import { USER_COURSES_QUERY_KEY } from "@/hooks/useCourseLibrary";
import { saveUserCourse } from "@/services/courses";

const UNREADABLE = "Could not read this file.";
const SAVE_FAILED = "Could not save this course.";

const CourseImportScreen = () => {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();

  const [draft, setDraft] = useState<GpxImportResult | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const pick = async () => {
    setError(null);

    // GPX has no reliable MIME type across iOS and Android, so the picker is
    // opened wide and the parser is what rejects a file that is not a route.
    const picked = await DocumentPicker.getDocumentAsync({
      type: "*/*",
      copyToCacheDirectory: true,
    });
    if (picked.canceled) return;

    const asset = picked.assets[0];
    setBusy(true);
    try {
      // `File.text()` is sync in some SDK 55 patches and async in others.
      // Awaiting covers both; do not remove it.
      const text = await new File(asset.uri).text();
      const result = importGpx(text, asset.name ?? "Imported course.gpx");
      setDraft(result);
      setName(result.course.name);
    } catch (caught) {
      setDraft(null);
      setError(caught instanceof GpxParseError ? caught.message : UNREADABLE);
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!draft) return;

    setBusy(true);
    setError(null);
    try {
      const id = await saveUserCourse({
        ...draft.course,
        name: name.trim() || draft.course.name,
      });
      await queryClient.invalidateQueries({ queryKey: USER_COURSES_QUERY_KEY });
      router.replace({ pathname: "/course/[id]", params: { id } });
    } catch {
      setError(SAVE_FAILED);
    } finally {
      setBusy(false);
    }
  };

  const meta = draft ? deriveCourseMetadata(draft.course) : null;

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
          <Text style={styles.kicker}>Import course</Text>
        </View>

        <Pressable
          onPress={pick}
          accessibilityRole="button"
          accessibilityLabel="Choose a GPX file"
          style={styles.pickButton}
        >
          <Text style={styles.pickText}>
            {draft ? "Choose another file" : "Choose a GPX file"}
          </Text>
        </Pressable>

        {busy ? <ActivityIndicator color={HUD.accent} /> : null}
        {error ? <Text style={styles.error}>{error}</Text> : null}

        {draft && meta ? (
          <>
            <Text style={styles.fieldLabel}>Name</Text>
            <TextInput
              value={name}
              onChangeText={setName}
              accessibilityLabel="Course name"
              style={styles.input}
              placeholderTextColor={HUD.muted}
            />

            <Text style={styles.stats}>
              {formatKm(meta.totalDistanceM)} ·{" "}
              {Math.round(meta.elevationGainM)} m · max{" "}
              {meta.maxGradePct.toFixed(1)}%
            </Text>

            <CourseProfileChart
              segments={expandCourse(draft.course)}
              width={320}
              height={120}
            />

            {draft.notices.map((notice) => (
              <Text key={notice} style={styles.notice}>
                {notice}
              </Text>
            ))}

            <Text style={styles.sectionLabel}>
              {draft.course.segments.length} segments
            </Text>

            <Pressable
              onPress={save}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel="Save course"
              style={styles.primaryButton}
            >
              <Text style={styles.primaryText}>Save course</Text>
            </Pressable>
          </>
        ) : null}
      </ScrollView>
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
  pickButton: {
    height: 52,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: HUD.hairline,
    backgroundColor: HUD.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  pickText: { fontSize: 16, fontWeight: "600", color: HUD.text },
  fieldLabel: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.5,
    color: HUD.muted,
    textTransform: "uppercase",
    marginTop: 6,
  },
  input: {
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: HUD.hairline,
    backgroundColor: HUD.surface,
    paddingHorizontal: 14,
    fontSize: 16,
    color: HUD.text,
  },
  stats: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 1.2,
    color: HUD.muted,
  },
  notice: { fontSize: 12, lineHeight: 18, color: HUD.muted },
  sectionLabel: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.5,
    color: HUD.muted,
    textTransform: "uppercase",
    marginTop: 6,
  },
  error: { fontSize: 14, lineHeight: 21, color: HUD.text },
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

export default CourseImportScreen;
```

- [ ] **Step 4: Run the screen test**

Run: `npx jest app/course/__tests__/course-import.test.tsx`
Expected: PASS.

- [ ] **Step 5: Add the Import button to the Courses header**

In `app/courses.tsx`, the header currently holds a back chevron and the kicker. Add a spacer and a trailing button:

```tsx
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
          <View style={styles.headerSpacer} />
          <Pressable
            onPress={() => router.push("/course/import")}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="Import a GPX course"
          >
            <Ionicons name="add" size={22} color={HUD.accent} />
          </Pressable>
        </View>
```

Add to the stylesheet:

```tsx
  headerSpacer: { flex: 1 },
```

- [ ] **Step 6: Test the button**

Add to `app/__tests__/courses.test.tsx`:

```tsx
  it("opens the GPX import screen", async () => {
    const view = await renderScreen();

    await waitFor(() => expect(view.getByText("Alpine Climb")).toBeTruthy());
    fireEvent.press(view.getByLabelText("Import a GPX course"));

    expect(mockPush).toHaveBeenCalledWith("/course/import");
  });
```

- [ ] **Step 7: Run the full suite and typecheck**

```bash
npm test && npm run typecheck
```

Expected: PASS, no type errors.

- [ ] **Step 8: Commit**

```bash
git add app/course/import.tsx app/course/__tests__/course-import.test.tsx app/courses.tsx app/__tests__/courses.test.tsx
git commit -m "feat: import a GPX file as a course"
```

---

### Task 9: Delete an imported course

**Files:**
- Modify: `app/course/[id].tsx`
- Modify: `app/course/__tests__/course-detail.test.tsx`

**Interfaces:**
- Consumes: `deleteUserCourse` from `@/services/courses`; `USER_COURSES_QUERY_KEY` from `@/hooks/useCourseLibrary`.
- Produces: nothing later tasks depend on.

- [ ] **Step 1: Write the failing test**

The existing test file mocks `useLocalSearchParams` to return a fixed catalog id. Change that mock to read from a mutable variable so a test can point the screen at an imported course, then add the delete tests.

Replace the `expo-router` mock at the top of `app/course/__tests__/course-detail.test.tsx`:

```ts
const mockBack = jest.fn();
let mockCourseId = "course:the-crit";

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), back: mockBack }),
  useLocalSearchParams: () => ({ id: mockCourseId }),
}));
```

Update the existing `@/services/courses` mock added in Task 7 to carry the delete:

```ts
const mockListUserCourses = jest.fn().mockResolvedValue([]);
const mockDeleteUserCourse = jest.fn().mockResolvedValue(undefined);

jest.mock("@/services/courses", () => ({
  listUserCourses: (...args: unknown[]) => mockListUserCourses(...args),
  deleteUserCourse: (...args: unknown[]) => mockDeleteUserCourse(...args),
}));
```

Reset it in `beforeEach` and restore the default id:

```ts
beforeEach(() => {
  mockRequestRide.mockClear();
  mockBack.mockClear();
  mockDeleteUserCourse.mockClear();
  mockListUserCourses.mockResolvedValue([]);
  mockCourseId = "course:the-crit";
});
```

Then append:

```tsx
const importedCourse = {
  id: "abc",
  name: "Sunday Loop",
  description: "",
  archetype: "rolling" as const,
  source: "user" as const,
  segments: [{ id: "s0", name: "Flat 1", distanceM: 1000, gradePct: 0 }],
};

describe("deleting an imported course", () => {
  it("offers no delete on a catalog course", async () => {
    const view = await renderScreen();

    await waitFor(() => expect(view.getByText("The Crit")).toBeTruthy());
    expect(view.queryByLabelText("Delete course")).toBeNull();
  });

  it("deletes an imported course and goes back", async () => {
    mockListUserCourses.mockResolvedValue([importedCourse]);
    mockCourseId = "abc";

    const view = await renderScreen();

    await waitFor(() => expect(view.getByText("Sunday Loop")).toBeTruthy());
    fireEvent.press(view.getByLabelText("Delete course"));
    fireEvent.press(view.getByLabelText("Confirm delete course"));

    await waitFor(() =>
      expect(mockDeleteUserCourse).toHaveBeenCalledWith("abc"),
    );
    expect(mockBack).toHaveBeenCalled();
  });

  it("keeps the course when the rider backs out", async () => {
    mockListUserCourses.mockResolvedValue([importedCourse]);
    mockCourseId = "abc";

    const view = await renderScreen();

    await waitFor(() => expect(view.getByText("Sunday Loop")).toBeTruthy());
    fireEvent.press(view.getByLabelText("Delete course"));
    fireEvent.press(view.getByLabelText("Keep course"));

    expect(mockDeleteUserCourse).not.toHaveBeenCalled();
    expect(view.queryByLabelText("Confirm delete course")).toBeNull();
  });
});
```

An in-screen confirmation row is used rather than `Alert.alert` so the confirm step is a rendered element the test can press, matching how the rest of the app's destructive actions stay inside the HUD styling.

- [ ] **Step 2: Run it to verify it fails**

Run: `npx jest app/course/__tests__/course-detail.test.tsx`
Expected: FAIL — no element labelled "Delete course".

- [ ] **Step 3: Add delete to the detail screen**

In `app/course/[id].tsx`, add state and a handler above the `return`:

```tsx
  const queryClient = useQueryClient();
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const remove = async () => {
    if (!course) return;

    await deleteUserCourse(course.id);
    await queryClient.invalidateQueries({ queryKey: USER_COURSES_QUERY_KEY });
    router.back();
  };
```

Imports to add:

```tsx
import { useQueryClient } from "@tanstack/react-query";
import { USER_COURSES_QUERY_KEY } from "@/hooks/useCourseLibrary";
import { deleteUserCourse } from "@/services/courses";
```

and change `import React from "react";` to `import React, { useState } from "react";`.

Render below the "Start course" button, inside the `ScrollView`:

```tsx
        {course.source === "user" ? (
          confirmingDelete ? (
            <View style={styles.confirmRow}>
              <Pressable
                onPress={() => setConfirmingDelete(false)}
                accessibilityRole="button"
                accessibilityLabel="Keep course"
                style={styles.confirmButton}
              >
                <Text style={styles.confirmText}>Keep</Text>
              </Pressable>
              <Pressable
                onPress={remove}
                accessibilityRole="button"
                accessibilityLabel="Confirm delete course"
                style={styles.confirmButton}
              >
                <Text style={styles.destructiveText}>Delete</Text>
              </Pressable>
            </View>
          ) : (
            <Pressable
              onPress={() => setConfirmingDelete(true)}
              accessibilityRole="button"
              accessibilityLabel="Delete course"
              style={styles.deleteButton}
            >
              <Text style={styles.destructiveText}>Delete course</Text>
            </Pressable>
          )
        ) : null}
```

Add to the stylesheet:

```tsx
  deleteButton: { height: 48, alignItems: "center", justifyContent: "center" },
  confirmRow: { flexDirection: "row", gap: 12 },
  confirmButton: {
    flex: 1,
    height: 48,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: HUD.hairline,
    alignItems: "center",
    justifyContent: "center",
  },
  confirmText: { fontSize: 15, fontWeight: "600", color: HUD.text },
  destructiveText: { fontSize: 15, fontWeight: "600", color: HUD.over },
```

`HUD.over` (`#FF6B3D`) is the palette's existing alert orange — the same token the HUD uses for over-target power. Do not add a new colour token for this.

- [ ] **Step 4: Run the detail test**

Run: `npx jest app/course/__tests__/course-detail.test.tsx`
Expected: PASS.

- [ ] **Step 5: Run the full suite, typecheck and lint**

```bash
npm test && npm run typecheck && npm run lint
```

Expected: PASS, no type errors, no lint errors.

- [ ] **Step 6: Commit**

```bash
git add app/course
git commit -m "feat: delete an imported course"
```

- [ ] **Step 7: Rebuild natively and verify on device**

```bash
npx expo run:ios
```

`expo-document-picker` and `expo-file-system` are native modules — a Metro reload will not load them. On the device: Courses → the `+` button → pick a real `.gpx` → confirm the profile matches the route → Save → the course appears in the Courses list and opens. Ride it with the simulated trainer (Settings → Devices) to confirm the grade reaches the trainer and splits are named.

If the merged profile looks over-smoothed or over-fragmented on a real file, `MERGE_TOLERANCE_PCT` in `courses/gpx/merge.ts` is the single number to adjust.

---

## Self-Review

**Spec coverage:**

| Spec section | Task |
|---|---|
| `Course.source` | 1 |
| Source-aware grade cap, 8 / 15 | 1 |
| `parse.ts`, three rejection messages, `rtept` fallback, namespaces | 2 |
| `sample.ts`, 100 m grid, interpolation, trailing remainder, clamping | 3 |
| `merge.ts`, 1.5% tolerance, weighted average, terrain naming | 4 |
| `import.ts`, name/description/archetype/laps/notices | 5 |
| `services/courses.ts`, `users/{uid}/courses` | 6 |
| `useCourseLibrary`, three screens rewired, one merged list | 7 |
| Import button, preview screen, save, error handling | 8 |
| Delete for user courses | 9 |
| Native rebuild | 1 (install), 9 (verify) |

**Non-goals confirmed absent from the plan:** rename after import, re-import deduplication, laps on imported courses, trainer difficulty scaling, GPX export, any use of lat/lon beyond distance.

**Type consistency:** `TrackPoint` (Task 2) is consumed by Tasks 3 and 5. `GradeSample` (Task 3) by Task 4. `MAX_IMPORTED_GRADE_PCT` (Task 1) by Tasks 3 and 5. `GpxImportResult` (Task 5) by Task 8. `USER_COURSES_QUERY_KEY` (Task 7) by Tasks 8 and 9. `saveUserCourse` / `deleteUserCourse` (Task 6) by Tasks 8 and 9. Names match across every task.

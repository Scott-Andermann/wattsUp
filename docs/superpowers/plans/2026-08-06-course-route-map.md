# Course Route Map Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep an imported GPX's real-world geometry on the course, and draw the rider's position on it during a course ride.

**Architecture:** `parseGpx` already reads lat/lon/ele and throws it away. A second branch off the same parse simplifies those points with Douglas–Peucker and stores the survivors on `Course.route`, each carrying the cumulative distance it had in the raw track — so the reducer's virtual `distanceM` indexes the route directly. Firestore stores the route as a delta-varint string because a struct array at this fidelity exceeds the 1 MB document ceiling. The HUD renders it with a pure geometry function plus a thin SVG, exactly as `CourseProfileChart` already does.

**Tech Stack:** TypeScript, React Native (Expo SDK 55), `react-native-svg`, `@react-native-firebase/firestore`, `@react-native-async-storage/async-storage`, Jest via `jest-expo`.

**Spec:** `docs/superpowers/specs/2026-08-06-course-route-map-design.md`

## Global Constraints

- **`courses/route/` is pure.** No React, no I/O, no `Date.now()`, no `Math.random()`. Same rule as `game/`.
- **Never inline a tuning number.** Export it as a named constant so tests can pin it. Existing examples: `MERGE_TOLERANCE_PCT`, `SAMPLE_LENGTH_M`, `MAX_IMPORTED_GRADE_PCT`.
- **Firestore rejects `undefined`.** Only assign an optional field to a payload when it is set — see `services/courses.ts:48`.
- **Test-first, no exceptions.** Write the failing test, run it, watch it fail, then implement. Tests are colocated in `__tests__/`. Under `courses/`, `components/` and `services/` the suffix is `.test.ts(x)`; under `game/` and `tracks/` it is `-test.ts`. Follow the directory you are in.
- **Assert exact values, not ranges.** These modules have no clock and no randomness. `toBeCloseTo` is only for floating-point geometry where the exact bits are not the point.
- **Verification before any completion claim.** `npm test` and `npm run typecheck` must both pass. Never claim a change works without running them.
- **Conventional commits**, one logical change each: `feat:`, `fix:`, `refactor:`, `test:`, `docs:`, `chore:`.
- **Glossary is enforced.** `scripts/__tests__/glossary-test.ts` fails if a citation in the root `CLAUDE.md` stops resolving. Task 1 adds one; do not rename the cited symbol afterwards without updating it.

---

### Task 1: Douglas–Peucker simplification and the `RoutePoint` type

Establishes `courses/route/` and the domain type the whole feature hangs off. The simplifier is generic over 2-D points because two callers use it in different coordinate spaces: the GPX import projects to metres, the map component projects to pixels.

**Files:**
- Create: `courses/route/simplify.ts`
- Create: `courses/route/__tests__/simplify.test.ts`
- Modify: `utilities/types.ts` (add `RoutePoint`, extend `Course`)
- Modify: `CLAUDE.md` (glossary entry for **route**)

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `interface Point2 { x: number; y: number }`
  - `interface RoutePoint { lat: number; lon: number; eleM: number; distanceM: number }` (in `utilities/types.ts`)
  - `Course.route?: RoutePoint[]`
  - `const ROUTE_SIMPLIFY_TOLERANCE_M = 2`
  - `const MAX_ROUTE_POINTS = 30_000`
  - `simplifyIndices(points: Point2[], tolerance: number): number[]`
  - `simplifyWithin(points: Point2[], tolerance: number, maxPoints: number): { indices: number[]; toleranceUsed: number }`

- [ ] **Step 1: Write the failing test**

Create `courses/route/__tests__/simplify.test.ts`:

```ts
import {
  MAX_ROUTE_POINTS,
  ROUTE_SIMPLIFY_TOLERANCE_M,
  simplifyIndices,
  simplifyWithin,
  type Point2,
} from "@/courses/route/simplify";

/** A horizontal run at y = 0, one point per metre. */
const straight = (count: number): Point2[] =>
  Array.from({ length: count }, (_, x) => ({ x, y: 0 }));

describe("simplifyIndices", () => {
  it("keeps both endpoints of a two-point line", () => {
    expect(simplifyIndices(straight(2), 1)).toEqual([0, 1]);
  });

  it("returns every index when given fewer than two points", () => {
    expect(simplifyIndices([], 1)).toEqual([]);
    expect(simplifyIndices(straight(1), 1)).toEqual([0]);
  });

  it("drops collinear interior points entirely", () => {
    expect(simplifyIndices(straight(50), 1)).toEqual([0, 49]);
  });

  it("keeps a point that deviates further than the tolerance", () => {
    const points: Point2[] = [
      { x: 0, y: 0 },
      { x: 5, y: 3 },
      { x: 10, y: 0 },
    ];

    expect(simplifyIndices(points, 2)).toEqual([0, 1, 2]);
  });

  it("drops a point that deviates less than the tolerance", () => {
    const points: Point2[] = [
      { x: 0, y: 0 },
      { x: 5, y: 1 },
      { x: 10, y: 0 },
    ];

    expect(simplifyIndices(points, 2)).toEqual([0, 2]);
  });

  it("returns indices into the input, ascending", () => {
    // A zigzag: every interior point deviates well past the tolerance.
    const points: Point2[] = [
      { x: 0, y: 0 },
      { x: 1, y: 10 },
      { x: 2, y: 0 },
      { x: 3, y: 10 },
      { x: 4, y: 0 },
    ];

    expect(simplifyIndices(points, 1)).toEqual([0, 1, 2, 3, 4]);
  });

  it("survives a duplicated point, which has no segment direction", () => {
    const points: Point2[] = [
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ];

    expect(simplifyIndices(points, 1)).toEqual([0, 2]);
  });

  it("does not blow the stack on a long near-straight run", () => {
    // Recursion would go ~100k frames deep here; the implementation is iterative.
    const points = straight(100_000);

    expect(simplifyIndices(points, 0.5)).toEqual([0, 99_999]);
  });
});

describe("simplifyWithin", () => {
  it("leaves the tolerance alone when the route already fits", () => {
    const result = simplifyWithin(straight(50), 1, 10);

    expect(result.indices).toEqual([0, 49]);
    expect(result.toleranceUsed).toBe(1);
  });

  it("doubles the tolerance until the route fits the cap", () => {
    // A sawtooth of amplitude 3: at tolerance 1 every peak survives, at
    // tolerance 4 none does.
    const points: Point2[] = Array.from({ length: 21 }, (_, x) => ({
      x,
      y: x % 2 === 0 ? 0 : 3,
    }));

    const result = simplifyWithin(points, 1, 5);

    expect(result.toleranceUsed).toBe(4);
    expect(result.indices).toEqual([0, 20]);
  });

  it("stops at two points rather than looping forever on an impossible cap", () => {
    const result = simplifyWithin(straight(50), 1, 0);

    expect(result.indices).toEqual([0, 49]);
  });
});

describe("constants", () => {
  it("pins the import tolerance and the point cap", () => {
    expect(ROUTE_SIMPLIFY_TOLERANCE_M).toBe(2);
    expect(MAX_ROUTE_POINTS).toBe(30_000);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest courses/route/__tests__/simplify.test.ts`
Expected: FAIL — `Cannot find module '@/courses/route/simplify'`

- [ ] **Step 3: Write minimal implementation**

Create `courses/route/simplify.ts`:

```ts
/**
 * Douglas–Peucker, in whatever 2-D units the caller projects into.
 *
 * Pure. Two callers use it in two coordinate spaces: the GPX import projects
 * lat/lon to metres and asks for a 2 m bound on how far the stored line may sit
 * from the real road; the map component projects to pixels and asks for half a
 * pixel, because a route drawn at HUD size has tens of thousands of points and
 * `react-native-svg` should not be handed all of them.
 */

/** A point in any 2-D space — metres for import, pixels for display. */
export interface Point2 {
  x: number;
  y: number;
}

/** Max deviation, in metres, between the stored route and the real road. */
export const ROUTE_SIMPLIFY_TOLERANCE_M = 2;

/** Hard ceiling on stored points. Tolerance doubles until the route fits. */
export const MAX_ROUTE_POINTS = 30_000;

/** Perpendicular distance from `p` to the segment `a`–`b`, not to the line. */
const perpendicularDistance = (p: Point2, a: Point2, b: Point2): number => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;

  // A repeated trackpoint gives the segment no direction; fall back to the
  // point distance rather than dividing by zero.
  if (lengthSq === 0) return Math.hypot(p.x - a.x, p.y - a.y);

  const t = Math.max(
    0,
    Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSq),
  );

  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
};

/**
 * Indices of the points worth keeping, ascending.
 *
 * Indices rather than points, because the caller holds data this function knows
 * nothing about: an imported route carries elevation and cumulative distance
 * per point, and a survivor must keep the exact values it had in the raw track.
 * Returning indices is what lets the course's distance domain survive
 * simplification unchanged.
 *
 * `tolerance` is a max-deviation bound in the input's own units — no discarded
 * point lies further than it from the retained line.
 */
export function simplifyIndices(points: Point2[], tolerance: number): number[] {
  if (points.length <= 2) return points.map((_, index) => index);

  const keep = new Array<boolean>(points.length).fill(false);
  keep[0] = true;
  keep[points.length - 1] = true;

  // An explicit stack rather than recursion. A dense city GPX runs to hundreds
  // of thousands of points, and the recursive form overflows the JS stack on
  // the near-straight case where each split peels one point off an end.
  const stack: [number, number][] = [[0, points.length - 1]];

  while (stack.length > 0) {
    const [first, last] = stack.pop()!;

    let worstIndex = -1;
    let worstDistance = tolerance;

    for (let i = first + 1; i < last; i++) {
      const distance = perpendicularDistance(
        points[i],
        points[first],
        points[last],
      );
      if (distance > worstDistance) {
        worstDistance = distance;
        worstIndex = i;
      }
    }

    if (worstIndex === -1) continue;

    keep[worstIndex] = true;
    stack.push([first, worstIndex], [worstIndex, last]);
  }

  const indices: number[] = [];
  for (let i = 0; i < keep.length; i++) {
    if (keep[i]) indices.push(i);
  }

  return indices;
}

/**
 * Simplify to at most `maxPoints`, doubling the tolerance until it fits.
 *
 * Returns the tolerance actually used so the import can tell the rider its
 * route was coarsened, rather than silently degrading it. Two points is the
 * floor no tolerance can go below, which is what stops an impossible cap from
 * looping forever.
 */
export function simplifyWithin(
  points: Point2[],
  tolerance: number,
  maxPoints: number,
): { indices: number[]; toleranceUsed: number } {
  let toleranceUsed = tolerance;
  let indices = simplifyIndices(points, toleranceUsed);

  while (indices.length > maxPoints && indices.length > 2) {
    toleranceUsed *= 2;
    indices = simplifyIndices(points, toleranceUsed);
  }

  return { indices, toleranceUsed };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest courses/route/__tests__/simplify.test.ts`
Expected: PASS — 11 tests

- [ ] **Step 5: Add `RoutePoint` to `utilities/types.ts`**

Insert directly above `export interface Course` (currently `utilities/types.ts:245`):

```ts
/**
 * One real-world point on an imported route, placed in the course's own
 * distance domain.
 *
 * `distanceM` is the cumulative distance this point had in the raw GPX track,
 * carried through simplification untouched. That is what lets the reducer's
 * virtual `distanceM` index the route with no rescaling.
 */
export interface RoutePoint {
  lat: number;
  lon: number;
  eleM: number;
  /** Metres from the start line. Shares the domain CourseSegment distances sum to. */
  distanceM: number;
}
```

Then add this field to `Course`, directly after `segments`:

```ts
  /** The real-world line. Present only on GPX imports; absent means no map. */
  route?: RoutePoint[];
```

- [ ] **Step 6: Add the glossary entry**

In the root `CLAUDE.md` Glossary block, insert after the **course** entry:

```markdown
- **route** — the real-world line an imported GPX course was flown from: coordinates and
  altitude, placed in the course's own distance domain. Only imported courses have one.
  `utilities/types.ts#RoutePoint`
```

- [ ] **Step 7: Verify the whole suite and types**

Run: `npm test && npm run typecheck`
Expected: PASS both. The glossary test must resolve the new `utilities/types.ts#RoutePoint` citation.

- [ ] **Step 8: Commit**

```bash
git add courses/route/simplify.ts courses/route/__tests__/simplify.test.ts utilities/types.ts CLAUDE.md
git commit -m "feat(course): add route simplification and the RoutePoint type"
```

---

### Task 2: Route codec

A route at 2 m tolerance runs to 8–15k points on a 100 km ride. As a Firestore struct array that is roughly 60 B/point and breaches the 1 MB document ceiling, which would force a chunked subcollection and a second read before the ride can start. Delta plus zigzag varint, five bits per ASCII character — the Google encoded-polyline scheme generalised to four channels — brings it to about 6 B/point.

**Files:**
- Create: `courses/route/encode.ts`
- Create: `courses/route/__tests__/encode.test.ts`

**Interfaces:**
- Consumes: `RoutePoint` from `utilities/types.ts` (Task 1).
- Produces:
  - `class RouteDecodeError extends Error`
  - `encodeRoute(points: RoutePoint[]): string`
  - `decodeRoute(text: string): RoutePoint[]`

- [ ] **Step 1: Write the failing test**

Create `courses/route/__tests__/encode.test.ts`:

```ts
import {
  decodeRoute,
  encodeRoute,
  RouteDecodeError,
} from "@/courses/route/encode";
import type { RoutePoint } from "@/utilities/types";

const point = (over: Partial<RoutePoint> = {}): RoutePoint => ({
  lat: 45.061234,
  lon: 6.402145,
  eleM: 1847.2,
  distanceM: 0,
  ...over,
});

describe("encodeRoute / decodeRoute", () => {
  it("round-trips an empty route", () => {
    expect(encodeRoute([])).toBe("");
    expect(decodeRoute("")).toEqual([]);
  });

  it("round-trips a single point within the storage quantum", () => {
    const decoded = decodeRoute(encodeRoute([point()]));

    expect(decoded).toHaveLength(1);
    expect(decoded[0].lat).toBeCloseTo(45.061234, 6);
    expect(decoded[0].lon).toBeCloseTo(6.402145, 6);
    expect(decoded[0].eleM).toBeCloseTo(1847.2, 1);
    expect(decoded[0].distanceM).toBeCloseTo(0, 1);
  });

  it("round-trips a climbing route to within 0.11 m of position", () => {
    const route: RoutePoint[] = Array.from({ length: 200 }, (_, i) => ({
      lat: 45.0612 + i * 0.00004,
      lon: 6.4021 + i * 0.00002,
      eleM: 1200 + i * 1.4,
      distanceM: i * 5,
    }));

    const decoded = decodeRoute(encodeRoute(route));

    expect(decoded).toHaveLength(200);
    decoded.forEach((got, i) => {
      // 1e-6 degrees is about 0.11 m of latitude.
      expect(got.lat).toBeCloseTo(route[i].lat, 6);
      expect(got.lon).toBeCloseTo(route[i].lon, 6);
      expect(got.eleM).toBeCloseTo(route[i].eleM, 1);
      expect(got.distanceM).toBeCloseTo(route[i].distanceM, 1);
    });
  });

  it("round-trips negative coordinates and descending elevation", () => {
    const route: RoutePoint[] = [
      { lat: -33.8688, lon: 151.2093, eleM: 40.5, distanceM: 0 },
      { lat: -33.8695, lon: 151.209, eleM: 12.1, distanceM: 82.4 },
      { lat: -33.8701, lon: 151.2084, eleM: 3.0, distanceM: 161.9 },
    ];

    const decoded = decodeRoute(encodeRoute(route));

    decoded.forEach((got, i) => {
      expect(got.lat).toBeCloseTo(route[i].lat, 6);
      expect(got.lon).toBeCloseTo(route[i].lon, 6);
      expect(got.eleM).toBeCloseTo(route[i].eleM, 1);
      expect(got.distanceM).toBeCloseTo(route[i].distanceM, 1);
    });
  });

  it("stays near six bytes a point at realistic spacing", () => {
    const route: RoutePoint[] = Array.from({ length: 1000 }, (_, i) => ({
      lat: 45.0612 + i * 0.00005,
      lon: 6.4021 + i * 0.00003,
      eleM: 1200 + i * 0.8,
      distanceM: i * 7,
    }));

    // Well under the ~60 B/point a Firestore struct array would cost.
    expect(encodeRoute(route).length / route.length).toBeLessThan(12);
  });

  it("rejects a truncated payload", () => {
    const text = encodeRoute([point(), point({ distanceM: 12.5 })]);

    expect(() => decodeRoute(text.slice(0, text.length - 1))).toThrow(
      RouteDecodeError,
    );
  });

  it("rejects a character below the encoding offset", () => {
    expect(() => decodeRoute("!!!!")).toThrow(RouteDecodeError);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest courses/route/__tests__/encode.test.ts`
Expected: FAIL — `Cannot find module '@/courses/route/encode'`

- [ ] **Step 3: Write minimal implementation**

Create `courses/route/encode.ts`:

```ts
import type { RoutePoint } from "@/utilities/types";

/**
 * A route as a Firestore-safe string.
 *
 * Four channels — latitude, longitude, elevation, cumulative distance — each
 * stored as a delta from the previous point, zigzagged so small negatives stay
 * small, then written as base-32 varint characters offset by 63 so every byte
 * is printable ASCII. This is Google's encoded-polyline scheme widened from two
 * channels to four.
 *
 * Quantisation is 1e-6 degrees (about 0.11 m) for position and 0.1 m for
 * elevation and distance — both an order of magnitude finer than the 2 m
 * simplification tolerance, so neither is the limiting error.
 */

/** A stored route that cannot be read back. Never shown to the rider. */
export class RouteDecodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RouteDecodeError";
  }
}

/** Degrees per stored unit of latitude and longitude. */
const COORD_SCALE = 1e6;
/** Metres per stored unit of elevation and distance. */
const METRE_SCALE = 10;

const writeSigned = (value: number, out: string[]): void => {
  // Zigzag: map signed to unsigned so a small negative costs one character,
  // not six.
  let remaining = value < 0 ? ~(value << 1) : value << 1;

  while (remaining >= 0x20) {
    out.push(String.fromCharCode((0x20 | (remaining & 0x1f)) + 63));
    remaining >>= 5;
  }

  out.push(String.fromCharCode(remaining + 63));
};

interface Cursor {
  index: number;
}

const readSigned = (text: string, cursor: Cursor): number => {
  let result = 0;
  let shift = 0;
  let chunk: number;

  do {
    if (cursor.index >= text.length) {
      throw new RouteDecodeError("Route data ended mid-value.");
    }

    chunk = text.charCodeAt(cursor.index) - 63;
    cursor.index += 1;

    if (chunk < 0) throw new RouteDecodeError("Route data is not valid.");

    result |= (chunk & 0x1f) << shift;
    shift += 5;
  } while (chunk >= 0x20);

  return result & 1 ? ~(result >> 1) : result >> 1;
};

export function encodeRoute(points: RoutePoint[]): string {
  const out: string[] = [];
  let lat = 0;
  let lon = 0;
  let ele = 0;
  let distance = 0;

  for (const point of points) {
    const nextLat = Math.round(point.lat * COORD_SCALE);
    const nextLon = Math.round(point.lon * COORD_SCALE);
    const nextEle = Math.round(point.eleM * METRE_SCALE);
    const nextDistance = Math.round(point.distanceM * METRE_SCALE);

    writeSigned(nextLat - lat, out);
    writeSigned(nextLon - lon, out);
    writeSigned(nextEle - ele, out);
    writeSigned(nextDistance - distance, out);

    lat = nextLat;
    lon = nextLon;
    ele = nextEle;
    distance = nextDistance;
  }

  return out.join("");
}

export function decodeRoute(text: string): RoutePoint[] {
  const cursor: Cursor = { index: 0 };
  const points: RoutePoint[] = [];

  let lat = 0;
  let lon = 0;
  let ele = 0;
  let distance = 0;

  while (cursor.index < text.length) {
    lat += readSigned(text, cursor);
    lon += readSigned(text, cursor);
    ele += readSigned(text, cursor);
    distance += readSigned(text, cursor);

    points.push({
      lat: lat / COORD_SCALE,
      lon: lon / COORD_SCALE,
      eleM: ele / METRE_SCALE,
      distanceM: distance / METRE_SCALE,
    });
  }

  return points;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest courses/route/__tests__/encode.test.ts`
Expected: PASS — 7 tests

- [ ] **Step 5: Commit**

```bash
git add courses/route/encode.ts courses/route/__tests__/encode.test.ts
git commit -m "feat(course): encode a route as a delta-varint string"
```

---

### Task 3: Route lookup

Turns a distance along the course into a place on the route, and cuts the window the follow view draws.

**Files:**
- Create: `courses/route/lookup.ts`
- Create: `courses/route/__tests__/lookup.test.ts`

**Interfaces:**
- Consumes: `RoutePoint` from `utilities/types.ts` (Task 1).
- Produces:
  - `interface RouteBounds { minLat: number; maxLat: number; minLon: number; maxLon: number }`
  - `routePointAt(route: RoutePoint[], distanceM: number): RoutePoint | null`
  - `routeSlice(route: RoutePoint[], centreM: number, radiusM: number): RoutePoint[]`
  - `routeBounds(route: RoutePoint[]): RouteBounds | null`

- [ ] **Step 1: Write the failing test**

Create `courses/route/__tests__/lookup.test.ts`:

```ts
import {
  routeBounds,
  routePointAt,
  routeSlice,
} from "@/courses/route/lookup";
import type { RoutePoint } from "@/utilities/types";

/**
 * A route due north, one point every 100 m, climbing 10 m each step. Latitude
 * is arbitrary but evenly spaced, so interpolation is exactly checkable.
 */
const ladder = (count: number): RoutePoint[] =>
  Array.from({ length: count }, (_, i) => ({
    lat: 45 + i * 0.001,
    lon: 7,
    eleM: i * 10,
    distanceM: i * 100,
  }));

describe("routePointAt", () => {
  it("returns null for an empty route", () => {
    expect(routePointAt([], 0)).toBeNull();
  });

  it("returns the first point at or before the start", () => {
    const route = ladder(5);

    expect(routePointAt(route, 0)).toEqual(route[0]);
    expect(routePointAt(route, -50)).toEqual(route[0]);
  });

  it("clamps past the end to the final point", () => {
    const route = ladder(5);

    expect(routePointAt(route, 400)).toEqual(route[4]);
    expect(routePointAt(route, 99_999)).toEqual(route[4]);
  });

  it("returns a stored point exactly when the distance lands on one", () => {
    const route = ladder(5);

    expect(routePointAt(route, 200)).toEqual(route[2]);
  });

  it("interpolates between two stored points", () => {
    const got = routePointAt(ladder(5), 250)!;

    expect(got.lat).toBeCloseTo(45.0025, 9);
    expect(got.lon).toBe(7);
    expect(got.eleM).toBeCloseTo(25, 9);
    expect(got.distanceM).toBe(250);
  });

  it("survives two points sharing a distance", () => {
    const route: RoutePoint[] = [
      { lat: 45, lon: 7, eleM: 0, distanceM: 0 },
      { lat: 46, lon: 7, eleM: 0, distanceM: 0 },
      { lat: 47, lon: 7, eleM: 0, distanceM: 100 },
    ];

    expect(routePointAt(route, 0)).toEqual(route[0]);
  });
});

describe("routeSlice", () => {
  it("returns an empty slice for an empty route", () => {
    expect(routeSlice([], 100, 50)).toEqual([]);
  });

  it("returns the whole route when the window covers it", () => {
    const route = ladder(5);

    expect(routeSlice(route, 200, 1000)).toEqual(route);
  });

  it("cuts a window centred on the rider", () => {
    const slice = routeSlice(ladder(11), 500, 200);

    expect(slice[0].distanceM).toBe(300);
    expect(slice[slice.length - 1].distanceM).toBe(700);
    expect(slice).toHaveLength(5);
  });

  it("interpolates the endpoints rather than snapping to stored points", () => {
    const slice = routeSlice(ladder(11), 550, 120);

    expect(slice[0].distanceM).toBe(430);
    expect(slice[0].eleM).toBeCloseTo(43, 9);
    expect(slice[slice.length - 1].distanceM).toBe(670);
    expect(slice[slice.length - 1].eleM).toBeCloseTo(67, 9);
  });

  it("truncates at the start rather than sliding the window", () => {
    const slice = routeSlice(ladder(11), 50, 200);

    expect(slice[0].distanceM).toBe(0);
    expect(slice[slice.length - 1].distanceM).toBe(250);
  });

  it("truncates at the finish rather than sliding the window", () => {
    const slice = routeSlice(ladder(11), 950, 200);

    expect(slice[0].distanceM).toBe(750);
    expect(slice[slice.length - 1].distanceM).toBe(1000);
  });
});

describe("routeBounds", () => {
  it("returns null for an empty route", () => {
    expect(routeBounds([])).toBeNull();
  });

  it("spans every point", () => {
    const route: RoutePoint[] = [
      { lat: 45, lon: 7, eleM: 0, distanceM: 0 },
      { lat: 46, lon: 6, eleM: 0, distanceM: 100 },
      { lat: 44, lon: 8, eleM: 0, distanceM: 200 },
    ];

    expect(routeBounds(route)).toEqual({
      minLat: 44,
      maxLat: 46,
      minLon: 6,
      maxLon: 8,
    });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest courses/route/__tests__/lookup.test.ts`
Expected: FAIL — `Cannot find module '@/courses/route/lookup'`

- [ ] **Step 3: Write minimal implementation**

Create `courses/route/lookup.ts`:

```ts
import type { RoutePoint } from "@/utilities/types";

/** The latitude and longitude extent of a route, for fitting it to a box. */
export interface RouteBounds {
  minLat: number;
  maxLat: number;
  minLon: number;
  maxLon: number;
}

/** Index of the last point at or before `distanceM`. */
const indexAt = (route: RoutePoint[], distanceM: number): number => {
  let low = 0;
  let high = route.length - 1;

  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (route[mid].distanceM <= distanceM) low = mid;
    else high = mid - 1;
  }

  return low;
};

const interpolate = (
  a: RoutePoint,
  b: RoutePoint,
  distanceM: number,
): RoutePoint => {
  const span = b.distanceM - a.distanceM;
  // Two trackpoints can share a distance when a GPX repeats a position.
  const t = span <= 0 ? 0 : (distanceM - a.distanceM) / span;

  return {
    lat: a.lat + t * (b.lat - a.lat),
    lon: a.lon + t * (b.lon - a.lon),
    eleM: a.eleM + t * (b.eleM - a.eleM),
    distanceM,
  };
};

/**
 * Where the rider is, for a distance along the course.
 *
 * Clamped at both ends: the reducer clamps its own distance to the course
 * total, and a finishing tick that overshoots should put the marker on the
 * finish rather than off the end of the line.
 */
export function routePointAt(
  route: RoutePoint[],
  distanceM: number,
): RoutePoint | null {
  if (route.length === 0) return null;

  const first = route[0];
  const last = route[route.length - 1];
  if (distanceM <= first.distanceM) return { ...first };
  if (distanceM >= last.distanceM) return { ...last };

  const index = indexAt(route, distanceM);
  return interpolate(route[index], route[index + 1], distanceM);
}

/**
 * The stretch of route within `radiusM` either side of the rider, along the
 * road rather than as the crow flies.
 *
 * Arc length is the right primitive here: it yields one contiguous run, and it
 * does not drag in a switchback that happens to pass a few hundred metres away.
 * The two endpoints are interpolated so the window edge sits exactly where it
 * should, which is what keeps the view's scale steady as the rider moves
 * between stored points. Near either end the window truncates rather than
 * sliding, so the marker sits off-centre and honestly shows the rider is close
 * to the start or the finish.
 */
export function routeSlice(
  route: RoutePoint[],
  centreM: number,
  radiusM: number,
): RoutePoint[] {
  if (route.length === 0) return [];

  const startM = Math.max(route[0].distanceM, centreM - radiusM);
  const endM = Math.min(route[route.length - 1].distanceM, centreM + radiusM);

  const head = routePointAt(route, startM)!;
  const tail = routePointAt(route, endM)!;
  if (endM <= startM) return [head];

  // Linear over the whole route rather than a second binary search. At the
  // scale this runs — tens of thousands of points, once per rendered frame —
  // the scan is microseconds, and it cannot get an endpoint boundary wrong.
  const middle = route.filter(
    (point) => point.distanceM > startM && point.distanceM < endM,
  );

  return [head, ...middle, tail];
}

export function routeBounds(route: RoutePoint[]): RouteBounds | null {
  if (route.length === 0) return null;

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;

  for (const point of route) {
    if (point.lat < minLat) minLat = point.lat;
    if (point.lat > maxLat) maxLat = point.lat;
    if (point.lon < minLon) minLon = point.lon;
    if (point.lon > maxLon) maxLon = point.lon;
  }

  return { minLat, maxLat, minLon, maxLon };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest courses/route/__tests__/lookup.test.ts`
Expected: PASS — 14 tests

- [ ] **Step 5: Commit**

```bash
git add courses/route/lookup.ts courses/route/__tests__/lookup.test.ts
git commit -m "feat(course): look up a place on a route by distance"
```

---

### Task 4: Build the route during GPX import

The adapter between the GPX pipeline and `courses/route/`. It projects lat/lon to a local metre plane so the simplifier's tolerance means metres, then maps survivors back to `RoutePoint`s carrying their original cumulative distance.

**Files:**
- Create: `courses/gpx/toRoute.ts`
- Create: `courses/gpx/__tests__/toRoute.test.ts`
- Modify: `courses/gpx/import.ts`
- Modify: `courses/gpx/__tests__/import.test.ts`

**Interfaces:**
- Consumes: `simplifyWithin`, `ROUTE_SIMPLIFY_TOLERANCE_M`, `MAX_ROUTE_POINTS`, `Point2` (Task 1); `TrackPoint`, `cumulativeDistanceM` from `courses/gpx/geo.ts`.
- Produces:
  - `interface RouteBuild { route: RoutePoint[]; toleranceUsedM: number }`
  - `toRoute(points: TrackPoint[]): RouteBuild`
  - `GpxImportResult.course.route` populated.

- [ ] **Step 1: Write the failing test**

Create `courses/gpx/__tests__/toRoute.test.ts`:

```ts
import type { TrackPoint } from "@/courses/gpx/geo";
import { toRoute } from "@/courses/gpx/toRoute";
import { ROUTE_SIMPLIFY_TOLERANCE_M } from "@/courses/route/simplify";

/** One degree of latitude is ~111194.9 m, so this spaces points in metres. */
const DEG_PER_M = 1 / 111194.9;

/** Points due north of each other, `spacingM` apart, at a constant elevation. */
const ladder = (count: number, spacingM: number): TrackPoint[] =>
  Array.from({ length: count }, (_, i) => ({
    lat: 45 + i * spacingM * DEG_PER_M,
    lon: 7,
    eleM: 100,
  }));

describe("toRoute", () => {
  it("keeps the first and last point of a straight run", () => {
    const points = ladder(50, 10);
    const { route } = toRoute(points);

    expect(route).toHaveLength(2);
    expect(route[0].lat).toBe(points[0].lat);
    expect(route[1].lat).toBe(points[49].lat);
  });

  it("carries each survivor's original cumulative distance", () => {
    const { route } = toRoute(ladder(50, 10));

    expect(route[0].distanceM).toBeCloseTo(0, 6);
    // 49 gaps of 10 m.
    expect(route[1].distanceM).toBeCloseTo(490, 1);
  });

  it("carries elevation through untouched", () => {
    const points: TrackPoint[] = [
      { lat: 45, lon: 7, eleM: 1200 },
      { lat: 45 + 500 * DEG_PER_M, lon: 7, eleM: 1247.5 },
    ];

    const { route } = toRoute(points);

    expect(route[0].eleM).toBe(1200);
    expect(route[1].eleM).toBe(1247.5);
  });

  it("keeps a bend that deviates further than the tolerance", () => {
    // A 500 m dogleg: the corner sits well past 2 m off the straight line.
    const points: TrackPoint[] = [
      { lat: 45, lon: 7, eleM: 100 },
      { lat: 45 + 250 * DEG_PER_M, lon: 7.004, eleM: 100 },
      { lat: 45 + 500 * DEG_PER_M, lon: 7, eleM: 100 },
    ];

    expect(toRoute(points).route).toHaveLength(3);
  });

  it("reports the default tolerance when the cap does not bite", () => {
    expect(toRoute(ladder(50, 10)).toleranceUsedM).toBe(
      ROUTE_SIMPLIFY_TOLERANCE_M,
    );
  });

  it("scales longitude by latitude so a route is not sheared", () => {
    // At 60 degrees north a degree of longitude is half a degree of latitude on
    // the ground, so this east-west zigzag deviates ~1.4 m — inside tolerance,
    // and only correct projection makes it so.
    const points: TrackPoint[] = [
      { lat: 60, lon: 7, eleM: 100 },
      { lat: 60 + 100 * DEG_PER_M, lon: 7.00005, eleM: 100 },
      { lat: 60 + 200 * DEG_PER_M, lon: 7, eleM: 100 },
    ];

    expect(toRoute(points).route).toHaveLength(2);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest courses/gpx/__tests__/toRoute.test.ts`
Expected: FAIL — `Cannot find module '@/courses/gpx/toRoute'`

- [ ] **Step 3: Write minimal implementation**

Create `courses/gpx/toRoute.ts`:

```ts
import { cumulativeDistanceM, type TrackPoint } from "@/courses/gpx/geo";
import {
  MAX_ROUTE_POINTS,
  ROUTE_SIMPLIFY_TOLERANCE_M,
  simplifyWithin,
  type Point2,
} from "@/courses/route/simplify";
import type { RoutePoint } from "@/utilities/types";

/** Metres per degree of latitude at the IUGG mean Earth radius. */
const M_PER_DEG_LAT = 111194.9;

/**
 * Project onto a local flat plane in metres, so the simplifier's tolerance is
 * in metres too.
 *
 * Longitude is scaled by the cosine of the route's own mid latitude. Holding
 * that constant across one route costs far less than the 2 m tolerance even on
 * a long north-south ride, and it is what stops a route at high latitude from
 * being sheared east-west before the simplifier ever sees it.
 */
const project = (points: TrackPoint[]): Point2[] => {
  const midLat =
    points.reduce((sum, point) => sum + point.lat, 0) / points.length;
  const lonScale = Math.cos((midLat * Math.PI) / 180);

  return points.map((point) => ({
    x: point.lon * M_PER_DEG_LAT * lonScale,
    y: point.lat * M_PER_DEG_LAT,
  }));
};

export interface RouteBuild {
  route: RoutePoint[];
  /** The tolerance actually used. Above the default when the point cap bit. */
  toleranceUsedM: number;
}

/**
 * A parsed GPX track to the route stored on the course.
 *
 * Survivors keep the cumulative distance they had in the raw track rather than
 * being remeasured along the simplified line, which would be shorter. That is
 * what makes `route.at(-1).distanceM` agree with the course's own total, and
 * lets the reducer's virtual distance index the route with no rescaling.
 */
export function toRoute(points: TrackPoint[]): RouteBuild {
  const cumulative = cumulativeDistanceM(points);
  const { indices, toleranceUsed } = simplifyWithin(
    project(points),
    ROUTE_SIMPLIFY_TOLERANCE_M,
    MAX_ROUTE_POINTS,
  );

  return {
    route: indices.map((index) => ({
      lat: points[index].lat,
      lon: points[index].lon,
      eleM: points[index].eleM,
      distanceM: cumulative[index],
    })),
    toleranceUsedM: toleranceUsed,
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest courses/gpx/__tests__/toRoute.test.ts`
Expected: PASS — 6 tests

- [ ] **Step 5: Write the failing import test**

Append to `courses/gpx/__tests__/import.test.ts`:

The file already defines `gpxFixture(elevations, spacingM, meta?)` and a `climb` constant (2 km climbing 100 m). Use them — do not add new fixtures.

```ts
describe("importGpx route", () => {
  it("attaches a route whose final distance is the course total", () => {
    const { course } = importGpx(climb, "climb.gpx");
    const total = course.segments.reduce(
      (sum, segment) => sum + segment.distanceM,
      0,
    );

    expect(course.route).toBeDefined();
    expect(course.route!.at(-1)!.distanceM).toBeCloseTo(total, 6);
  });

  it("starts the route at the start line", () => {
    const { course } = importGpx(climb, "climb.gpx");

    expect(course.route![0].distanceM).toBeCloseTo(0, 6);
  });

  it("carries latitude and elevation through from the track", () => {
    const { course } = importGpx(climb, "climb.gpx");

    expect(course.route![0].lat).toBeCloseTo(45, 9);
    expect(course.route![0].eleM).toBe(0);
    expect(course.route!.at(-1)!.eleM).toBe(100);
  });

  it("collapses a straight climb to its two endpoints", () => {
    // Every point of `climb` is due north at a constant grade, so nothing in
    // between deviates from the straight line by 2 m.
    const { course } = importGpx(climb, "climb.gpx");

    expect(course.route).toHaveLength(2);
  });

  it("says nothing about coarsening when the point cap does not bite", () => {
    const { notices } = importGpx(climb, "climb.gpx");

    expect(notices.some((notice) => notice.includes("coarser"))).toBe(false);
  });
});
```

- [ ] **Step 6: Run test to verify it fails**

Run: `npx jest courses/gpx/__tests__/import.test.ts`
Expected: FAIL — `expect(received).toBeDefined()` — `course.route` is undefined

- [ ] **Step 7: Wire the route into `importGpx`**

In `courses/gpx/import.ts`, add the import:

```ts
import { toRoute } from "@/courses/gpx/toRoute";
import { ROUTE_SIMPLIFY_TOLERANCE_M } from "@/courses/route/simplify";
```

Replace the body of `importGpx` from `const parsed` through the `return` with:

```ts
  const parsed = parseGpx(gpxText);
  const samples = sampleGrades(parsed.points);
  const segments = mergeSamples(samples);
  const { route, toleranceUsedM } = toRoute(parsed.points);

  const clampedCount = samples.filter((sample) => sample.clamped).length;
  const notices: string[] = [];

  if (clampedCount > 0) {
    notices.push(
      `${clampedCount} of ${samples.length} stretches were clamped to ${MAX_IMPORTED_GRADE_PCT}%.`,
    );
  }

  if (toleranceUsedM > ROUTE_SIMPLIFY_TOLERANCE_M) {
    notices.push(
      `This route has more detail than the map stores, so it was drawn coarser — to within ${Math.round(toleranceUsedM)} m of the road.`,
    );
  }

  return {
    course: {
      id: "",
      name: parsed.name ?? stripExtension(fileName),
      description: parsed.description,
      archetype: archetypeFor(segments),
      source: "user",
      segments,
      route,
    },
    notices,
  };
```

- [ ] **Step 8: Run test to verify it passes**

Run: `npx jest courses/gpx/`
Expected: PASS — all GPX suites, including the pre-existing clamp-notice test

- [ ] **Step 9: Commit**

```bash
git add courses/gpx/toRoute.ts courses/gpx/__tests__/toRoute.test.ts courses/gpx/import.ts courses/gpx/__tests__/import.test.ts
git commit -m "feat(course): keep the real-world line when importing a GPX"
```

---

### Task 5: Persist the route

`services/courses.ts` owns the codec because encoding is a storage concern — `courses/`, `hooks/` and `components/` only ever see points.

**Files:**
- Modify: `services/courses.ts`
- Create: `services/__tests__/courses.test.ts`

**Interfaces:**
- Consumes: `encodeRoute`, `decodeRoute`, `RouteDecodeError` (Task 2); `Course.route` (Task 1).
- Produces: no new exports. `saveUserCourse` writes `route` as a string; `listUserCourses` and `getUserCourse` return it as points.

- [ ] **Step 1: Write the failing test**

Create `services/__tests__/courses.test.ts`. `services/courses.ts` only reaches Firestore through `userDoc()`, plus `firestore.FieldValue.serverTimestamp()` — so both mocks are small. `jest.mock` calls must sit above the imports, as they do in `services/__tests__/rideSamples.test.ts`.

```ts
jest.mock('@react-native-firebase/firestore', () => ({
  __esModule: true,
  default: { FieldValue: { serverTimestamp: () => '<server-timestamp>' } },
}));

const setMock = jest.fn(async () => {});
const getMock = jest.fn(async () => ({
  exists: () => false,
  data: () => undefined,
}));

jest.mock('@/services/userDoc', () => ({
  userDoc: () => ({
    collection: () => ({
      doc: (id?: string) => ({
        id: id ?? 'generated-id',
        set: setMock,
        get: getMock,
      }),
    }),
  }),
}));

import { encodeRoute } from '@/courses/route/encode';
import { getUserCourse, saveUserCourse } from '@/services/courses';
import type { Course, RoutePoint } from '@/utilities/types';

const route: RoutePoint[] = [
  { lat: 45.0612, lon: 6.4021, eleM: 1200, distanceM: 0 },
  { lat: 45.0625, lon: 6.4038, eleM: 1247.5, distanceM: 210.4 },
];

const course = (over: Partial<Course> = {}): Course => ({
  id: 'course-1',
  name: 'Col du Fake',
  description: '',
  archetype: 'climb',
  source: 'user',
  segments: [{ id: 's0', name: 'Climb 1', distanceM: 210.4, gradePct: 8.2 }],
  ...over,
});

/** The payload of the most recent `set`. */
const lastSetPayload = (): Record<string, unknown> =>
  setMock.mock.calls.at(-1)![0] as unknown as Record<string, unknown>;

/** Make the next `get` resolve with this document. */
const givenStoredCourse = (stored: Record<string, unknown>): void => {
  getMock.mockResolvedValueOnce({
    exists: () => true,
    data: () => stored,
  } as never);
};

beforeEach(() => {
  setMock.mockClear();
  getMock.mockClear();
});

describe('saveUserCourse', () => {
  it('writes the route as an encoded string, not an array', async () => {
    await saveUserCourse(course({ route }));

    const payload = lastSetPayload();
    expect(typeof payload.route).toBe('string');
    expect(payload.route).toBe(encodeRoute(route));
  });

  it('omits route entirely for a course without one', async () => {
    await saveUserCourse(course());

    expect('route' in lastSetPayload()).toBe(false);
  });

  it('omits route for an empty array rather than writing an empty string', async () => {
    await saveUserCourse(course({ route: [] }));

    expect('route' in lastSetPayload()).toBe(false);
  });
});

describe('getUserCourse', () => {
  it('decodes a stored route back to points', async () => {
    givenStoredCourse({ ...course(), route: encodeRoute(route) });

    const loaded = await getUserCourse('course-1');

    expect(loaded!.route).toHaveLength(2);
    expect(loaded!.route![1].lat).toBeCloseTo(45.0625, 6);
    expect(loaded!.route![1].distanceM).toBeCloseTo(210.4, 1);
  });

  it('returns a course with no route unchanged', async () => {
    givenStoredCourse(course());

    const loaded = await getUserCourse('course-1');

    expect(loaded!.route).toBeUndefined();
    expect(loaded!.name).toBe('Col du Fake');
  });

  it('drops an unreadable route rather than failing the whole course', async () => {
    givenStoredCourse({ ...course(), route: '!!!not-a-route!!!' });

    const loaded = await getUserCourse('course-1');

    expect(loaded!.route).toBeUndefined();
    expect(loaded!.name).toBe('Col du Fake');
  });
});
```

Implement `lastSetPayload()` and `givenStoredCourse()` as local helpers over the Firestore mock — `lastSetPayload` returns the first argument of the most recent `set` call; `givenStoredCourse` makes the next `doc().get()` resolve with `{ exists: () => true, data: () => stored }`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest services/__tests__/courses.test.ts`
Expected: FAIL — `expect(typeof payload.route).toBe('string')` receives `undefined`

- [ ] **Step 3: Write minimal implementation**

In `services/courses.ts`, add the import:

```ts
import { decodeRoute, encodeRoute } from "@/courses/route/encode";
```

Replace `fromDoc` with:

```ts
/**
 * Raw Firestore data into the domain model. `source` is stamped rather than
 * trusted from the document: anything in this collection is the rider's own by
 * definition, and the grade cap keys off it.
 *
 * The route is stored encoded and handed back as points, so nothing above this
 * layer knows the codec exists. A route that will not decode is dropped rather
 * than thrown: the rider loses the map for that course, not the course.
 */
const fromDoc = (id: string, data: Record<string, unknown>): Course => {
  const { route: encoded, ...rest } = data;
  const course = { ...rest, id, source: "user" } as Course;

  if (typeof encoded === "string" && encoded !== "") {
    try {
      course.route = decodeRoute(encoded);
    } catch (e) {
      console.error("Failed to decode course route", id, e);
    }
  }

  return course;
};
```

In `saveUserCourse`, add below the existing `laps` guard:

```ts
  if (course.route?.length) payload.route = encodeRoute(course.route);
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest services/__tests__/courses.test.ts`
Expected: PASS — 6 tests

- [ ] **Step 5: Commit**

```bash
git add services/courses.ts services/__tests__/courses.test.ts
git commit -m "feat(course): store an imported route on the course document"
```

---

### Task 6: Sharpen the steep-grade notice

Independent of the route work. `importGpx` already warns when grades were clamped and `app/course/import.tsx:148` already renders it, but the wording reads identically whether the true pitch was 16% or 28%. This matters more now that the stored route carries the *real* altitude while the ridden grades are capped.

**Files:**
- Modify: `courses/gpx/sample.ts`
- Modify: `courses/gpx/__tests__/sample.test.ts`
- Modify: `courses/gpx/import.ts`
- Modify: `courses/gpx/__tests__/import.test.ts`

**Interfaces:**
- Consumes: nothing new.
- Produces: `GradeSample.rawPct: number` — the unclamped grade.

- [ ] **Step 1: Write the failing test**

Append to `courses/gpx/__tests__/sample.test.ts`, inside the existing `describe("sampleGrades", ...)`:

```ts
  it("keeps the unclamped grade alongside the clamped one", () => {
    // Each 100 m gains 25 m: a 25% grade, well past the cap.
    const samples = sampleGrades(ladder([0, 25, 50], 100));

    expect(samples[0].gradePct).toBe(15);
    expect(samples[0].rawPct).toBeCloseTo(25, 3);
  });

  it("keeps the raw grade on a descent too", () => {
    const samples = sampleGrades(ladder([50, 25, 0], 100));

    expect(samples[0].gradePct).toBe(-15);
    expect(samples[0].rawPct).toBeCloseTo(-25, 3);
  });

  it("matches the clamped grade when nothing was clamped", () => {
    const samples = sampleGrades(ladder([0, 12, 24], 100));

    expect(samples[0].rawPct).toBeCloseTo(samples[0].gradePct, 9);
  });
```

Append to `courses/gpx/__tests__/import.test.ts`:

Use the file's existing `gpxFixture(elevations, spacingM)` helper. The route must clear `MIN_ROUTE_DISTANCE_M = 500`, so these fixtures run to 600 m.

```ts
describe("importGpx steep-grade notice", () => {
  it("names the steepest real grade behind the cap", () => {
    // 600 m: two 100 m stretches at 25%, then four inside the cap.
    const gpx = gpxFixture([0, 25, 50, 55, 60, 65, 70], 100);

    const { notices } = importGpx(gpx, "steep.gpx");

    expect(notices[0]).toBe(
      "2 of 6 stretches hit 15%, the cap for imported courses. " +
        "The steepest is really 25.0%.",
    );
  });

  it("reports a steep descent with its sign", () => {
    const gpx = gpxFixture([70, 45, 20, 15, 10, 5, 0], 100);

    const { notices } = importGpx(gpx, "steep.gpx");

    expect(notices[0]).toContain("The steepest is really -25.0%.");
  });

  it("says nothing when no stretch was clamped", () => {
    const gpx = gpxFixture([0, 5, 10, 15, 20, 25, 30], 100);

    expect(importGpx(gpx, "gentle.gpx").notices).toEqual([]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest courses/gpx/__tests__/sample.test.ts courses/gpx/__tests__/import.test.ts`
Expected: FAIL — `rawPct` is undefined; the notice string does not match

- [ ] **Step 3: Add `rawPct` to `GradeSample`**

In `courses/gpx/sample.ts`, extend the interface:

```ts
export interface GradeSample {
  distanceM: number;
  gradePct: number;
  /** The grade before clamping. Equal to `gradePct` when nothing was clamped. */
  rawPct: number;
  /** True when the raw grade was steeper than the cap and had to be pulled in. */
  clamped: boolean;
}
```

and add `rawPct` to the pushed sample, directly after `distanceM`:

```ts
    samples.push({
      distanceM,
      rawPct,
      gradePct: clamped
        ? Math.sign(rawPct) * MAX_IMPORTED_GRADE_PCT
        : rawPct,
      clamped,
    });
```

- [ ] **Step 4: Rewrite the notice in `importGpx`**

In `courses/gpx/import.ts`, replace the `clampedCount` block written in Task 4 with:

```ts
  const clamped = samples.filter((sample) => sample.clamped);
  const notices: string[] = [];

  if (clamped.length > 0) {
    // Signed, so a clamped descent reads as a descent. The steepest is the one
    // furthest from flat in either direction.
    const steepest = clamped.reduce((worst, sample) =>
      Math.abs(sample.rawPct) > Math.abs(worst.rawPct) ? sample : worst,
    );

    notices.push(
      `${clamped.length} of ${samples.length} stretches hit ${MAX_IMPORTED_GRADE_PCT}%, ` +
        `the cap for imported courses. ` +
        `The steepest is really ${steepest.rawPct.toFixed(1)}%.`,
    );
  }
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npx jest courses/gpx/`
Expected: PASS — all GPX suites

- [ ] **Step 6: Commit**

```bash
git add courses/gpx/sample.ts courses/gpx/__tests__/sample.test.ts courses/gpx/import.ts courses/gpx/__tests__/import.test.ts
git commit -m "feat(course): name the real grade behind a clamped import"
```

---

### Task 7: The map component

Built the way `CourseProfileChart` is — read `components/course/CourseProfileChart.tsx` first and follow it: a pure geometry function that a test can assert exactly, then a thin `<Svg>` over it.

**Files:**
- Create: `components/course/CourseMap.tsx`
- Create: `components/course/__tests__/CourseMap.test.tsx`

**Interfaces:**
- Consumes: `routeBounds`, `routePointAt`, `routeSlice` (Task 3); `simplifyIndices`, `Point2` (Task 1); `RoutePoint` (Task 1).
- Produces:
  - `const FOLLOW_RADIUS_M = 2000`
  - `const DISPLAY_TOLERANCE_PX = 0.5`
  - `interface MapGeometry { path: string; marker: { x: number; y: number } | null }`
  - `courseMapGeometry(points, distanceM, width, height): MapGeometry`
  - `CourseMap({ route, distanceM, followRadiusM, width, height })` — default export and named

- [ ] **Step 1: Write the failing test**

Create `components/course/__tests__/CourseMap.test.tsx`:

```tsx
import { render } from "@testing-library/react-native";
import React from "react";

import {
  CourseMap,
  courseMapGeometry,
  DISPLAY_TOLERANCE_PX,
  FOLLOW_RADIUS_M,
} from "@/components/course/CourseMap";
import { routeSlice } from "@/courses/route/lookup";
import type { RoutePoint } from "@/utilities/types";

/** A route due east along the equator, one point every 100 m of distance. */
const eastward = (count: number): RoutePoint[] =>
  Array.from({ length: count }, (_, i) => ({
    lat: 0,
    lon: i * 0.001,
    eleM: 0,
    distanceM: i * 100,
  }));

describe("courseMapGeometry", () => {
  it("draws nothing for an empty route", () => {
    expect(courseMapGeometry([], 0, 300, 90)).toEqual({
      path: "",
      marker: null,
    });
  });

  it("draws nothing for a single point", () => {
    expect(courseMapGeometry(eastward(1), 0, 300, 90).path).toBe("");
  });

  it("fits a straight route across the frame inside the padding", () => {
    const { path } = courseMapGeometry(eastward(2), undefined, 300, 90);

    // 6 px padding either side of a 300 px frame.
    expect(path).toBe("M 6.00 45.00 L 294.00 45.00");
  });

  it("puts north at the top", () => {
    const route: RoutePoint[] = [
      { lat: 0, lon: 0, eleM: 0, distanceM: 0 },
      { lat: 0.001, lon: 0, eleM: 0, distanceM: 111 },
    ];

    const { path } = courseMapGeometry(route, undefined, 90, 300);
    const [, startY, , endY] = path.match(/[\d.]+/g)!.map(Number);

    expect(endY).toBeLessThan(startY);
  });

  it("keeps a square route square rather than stretching it to the frame", () => {
    // A closed square: equal spans north-south and east-west at the equator.
    const route: RoutePoint[] = [
      { lat: 0, lon: 0, eleM: 0, distanceM: 0 },
      { lat: 0, lon: 0.001, eleM: 0, distanceM: 111 },
      { lat: 0.001, lon: 0.001, eleM: 0, distanceM: 222 },
      { lat: 0.001, lon: 0, eleM: 0, distanceM: 333 },
    ];

    const { path } = courseMapGeometry(route, undefined, 300, 90);
    const numbers = path.match(/[\d.]+/g)!.map(Number);
    const xs = numbers.filter((_, i) => i % 2 === 0);
    const ys = numbers.filter((_, i) => i % 2 === 1);

    // Both spans scale by the same factor, so the square stays square.
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(
      Math.max(...ys) - Math.min(...ys),
      6,
    );
  });

  it("places the marker at the rider's distance", () => {
    const { marker } = courseMapGeometry(eastward(3), 100, 300, 90);

    // Halfway along a 200 m route: the centre of the drawn line.
    expect(marker!.x).toBeCloseTo(150, 6);
  });

  it("omits the marker when no distance is given", () => {
    expect(courseMapGeometry(eastward(3), undefined, 300, 90).marker).toBeNull();
  });

  it("thins a route the renderer could not take", () => {
    // 5000 collinear points collapse to the two endpoints.
    const { path } = courseMapGeometry(eastward(5000), undefined, 300, 90);

    expect(path.split("L")).toHaveLength(2);
  });
});

describe("CourseMap", () => {
  it("renders nothing without a route", () => {
    const { queryByTestId } = render(<CourseMap route={[]} />);

    expect(queryByTestId("course-map")).toBeNull();
  });

  it("renders the line and the marker", () => {
    const { getByTestId } = render(
      <CourseMap route={eastward(10)} distanceM={400} />,
    );

    expect(getByTestId("course-map")).toBeTruthy();
    expect(getByTestId("course-map-marker")).toBeTruthy();
  });

  it("draws only the window when following", () => {
    // A 10 km route with the rider 2 km in — a fifth of the way along. In the
    // whole-route view the marker sits a fifth across the frame; in a +/-1 km
    // window it is dead centre, because the window is centred on the rider.
    const route = eastward(101);

    const whole = courseMapGeometry(route, 2000, 300, 90);
    const window = courseMapGeometry(
      routeSlice(route, 2000, 1000),
      2000,
      300,
      90,
    );

    expect(whole.marker!.x).toBeCloseTo(6 + 288 * 0.2, 6);
    expect(window.marker!.x).toBeCloseTo(150, 6);
  });
});

describe("constants", () => {
  it("pins the follow window and the display tolerance", () => {
    expect(FOLLOW_RADIUS_M).toBe(2000);
    expect(DISPLAY_TOLERANCE_PX).toBe(0.5);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest components/course/__tests__/CourseMap.test.tsx`
Expected: FAIL — `Cannot find module '@/components/course/CourseMap'`

- [ ] **Step 3: Write minimal implementation**

Create `components/course/CourseMap.tsx`:

```tsx
import React, { useMemo } from "react";
import Svg, { Circle, Path } from "react-native-svg";

import { HUD } from "@/constants/hud";
import { routeBounds, routePointAt, routeSlice } from "@/courses/route/lookup";
import { simplifyIndices, type Point2 } from "@/courses/route/simplify";
import type { RoutePoint } from "@/utilities/types";

/** Half the follow window, along the route. The one tuning knob. */
export const FOLLOW_RADIUS_M = 2000;

/** Max deviation, in pixels, when thinning a route for the renderer. */
export const DISPLAY_TOLERANCE_PX = 0.5;

/** Keeps the stroke and the marker off the frame edge. */
const PADDING_PX = 6;

export interface MapGeometry {
  /** SVG path of the visible line. Empty when there is nothing to draw. */
  path: string;
  marker: { x: number; y: number } | null;
}

/**
 * Geometry for the route map. Pure, so the layout can be asserted exactly in
 * tests — the same split `CourseProfileChart` uses.
 *
 * Whole-route and follow views both call this and differ only in which points
 * they hand it, so there is no mode flag and no branch here. Thinning runs
 * either way: on a whole route it is what keeps tens of thousands of path
 * commands away from `react-native-svg`, and on a 4 km slice it costs nothing
 * because almost every point already survives.
 */
export function courseMapGeometry(
  points: RoutePoint[],
  distanceM: number | undefined,
  width: number,
  height: number,
): MapGeometry {
  const bounds = routeBounds(points);
  if (!bounds || points.length < 2) return { path: "", marker: null };

  // Equirectangular about the visible mid-latitude. Longitude is scaled by
  // cos(lat) so a route is not stretched east-west away from the equator.
  const midLat = (bounds.minLat + bounds.maxLat) / 2;
  const lonScale = Math.cos((midLat * Math.PI) / 180);

  const spanX = (bounds.maxLon - bounds.minLon) * lonScale;
  const spanY = bounds.maxLat - bounds.minLat;

  const innerW = width - PADDING_PX * 2;
  const innerH = height - PADDING_PX * 2;

  // One scale for both axes, so the route keeps its real shape. A dead-straight
  // route has no span on one axis at all, hence the guards and the fallback.
  const fitted = Math.min(
    spanX > 0 ? innerW / spanX : Infinity,
    spanY > 0 ? innerH / spanY : Infinity,
  );
  const scale = Number.isFinite(fitted) ? fitted : 1;

  const offsetX = PADDING_PX + (innerW - spanX * scale) / 2;
  const offsetY = PADDING_PX + (innerH - spanY * scale) / 2;

  const project = (point: { lat: number; lon: number }): Point2 => ({
    x: offsetX + (point.lon - bounds.minLon) * lonScale * scale,
    // SVG y grows downward, so subtract from the top to put north up.
    y: offsetY + (bounds.maxLat - point.lat) * scale,
  });

  const projected = points.map(project);
  const kept = simplifyIndices(projected, DISPLAY_TOLERANCE_PX);

  const path = kept
    .map((index, i) => {
      const { x, y } = projected[index];
      return `${i === 0 ? "M" : "L"} ${x.toFixed(2)} ${y.toFixed(2)}`;
    })
    .join(" ");

  const at = distanceM === undefined ? null : routePointAt(points, distanceM);

  return { path, marker: at ? project(at) : null };
}

interface Props {
  route: RoutePoint[];
  /** Omit to draw the route with no rider on it. */
  distanceM?: number;
  /** Metres either side of the rider. Omit to draw the whole route. */
  followRadiusM?: number;
  width?: number;
  height?: number;
}

export function CourseMap({
  route,
  distanceM,
  followRadiusM,
  width = 300,
  height = 90,
}: Props) {
  const visible = useMemo(
    () =>
      followRadiusM !== undefined && distanceM !== undefined
        ? routeSlice(route, distanceM, followRadiusM)
        : route,
    [route, distanceM, followRadiusM],
  );

  const { path, marker } = useMemo(
    () => courseMapGeometry(visible, distanceM, width, height),
    [visible, distanceM, width, height],
  );

  if (path === "") return null;

  return (
    <Svg width={width} height={height} testID="course-map">
      <Path
        d={path}
        fill="none"
        stroke={HUD.muted}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {marker ? (
        <Circle
          testID="course-map-marker"
          cx={marker.x}
          cy={marker.y}
          r={5}
          fill={HUD.accent}
          stroke={HUD.ink}
          strokeWidth={2}
        />
      ) : null}
    </Svg>
  );
}

export default CourseMap;
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest components/course/__tests__/CourseMap.test.tsx`
Expected: PASS — 13 tests

- [ ] **Step 5: Commit**

```bash
git add components/course/CourseMap.tsx components/course/__tests__/CourseMap.test.tsx
git commit -m "feat(course): draw an imported route as an SVG map"
```

---

### Task 8: Wire the map into the ride HUD

Tap cycles profile → whole route → follow window, and the choice persists. The follow state drops out of the cycle when the route is shorter than the window, because the slice would be the whole route and the tap would look broken.

**Files:**
- Create: `components/course/terrainCycle.ts`
- Create: `components/course/__tests__/terrainCycle.test.ts`
- Modify: `utilities/types.ts` (add `CourseTerrainView`)
- Modify: `services/storage.ts`
- Modify: `app/courseRide.tsx`
- Create: `app/__tests__/courseRide-terrain.test.tsx`

**Interfaces:**
- Consumes: `CourseMap`, `FOLLOW_RADIUS_M` (Task 7); `Course.route` (Task 1).
- Produces:
  - `type CourseTerrainView = "profile" | "route" | "follow"` (in `utilities/types.ts`)
  - `nextTerrainView(current, hasRoute, totalDistanceM, followRadiusM): CourseTerrainView`
  - `getCourseTerrainView(): Promise<CourseTerrainView | null>`
  - `saveCourseTerrainView(view: CourseTerrainView): Promise<void>`

- [ ] **Step 1: Write the failing cycle test**

Create `components/course/__tests__/terrainCycle.test.ts`:

```ts
import { nextTerrainView } from "@/components/course/terrainCycle";

const LONG = 10_000;
const SHORT = 3_000;
const RADIUS = 2_000;

describe("nextTerrainView", () => {
  it("goes profile to route", () => {
    expect(nextTerrainView("profile", true, LONG, RADIUS)).toBe("route");
  });

  it("goes route to follow on a route longer than the window", () => {
    expect(nextTerrainView("route", true, LONG, RADIUS)).toBe("follow");
  });

  it("skips follow when the window would cover the whole route", () => {
    expect(nextTerrainView("route", true, SHORT, RADIUS)).toBe("profile");
  });

  it("treats a route exactly the width of the window as too short", () => {
    expect(nextTerrainView("route", true, RADIUS * 2, RADIUS)).toBe("profile");
  });

  it("goes follow back to profile", () => {
    expect(nextTerrainView("follow", true, LONG, RADIUS)).toBe("profile");
  });

  it("never leaves profile without a route", () => {
    expect(nextTerrainView("profile", false, LONG, RADIUS)).toBe("profile");
  });

  it("returns to profile from a stale view when the route is gone", () => {
    expect(nextTerrainView("follow", false, LONG, RADIUS)).toBe("profile");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest components/course/__tests__/terrainCycle.test.ts`
Expected: FAIL — `Cannot find module '@/components/course/terrainCycle'`

- [ ] **Step 3: Add the type and the cycle**

In `utilities/types.ts`, directly below the `Course` interface:

```ts
/** Which terrain graphic the course HUD is showing. */
export type CourseTerrainView = "profile" | "route" | "follow";
```

Create `components/course/terrainCycle.ts`:

```ts
import type { CourseTerrainView } from "@/utilities/types";

/**
 * The next view in the HUD's tap cycle.
 *
 * `follow` drops out when the window would cover the whole route: the slice
 * would be the route, so the tap would appear to do nothing. A course with no
 * route never leaves `profile`, which is also how a stale stored view recovers.
 */
export function nextTerrainView(
  current: CourseTerrainView,
  hasRoute: boolean,
  totalDistanceM: number,
  followRadiusM: number,
): CourseTerrainView {
  if (!hasRoute) return "profile";

  const followUseful = totalDistanceM > followRadiusM * 2;

  if (current === "profile") return "route";
  if (current === "route") return followUseful ? "follow" : "profile";
  return "profile";
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest components/course/__tests__/terrainCycle.test.ts`
Expected: PASS — 7 tests

- [ ] **Step 5: Add the stored preference**

In `services/storage.ts`, add the key beside the existing ones at the top:

```ts
const COURSE_TERRAIN_VIEW_KEY = '@wattsup_course_terrain_view';
```

Add the import for the type:

```ts
import type { CourseTerrainView, RaceDifficulty } from '@/utilities/types';
```

and append these two helpers, following the `try`/`catch`/`console.error` shape every other helper in the file uses:

```ts
const TERRAIN_VIEWS: CourseTerrainView[] = ['profile', 'route', 'follow'];

export const getCourseTerrainView =
  async (): Promise<CourseTerrainView | null> => {
    try {
      const raw = await AsyncStorage.getItem(COURSE_TERRAIN_VIEW_KEY);
      return TERRAIN_VIEWS.includes(raw as CourseTerrainView)
        ? (raw as CourseTerrainView)
        : null;
    } catch (e) {
      console.error('Failed to load course terrain view', e);
      return null;
    }
  };

export const saveCourseTerrainView = async (
  view: CourseTerrainView,
): Promise<void> => {
  try {
    await AsyncStorage.setItem(COURSE_TERRAIN_VIEW_KEY, view);
  } catch (e) {
    console.error('Failed to save course terrain view', e);
  }
};
```

- [ ] **Step 6: Write the failing screen test**

A **new file**, `app/__tests__/courseRide-terrain.test.tsx`, rather than an addition to `app/__tests__/courseRide.test.tsx`. The existing file lets `useCourse` read the real catalog, and a catalog course can never have a route; mocking `useCourseLibrary` there would change the setup every existing test depends on. A separate file with its own mocks touches nothing.

```tsx
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({ courseId: "course-1" }),
}));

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
    releaseErg: jest.fn().mockResolvedValue(undefined),
    setDesiredSim: jest.fn().mockResolvedValue(undefined),
    setSimGrade: jest.fn().mockResolvedValue(undefined),
    releaseSim: jest.fn().mockResolvedValue(undefined),
    onSimError: () => () => {},
  }),
}));

jest.mock("@/hooks/useMockTrainer", () => ({
  useMockTrainer: () => ({ enabled: false }),
}));

jest.mock("react-native-safe-area-context", () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require("react-native-safe-area-context/jest/mock").default,
);

jest.mock("@/hooks/useCourseSession", () => ({
  useCourseSession: jest.fn(),
}));

jest.mock("@/hooks/useCourseLibrary", () => ({
  useCourse: jest.fn(),
  USER_COURSES_QUERY_KEY: ["userCourses"],
}));

const mockSaveTerrainView = jest.fn().mockResolvedValue(undefined);
const mockGetTerrainView = jest.fn().mockResolvedValue(null);

jest.mock("@/services/storage", () => ({
  getCourseTerrainView: () => mockGetTerrainView(),
  saveCourseTerrainView: (view: string) => mockSaveTerrainView(view),
}));

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import CourseRideScreen from "@/app/courseRide";
import { useCourse } from "@/hooks/useCourseLibrary";
import { useCourseSession } from "@/hooks/useCourseSession";
import type { Course, RoutePoint } from "@/utilities/types";

/** A route due east: 10 km, well past the 4 km follow window. */
const route: RoutePoint[] = Array.from({ length: 101 }, (_, i) => ({
  lat: 45,
  lon: 7 + i * 0.001,
  eleM: 100,
  distanceM: i * 100,
}));

const course = (over: Partial<Course> = {}): Course => ({
  id: "course-1",
  name: "Col du Fake",
  description: "",
  archetype: "climb",
  source: "user",
  segments: [
    { id: "s0", name: "Climb 1", distanceM: 10_000, gradePct: 5 },
  ],
  ...over,
});

const mockSession = () => ({
  state: { segments: [], splits: [] },
  course: course(),
  ftp: 250,
  massKg: 83,
  elapsedSec: 120,
  pausedSec: 0,
  avgWatts: 210,
  maxWatts: 400,
  matchesBurned: 2,
  distanceM: 2400,
  remainingM: 7600,
  totalDistanceM: 10_000,
  elevationGainM: 22,
  speedKph: 31.5,
  gradePct: 5,
  segmentIndex: 0,
  position: { next: null },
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
});

function renderScreen() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={client}>
      <CourseRideScreen />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockSaveTerrainView.mockClear();
  mockGetTerrainView.mockClear().mockResolvedValue(null);
  (useCourseSession as jest.Mock).mockReturnValue(mockSession());
  (useCourse as jest.Mock).mockReturnValue({
    course: course({ route }),
    isLoading: false,
  });
});

describe("course ride terrain view", () => {
  it("shows the profile and no tap target for a course with no route", async () => {
    (useCourse as jest.Mock).mockReturnValue({
      course: course(),
      isLoading: false,
    });

    const view = renderScreen();

    await waitFor(() =>
      expect(view.getByTestId("course-profile-chart")).toBeTruthy(),
    );
    expect(view.queryByLabelText("Change terrain view")).toBeNull();
  });

  it("starts on the profile and cycles to the route, the window, and back", async () => {
    const view = renderScreen();

    const toggle = await view.findByLabelText("Change terrain view");
    expect(view.getByTestId("course-profile-chart")).toBeTruthy();

    fireEvent.press(toggle);
    expect(view.getByTestId("course-map")).toBeTruthy();
    expect(view.queryByTestId("course-profile-chart")).toBeNull();

    fireEvent.press(toggle);
    expect(view.getByTestId("course-map")).toBeTruthy();

    fireEvent.press(toggle);
    expect(view.getByTestId("course-profile-chart")).toBeTruthy();
  });

  it("persists each chosen view", async () => {
    const view = renderScreen();

    fireEvent.press(await view.findByLabelText("Change terrain view"));
    expect(mockSaveTerrainView).toHaveBeenCalledWith("route");

    fireEvent.press(view.getByLabelText("Change terrain view"));
    expect(mockSaveTerrainView).toHaveBeenCalledWith("follow");
  });

  it("restores a stored view on mount", async () => {
    mockGetTerrainView.mockResolvedValue("follow");

    const view = renderScreen();

    await waitFor(() => expect(view.getByTestId("course-map")).toBeTruthy());
  });

  it("falls back to the whole route when a stored window is too wide for the course", async () => {
    mockGetTerrainView.mockResolvedValue("follow");
    (useCourseSession as jest.Mock).mockReturnValue({
      ...mockSession(),
      totalDistanceM: 3000,
    });

    const view = renderScreen();

    await waitFor(() => expect(view.getByTestId("course-map")).toBeTruthy());
    // Pressing once from "route" lands on "profile", because a 3 km course
    // cannot use the 4 km window.
    fireEvent.press(view.getByLabelText("Change terrain view"));
    expect(view.getByTestId("course-profile-chart")).toBeTruthy();
  });
});
```

- [ ] **Step 7: Run test to verify it fails**

Run: `npx jest app/__tests__/courseRide-terrain.test.tsx`
Expected: FAIL — `Unable to find an element with accessibility label: Change terrain view`

- [ ] **Step 8: Wire the screen**

In `app/courseRide.tsx`, add the imports:

```tsx
import { CourseMap, FOLLOW_RADIUS_M } from "@/components/course/CourseMap";
import { nextTerrainView } from "@/components/course/terrainCycle";
import {
  getCourseTerrainView,
  saveCourseTerrainView,
} from "@/services/storage";
import type { Course, CourseTerrainView } from "@/utilities/types";
```

(the existing `import type { Course } from "@/utilities/types";` is replaced by the line above).

Inside `CourseRideHud`, below the `exitPromptOpen` state:

```tsx
  const [terrainView, setTerrainView] = useState<CourseTerrainView>("profile");

  const hasRoute = (course.route?.length ?? 0) > 1;

  // A stored view outlives the course it was chosen on, so it is validated
  // against this one rather than trusted.
  useEffect(() => {
    let cancelled = false;
    getCourseTerrainView().then((stored) => {
      if (cancelled || !stored || stored === "profile") return;
      if (!hasRoute) return;
      if (stored === "follow" && session.totalDistanceM <= FOLLOW_RADIUS_M * 2) {
        setTerrainView("route");
        return;
      }
      setTerrainView(stored);
    });
    return () => {
      cancelled = true;
    };
    // Read once on mount: the course cannot change under a running ride.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const cycleTerrainView = useCallback(() => {
    setTerrainView((current) => {
      const next = nextTerrainView(
        current,
        hasRoute,
        session.totalDistanceM,
        FOLLOW_RADIUS_M,
      );
      void saveCourseTerrainView(next);
      return next;
    });
  }, [hasRoute, session.totalDistanceM]);
```

Then replace the `<CourseProfileChart .../>` block (currently `app/courseRide.tsx:193-198`) with:

```tsx
          {(() => {
            const terrain =
              terrainView !== "profile" && course.route ? (
                <CourseMap
                  route={course.route}
                  distanceM={session.distanceM}
                  followRadiusM={
                    terrainView === "follow" ? FOLLOW_RADIUS_M : undefined
                  }
                  width={300}
                  height={90}
                />
              ) : (
                <CourseProfileChart
                  segments={expandCourse(course)}
                  distanceM={session.distanceM}
                  width={300}
                  height={90}
                />
              );

            return hasRoute ? (
              <Pressable
                onPress={cycleTerrainView}
                accessibilityRole="button"
                accessibilityLabel="Change terrain view"
              >
                {terrain}
              </Pressable>
            ) : (
              terrain
            );
          })()}
```

- [ ] **Step 9: Run test to verify it passes**

Run: `npx jest app/__tests__/`
Expected: PASS — the five new terrain tests, and `courseRide.test.tsx` unchanged

- [ ] **Step 10: Verify the whole suite and types**

Run: `npm test && npm run typecheck && npm run lint`
Expected: PASS all three.

- [ ] **Step 11: Commit**

```bash
git add components/course/terrainCycle.ts components/course/__tests__/terrainCycle.test.ts utilities/types.ts services/storage.ts app/courseRide.tsx app/__tests__/courseRide-terrain.test.tsx
git commit -m "feat(course): tap the ride HUD to swap profile, route and follow"
```

---

## Manual verification

Automated tests cannot exercise BLE or the real GPX picker. After Task 8, on a device or simulator with the simulated trainer (Settings → Devices, `__DEV__` only):

- [ ] Import a real GPX with bends in it. Confirm the saved course still shows its profile and segment count.
- [ ] Import a GPX with a pitch over 15%. Confirm the notice names the real grade.
- [ ] Start a course ride on the imported course. Confirm the tap cycle reaches all three views and the marker moves along the line.
- [ ] Confirm the follow view is centred on the marker mid-route, and truncates near the start and the finish.
- [ ] Start a catalog course ride. Confirm the profile shows and tapping it does nothing.
- [ ] Kill and relaunch the app, start the imported course again, and confirm the last view is restored.

No native rebuild is needed — nothing here touches BLE, native modules or `app.json`.

# wattsUp — Course Route Map (Design)

**Date:** 2026-08-06
**Status:** Approved
**Scope:** Keep an imported GPX's real-world geometry on the course, and draw the rider's
position on it during a course ride.

## Problem

`importGpx` throws the geometry away. `parseGpx` reads lat/lon/ele from every trackpoint, then
`sampleGrades` and `mergeSamples` collapse the track into `{ distanceM, gradePct }` segments. A
saved `Course` holds no coordinates at all.

So during a course ride there is nothing to draw a map from. The rider can see how much climbing
is left on `CourseProfileChart`, but has no sense of *where* they are on the road they imported.

The same missing geometry is what blocks exporting a ride as a real-world activity later. That
is deferred, but it shapes one decision here — see *Deferred: activity export*.

## Goals

- A saved GPX course keeps the real-world line it was imported from.
- During a course ride, the rider can see the whole route with their position on it, and can
  zoom to a window around themselves on a long route.
- The rider is told, at import, when the route is steeper than the app will simulate.

## Non-goals

- **No activity export.** No TCX, no FIT, no share sheet, no export button. See *Deferred*.
- **No basemap.** No tiles, roads, place names or labels. The map is an SVG trace of the route.
  This keeps the feature dependency-free, offline, pure and testable, and avoids a native
  rebuild and an Android Maps key.
- **No map for catalog courses.** They are authored as distance and grade and have no
  coordinates. The map affordance does not appear for them.
- **No migration.** Courses imported before this change have no route. They show no map; the
  rider re-imports the GPX to get one.
- **No map on the ride-detail, summary or course-detail screens.** `CourseMap` renders without a
  marker if `distanceM` is omitted, so a route preview on `app/course/[id].tsx` is nearly free —
  but it is a separate change. The in-ride HUD is the only place the map appears.
- **No grade colouring on the map.** The elevation profile is one tap away.
- **No route editing, trimming or reversing.**

## Decisions

| Topic | Choice |
|---|---|
| Map rendering | SVG polyline, no basemap |
| Route simplification | Douglas–Peucker, 2 m tolerance |
| Storage | Delta + zigzag varint, encoded in the `Course` doc |
| HUD placement | Tap cycles profile → whole route → follow window |
| Follow window | ±2 km along the route, slice fitted to the frame |

## Data model

`Course` gains an optional route. In memory it is points; in Firestore it is an encoded string.
`services/courses.ts` owns that conversion, because encoding is a storage concern — `courses/`,
`hooks/` and `components/` only ever see points.

```ts
// utilities/types.ts
/** One real-world point on an imported route, in the course's own distance domain. */
export interface RoutePoint {
  lat: number;
  lon: number;
  eleM: number;
  /** Metres from the start line. Shares the domain CourseSegment distances sum to. */
  distanceM: number;
}

export interface Course {
  // ...
  /** The real-world line. Present only on GPX imports; absent means no map. */
  route?: RoutePoint[];
}
```

The load-bearing invariant:

```
route.at(-1).distanceM === courseTotalDistanceM(expandCourse(course))
```

to within the codec's 0.1 m storage quantum. It holds because Douglas–Peucker keeps original
points rather than synthesising new ones, so every survivor carries the cumulative distance it
had in the raw track — rather than being remeasured along the simplified line, which is shorter.
The reducer's virtual `distanceM` therefore indexes straight into the route with no rescaling,
and no drift accumulates between the terrain the rider felt and the position drawn on the map.
The residual 0.1 m is two orders of magnitude below the 2 m simplification tolerance and lands
inside `routePointAt`'s end clamp, so it is never visible.

`RideSample` needs no change. An earlier draft of this design added a `courseDistanceM` field on
the theory that `RideSample.distanceM` holds the trainer's own speed integral, which would be
the wrong number for a course. That is false for course rides specifically:
`hooks/useCourseSession.ts:146` substitutes the reducer's virtual speed into the recorder before
recording, precisely so the two integrals agree —

```ts
recorder.record({ ...tick, speedKph: mpsToKph(speedMps) }, dt, Date.now());
```

The recorder integrates `speedKph * KPH_TO_MPS * dt`; `game/courseReducer.ts:67` integrates
`state.distanceM + speedMps * dt` from the same `speedMps` and the same `dt`. So a course ride's
recorded `distanceM` already *is* its position along the course, and the export work deferred
below can index the route with it directly. The only divergence is the reducer's
`Math.min(…, totalDistanceM)` clamp on the finishing tick, which `routePointAt` clamps for
anyway.

## Modules

### `courses/route/`

Three pure files, each with its own test.

**`simplify.ts`** — `simplifyIndices(points: Point2[], toleranceUnits: number): number[]`.
Generic 2-D Douglas–Peucker returning indices into the input; callers project first. Import
projects lat/lon to metres and passes `ROUTE_SIMPLIFY_TOLERANCE_M = 2`; the overview render
projects lat/lon to pixels and passes `DISPLAY_TOLERANCE_PX = 0.5`. One algorithm, two
coordinate spaces, one test suite.

Tolerance is a *max-deviation* guarantee: no point on the drawn line sits further than the
tolerance from the true road. That is a stronger property than uniform resampling, which bounds
spacing and says nothing about deviation, and it spends points where the road bends instead of
on straights.

`MAX_ROUTE_POINTS = 30_000` is a safety valve against a pathological file. Tolerance doubles
until the route fits, and the import emits a notice saying it happened.

**`encode.ts`** — `encodeRoute(points): string` / `decodeRoute(text): RoutePoint[]`. Delta plus
zigzag varint at 1e-6° (≈0.11 m), roughly 6 bytes per point. A 100 km route at 2 m tolerance
lands around 60–90 KB, comfortably inside Firestore's 1 MB document ceiling, and decodes in
under 10 ms at ride start.

Encoding is not optional at this tolerance: a struct array costs ~60 B/point, so 8–15k points
exceeds the document limit and forces a chunked subcollection and a second read before the ride
can start. Round-trip tested against fixed fixtures.

**`lookup.ts`** — `routePointAt(route, distanceM)` (binary search plus linear interpolation),
`routeSlice(route, centreM, radiusM)`, `routeBounds(route)`. `routeSlice` interpolates its two
endpoints so the slice ends exactly at the window edge rather than at the nearest stored point,
which is what keeps the follow view's scale steady as the rider moves between stored points.

### Import

`importGpx` grows a second branch off the same `parseGpx` call. The grade path is untouched.

```
parseGpx ─┬─ sampleGrades → mergeSamples → segments
          └─ simplifyIndices → route
```

## The map

`components/course/CourseMap.tsx`, built the way `CourseProfileChart` is: a pure geometry
function plus a thin `<Svg>` over it.

```ts
export function courseMapGeometry(
  points: RoutePoint[],
  distanceM: number | undefined,
  width: number,
  height: number,
): { path: string; marker: { x: number; y: number } | null };
```

Both views call this identically and differ only in which points they hand it. The overview
passes the whole route re-simplified at `DISPLAY_TOLERANCE_PX`; the follow view passes
`routeSlice(route, distanceM, FOLLOW_RADIUS_M)`. There is no mode flag and no branch inside the
geometry function.

Projection is equirectangular about the visible points' mid-latitude, with longitude scaled by
cos φ, fitted to the box preserving aspect ratio, so no route renders sheared.

Thinning at `DISPLAY_TOLERANCE_PX` runs inside `courseMapGeometry`, so it applies to both views
rather than being a third thing the caller decides. On the whole route it is not optional: a
100 km route is tens of thousands of points, and that many SVG path commands would choke
`react-native-svg`. At 300 px wide one pixel spans over 300 m, so it costs nothing visible. On a
4 km slice at 2 m tolerance almost every point already survives half a pixel, so the follow view
pays nothing for the same code path — and still renders sharper than the overview, because its
points describe a fifth of the distance across the same frame.

`FOLLOW_RADIUS_M = 2000` sits beside the component and is the single tuning knob.

### Follow window

The window is ±2 km **along the route**, not crow-flies. Arc length is the right primitive: it
is `distanceM ± FOLLOW_RADIUS_M`, it yields a contiguous slice, and it does not drag in a
switchback that happens to pass 400 m away.

The slice's own bounding box is fitted to the frame, so the frame is always full and never
clips. Scale therefore varies with terrain — a straight slice reads zoomed out, a hairpin slice
zoomed in. Near the start or finish the window truncates rather than sliding, so the rider's dot
sits off-centre, which honestly shows proximity to an end.

### HUD integration

Tap cycles profile → whole route → follow window, persisted to AsyncStorage the way the warm-up
length choice is. The follow state is dropped from the cycle when the route is shorter than the
window, because it would render identically to the overview.

The `Pressable` only wraps the chart when `course.route` exists, so catalog courses keep exactly
their current behaviour — no toggle, no dead tap target.

## Steep-grade notice

`importGpx` already emits a notice when samples are clamped, and `app/course/import.tsx:148`
already renders it. The current wording reports how many stretches were clamped but not how
steep the road is, so it reads the same whether the true pitch was 16% or 28%:

> 3 of 412 stretches were clamped to 15%.

Replaced with:

> 3 of 412 stretches hit 15%, the cap for imported courses. The steepest is really 23.4%.

`GradeSample` currently stores the clamped value plus a `clamped` boolean and discards the
original, so it gains a `rawPct` field. One field on a pure type, one line in `sampleGrades`.

This matters beyond wording, because the stored route's altitude is the *real* altitude while
the ridden grades are clamped to `MAX_IMPORTED_GRADE_PCT = 15`. On an alpine GPX those two
descriptions of the same road genuinely disagree, and the notice is where the rider is told.

## Vocabulary

`route` becomes load-bearing: it is the real-world line an imported GPX was flown from, distinct
from `course` (distance and grade) and from `track` (an authored closed circuit). It needs a
glossary entry in the root CLAUDE.md in the same commit, since `scripts/__tests__/glossary-test.ts`
enforces citations:

> **route** — the real-world line an imported GPX course was flown from: coordinates and
> altitude, placed in the course's own distance domain. Only imported courses have one.
> `utilities/types.ts#RoutePoint`

No new layer-table row: everything here lands in directories that already exist.

## Testing

Test-first throughout, per the project's TDD rule.

| Test | Asserts |
|---|---|
| `courses/route/__tests__/simplify.test.ts` | Exact retained indices on a known polyline; deviation bound holds; `MAX_ROUTE_POINTS` raises tolerance rather than truncating |
| `courses/route/__tests__/encode.test.ts` | Round-trips to within 0.11 m; byte length per point; malformed input rejected |
| `courses/route/__tests__/lookup.test.ts` | `routePointAt` at boundaries, midpoints and past the end; `routeSlice` endpoint interpolation and truncation at both ends |
| `courses/gpx/__tests__/import.test.ts` | Imported course carries a route whose final `distanceM` equals `courseTotalDistanceM`; new clamp notice wording and steepest raw grade |
| `courses/gpx/__tests__/sample.test.ts` | `rawPct` survives clamping |
| `components/course/__tests__/CourseMap.test.tsx` | Projection geometry exact; aspect ratio preserved; north up; marker position in both views; renders nothing without a route; a route the renderer could not take is thinned |
| `components/course/__tests__/terrainCycle.test.ts` | The tap cycle; `follow` dropped when the window covers the route; no route never leaves `profile` |
| `services/__tests__/courses.test.ts` | Route encodes on write and decodes on read; a course with no route round-trips unchanged |
| `app/__tests__/courseRide-terrain.test.tsx` | Tap cycles the three views; each is persisted; a stored view is restored and validated against the course; no tap target without a route |

## Deferred: activity export

Exporting a finished course ride as a real-world activity file is out of scope. This design
leaves the interface it needs in place, so adding it later is additive:

- `Course.route` — coordinates and altitude, at 2 m fidelity.
- `RideSample.distanceM` — already the course distance on a course ride, per the data model
  section above. Nothing had to be added for this.
- `courses/route/lookup.ts#routePointAt` — the join between the two.

What remains is a pure builder, `(recording, course, commit) => string`, plus a service that
writes the file and opens a share sheet. No data model change, no reducer change, no new
recording, and no field that exists only for a feature that has not shipped.

Two decisions were explored and are recorded here rather than re-derived later:

**Format.** TCX carries watts, heart rate, cadence and distance in first-class elements and is
buildable with `fast-xml-parser`, already in the tree. FIT needs a binary encoder dependency but
has a real `virtual_ride` sport type — **TCX has no machine-readable virtual flag at all**; its
`Sport` attribute is the enum `Running | Biking | Other` and nothing else in the schema carries
activity origin. TCX marking would be human-readable only: `Notes`, `Creator` name, and a
filename prefix, with the rider changing the type after upload. If a machine-readable virtual
flag is a requirement, that decides it for FIT.

**Placement.** Neither `courses/` nor `game/` is a natural home — an activity file is not a
course, and it is not reducer logic. A new top-level `activities/` directory was proposed and
would need a CLAUDE.md layer-table row. Unresolved, and cheap to resolve when the code exists.

## Rejected alternatives

**Basemap tiles** (`react-native-maps`, or a WebView with Leaflet). Real roads and place names
would be more immersive, but it costs a native dependency and rebuild, an Android Maps key,
network at ride time or a tile cache, and it drags a WebView or native view into a HUD that is
currently pure SVG. The route's shape is the information the rider needs; the surrounding
geography is decoration. Revisitable — `CourseMap` is a component seam, and nothing in the data
model would change.

**Uniform 5 m resampling** instead of Douglas–Peucker. It bounds point spacing but not
deviation, spends 400 points on a 2 km straight that two points describe exactly, and produces
20,000 points on a 100 km route where 2 m tolerance produces 8–15k with strictly better road
fidelity. Most Garmin and Strava GPX is recorded at 1 s intervals — 8–10 m at riding speed — so
sub-10 m points are interpolated rather than measured.

**A coarser tolerance now that export is deferred.** The map alone would be served by 20 m and a
plain struct array, since one pixel spans 300 m at HUD size. Rejected because re-importing every
course is the only way to raise fidelity afterwards, and 2 m costs one encoder module.

**Chunked route subcollection**, mirroring `services/rideSamples.ts`. Necessary if routes are
stored as struct arrays, and the precedent exists. Encoding removes the need: one document, one
read, no chunk assembly before the ride can start.

**Grade-coloured route polyline.** The elevation data is present and `gradeColor` already
exists, so it is nearly free. Left out because a multicoloured squiggle at HUD size reads worse
than a clean line, and grade is one tap away on the profile.

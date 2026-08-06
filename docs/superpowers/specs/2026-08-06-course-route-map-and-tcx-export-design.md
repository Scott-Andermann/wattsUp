# wattsUp — Course Route Map and TCX Export (Design)

**Date:** 2026-08-06
**Status:** Approved
**Scope:** Keep an imported GPX's real-world geometry, draw the rider's position on it during a
course ride, and export the finished ride as a TCX activity with real coordinates.

## Problem

`importGpx` throws the geometry away. `parseGpx` reads lat/lon/ele from every trackpoint, then
`sampleGrades` and `mergeSamples` collapse the track into `{ distanceM, gradePct }` segments. A
saved `Course` holds no coordinates at all.

Two things follow. During the ride there is nothing to draw a map from — the rider can see how
much climbing is left on `CourseProfileChart` but has no sense of *where* they are. And after
the ride there is no way to produce a file that represents the ride as it would have happened on
the real road, because the road's position is gone.

## Goals

- A saved GPX course keeps the real-world line it was imported from.
- During a course ride, the rider can see the whole route with their position on it, and can
  zoom to a window around themselves on a long route.
- A finished GPX-course ride exports a TCX activity carrying real coordinates and altitude,
  real timestamps, and measured power and cadence.
- The exported activity is marked as a virtual ride.
- The rider is told, at import, when the route is steeper than the app will simulate.

## Non-goals

- **No basemap.** No tiles, roads, place names or labels. The map is an SVG trace of the route.
  This keeps the feature dependency-free, offline, pure and testable, and avoids a native
  rebuild and an Android Maps key.
- **No map for catalog courses.** They are authored as distance and grade and have no
  coordinates. The map affordance does not appear for them.
- **No migration.** Courses imported before this change have no route. They show no map; the
  rider re-imports the GPX to get one.
- **No FIT export.** See *Rejected alternatives*.
- **No map on the ride-detail, summary or course-detail screens.** `CourseMap` renders without a
  marker if `distanceM` is omitted, so showing a route preview on `app/course/[id].tsx` is nearly
  free — but it is a separate change and is not in this scope. The export is the post-ride
  artifact; the in-ride HUD is the only place the map appears.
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
| Export format | TCX, single lap |
| Virtual marking | Human-readable only — `Notes`, `Creator`, filename |
| Exported altitude | The real route's, not the clamped profile's |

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

exactly. It holds because Douglas–Peucker keeps original points rather than synthesising new
ones, so every survivor carries the cumulative distance it had in the raw track. The reducer's
virtual `distanceM` therefore indexes straight into the route with no rescaling, and no drift
accumulates between the terrain the rider felt and the position drawn on the map.

`RideSample` gains one field:

```ts
/** The reducer's virtual course distance. Null on rides that are not course rides. */
courseDistanceM?: number | null;
```

The existing `RideSample.distanceM` is the trainer's own speed integral and is the wrong number
for a course — position must come from `advanceVirtualSpeed`, which is what the reducer
advances. `null` rather than `undefined` because Firestore rejects the latter.
`services/rideSamples.ts` carries the field through the chunked write and read.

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
under 10 ms at ride start. Round-trip tested against fixed fixtures.

A struct array was measured first and rejected: at ~60 B/point, a route dense enough to be
useful exceeds the document limit and forces a chunked subcollection, which costs a second read
before the ride can start.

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

### `activities/tcx.ts`

A pure builder, `(recording, course, commit) => string`, using `fast-xml-parser`'s builder.

This is a new top-level directory holding one module, and it needs a row in the CLAUDE.md layer
table. The placement is deliberate: a TCX file is neither a course nor reducer logic, so
`courses/` and `game/` are both wrong homes for it. If the directory later holds only this one
file it should be collapsed into `courses/`, but the boundary is stated rather than assumed.

One trackpoint per ride sample, positioned by
`routePointAt(course.route, sample.courseDistanceM)`. Point density is therefore set by the 1 Hz
sample rate — roughly every 8 m at 30 km/h — not by the route's own density. That is why route
*deviation* rather than route *point count* is the fidelity that matters.

**One `<Lap>`, not one per segment.** Merged GPX segments are arbitrary runs of similar grade,
so a 40-segment import would emit 40 laps that mean nothing to a reader.

`AltitudeMeters` comes from the real route.

### `services/shareActivity.ts`

Writes the built string to the `expo-file-system` cache as
`wattsup-virtual-<slug>-<date>.tcx` and opens the React Native share sheet. The side effect,
correctly outside the builder.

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

Re-simplifying the overview is not optional: a 100 km route is tens of thousands of points, and
that many SVG path commands would choke `react-native-svg`. At 300 px wide one pixel spans over
300 m, so display simplification costs nothing visible. The follow view needs none — a 4 km
slice at 2 m tolerance is a few hundred points, so it renders sharper than the overview as well
as cheaper.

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

### Export entry point

A button in `components/ride/RideDetail.tsx`, shown only when the ride has a `courseResult` *and*
the course has a `route`.

## Steep-grade notice

`importGpx` already emits a notice when samples are clamped, and `app/course/import.tsx:148`
already renders it. The current wording reports how many stretches were clamped but not how
steep the road is, so it reads the same whether the true pitch was 16% or 28%:

> 3 of 412 stretches were clamped to 15%.

Replaced with:

> 3 of 412 stretches hit 15%, the cap for imported courses. The steepest is really 23.4%.

`GradeSample` currently stores the clamped value plus a `clamped` boolean and discards the
original, so it gains a `rawPct` field. One field on a pure type, one line in `sampleGrades`.

This matters more than cosmetics here, because clamping is the reason exported altitude and
in-app elevation diverge.

## Virtual marking

TCX has no machine-readable virtual flag. Its `Sport` attribute is the enum
`Running | Biking | Other` and nothing else in the schema carries activity origin. Marking is
therefore human-readable:

```xml
<Activity Sport="Biking">
  <Notes>Virtual ride — indoor smart trainer over the route "Col du Galibier".
Power and cadence measured; speed and position simulated from power, gradient and rider mass.</Notes>
  <Creator xsi:type="Device_t"><Name>wattsUp virtual trainer</Name></Creator>
</Activity>
```

plus the `wattsup-virtual-` filename prefix. Strava imports this as a Ride; changing it to
Virtual Ride is a one-tap edit after upload, and the export sheet says so.

## What the exported data means

Every field is either measured or derived consistently from measured values:

| Field | Source |
|---|---|
| Power, cadence, heart rate | Measured from the trainer and sensors |
| Time | Real wall clock |
| Position, altitude | The real route, at the rider's virtual distance |
| Speed, distance | Virtual — from power, gradient and rider mass |

The claim the file makes is therefore true: riding these watts on this road would have put the
rider here at this time. Nothing is invented, and nothing measured is discarded.

## Known divergence

Exported altitude comes from the real route; `elevationGainM` comes from grades clamped to
`MAX_IMPORTED_GRADE_PCT = 15`. On an alpine GPX with pitches above 15%, exported total ascent
will exceed the figure the app shows, and the two will not match to the metre.

Exporting the clamped profile instead would make altitude disagree with latitude and longitude
in the same file, which is worse. The real altitude is exported and the divergence is accepted.

## Vocabulary

`route` becomes load-bearing: it is the real-world line an imported GPX was flown from, distinct
from `course` (distance and grade) and from `track` (an authored closed circuit). It needs a
glossary entry in the root CLAUDE.md in the same commit, since `scripts/__tests__/glossary-test.ts`
enforces citations:

> **route** — the real-world line an imported GPX course was flown from: coordinates and
> altitude, placed in the course's own distance domain. Only imported courses have one.
> `utilities/types.ts#RoutePoint`

`activities/` needs a row in the CLAUDE.md layer table alongside `courses/` and `tracks/`.

## Testing

Test-first throughout, per the project's TDD rule.

| Test | Asserts |
|---|---|
| `courses/route/__tests__/simplify.test.ts` | Exact retained indices on a known polyline; deviation bound holds; `MAX_ROUTE_POINTS` raises tolerance rather than truncating |
| `courses/route/__tests__/encode.test.ts` | Round-trips to within 0.11 m; byte length per point; malformed input rejected |
| `courses/route/__tests__/lookup.test.ts` | `routePointAt` at boundaries, midpoints and past the end; `routeSlice` endpoint interpolation and truncation at both ends |
| `courses/gpx/__tests__/import.test.ts` | Imported course carries a route whose final `distanceM` equals `courseTotalDistanceM`; new clamp notice wording and steepest raw grade |
| `courses/gpx/__tests__/sample.test.ts` | `rawPct` survives clamping |
| `components/course/__tests__/CourseMap.test.tsx` | Projection geometry exact; marker position; renders nothing without a route; overview re-simplifies and follow does not |
| `activities/__tests__/tcx.test.ts` | Golden XML for a three-sample ride; null heart rate and cadence omitted rather than zeroed; virtual `Notes` and `Creator` present; ISO timestamps from `startedAtMs` |
| `services/__tests__/rideSamples.test.ts` | `courseDistanceM` round-trips through chunking; absent becomes `null` |
| `services/__tests__/courses.test.ts` | Route encodes on write and decodes on read; a course with no route round-trips unchanged |
| `app/__tests__/courseRide.test.tsx` | Tap cycles the three views; follow is dropped on a short route; no tap target without a route |

## Rejected alternatives

**Basemap tiles** (`react-native-maps`, or a WebView with Leaflet). Real roads and place names
would be more immersive, but it costs a native dependency and rebuild, an Android Maps key,
network at ride time or a tile cache, and it drags a WebView or native view into a HUD that is
currently pure SVG. The route's shape is the information the rider needs; the surrounding
geography is decoration. Revisitable — `CourseMap` is a component seam, and nothing in the data
model or the export would change.

**Uniform 5 m resampling** instead of Douglas–Peucker. It bounds point spacing but not
deviation, spends 400 points on a 2 km straight that two points describe exactly, and produces
20,000 points on a 100 km route where 2 m tolerance produces 8–15k with strictly better road
fidelity. Most Garmin and Strava GPX is recorded at 1 s intervals — 8–10 m at riding speed — so
sub-10 m points are interpolated rather than measured.

**Chunked route subcollection**, mirroring `services/rideSamples.ts`. Necessary if routes are
stored as struct arrays, and the precedent exists. Encoding removes the need: one document, one
read, no chunk assembly before the ride can start.

**FIT export.** FIT has a real `virtual_ride` sport type, which is the one thing TCX cannot
express, and better downstream fidelity. It needs a binary FIT encoder dependency and is
substantially more work than an XML builder over a library already in the tree. Deferred, not
dismissed — `activities/` is where it would go.

**One TCX lap per course segment.** Superficially richer, but merged segments are runs of
similar grade, not meaningful efforts, so it would produce dozens of laps carrying no meaning.

**Grade-coloured route polyline.** The elevation data is present and `gradeColor` already
exists, so it is nearly free. Left out because a multicoloured squiggle at HUD size reads worse
than a clean line, and grade is one tap away on the profile.

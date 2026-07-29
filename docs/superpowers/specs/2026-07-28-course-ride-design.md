# Course Rides — Design

**Date:** 2026-07-28
**Status:** Approved, ready for planning

## Summary

A third ride type. Where a workout ride prescribes power over time and a free
ride prescribes nothing, a **course ride** prescribes *terrain* over distance:
a hilly road race, a long alpine climb, a criterium with short steep pitches.

The trainer runs in FTMS simulation mode, never ERG. Resistance comes from the
gradient the rider is on. Position along the course comes from a physics model
in the app, not from the trainer's reported speed.

## Motivation

The app has two ride types and both are power-centric. A course ride answers a
different question — "how fast can I get over this?" instead of "can I hold
this number?" — and it gives repeat attempts a meaning the existing types
cannot: the course is fixed, so finish time is directly comparable across
rides.

It also puts `UserProfile.weight` to work for the first time.

## Decisions

### Sim mode drives feel; an in-app model drives position

FTMS opcode `0x11` (Set Indoor Bike Simulation Parameters) carries four fields
and **no mass field**:

| Field | Type | Resolution |
|---|---|---|
| Wind speed | sint16 | 0.001 m/s |
| Grade | sint16 | 0.01 % |
| Coefficient of rolling resistance (Crr) | uint8 | 0.0001 |
| Wind resistance coefficient (Cw) | uint8 | 0.01 kg/m |

Crr and Cw are constants the app picks and sends; they are not measured and not
reported by the trainer. Rider weight never reaches the trainer over standard
FTMS, so the trainer applies grade against whatever total mass it assumes
internally.

Feel and position are therefore sourced separately:

- **Feel** — only the trainer can provide it, via `0x11`. Weight-agnostic.
- **Position** — computed in the app from measured watts, the segment's grade,
  and `profile.weight`. Weight-aware, correct on trainers that report no speed
  at all, and independent of the trainer's internal mass assumption.

### No trainer-difficulty scaling in the first cut

True grade is sent unscaled. The catalog compensates by capping gradients at
8%. If that proves unrideable, the fix is a persisted difficulty setting that
scales the grade *on the trainer write only* — the physics model must always
use the true grade so finish times stay comparable.

### No FTMS feature-capability read

The app does not read the Fitness Machine Feature characteristic (`0x2ACC`) to
check for simulation support. It writes `0x11` and treats a control-point
rejection as the signal. `TrainerDevice.setSimGrade` carries a comment
recording that reading `0x2ACC` is the principled version, to revisit if
trainers turn up that reject sim writes.

### Courses are authored, not generated or imported

A hand-built catalog shipped in code, mirroring the workout library. Generation
and GPX import are both plausible later; neither is needed to learn whether
course rides are worth having, and a fixed catalog is what makes finish-time
PRs meaningful.

### Constant grade per segment, not ramps

A ramped segment doubles the tracker's arithmetic and the profile chart's
rendering. A 400 m ramp authored as three constant segments rides and reads
nearly identically.

## Architecture

`courses/` owns the authored domain; `game/` owns the ride-time layer. This
mirrors the existing `workouts/` ↔ `game/` split, where `workouts/types.ts` is
canonical and `game/types.ts` re-exports it.

```
courses/
  types.ts        Course, CourseSegment (canonical)
  expand.ts       laps -> flat segment list with cumulative start distances
  derive.ts       totalDistanceM, elevationGainM, maxGradePct
                  (elevation gain counts positive grades only)
  catalog/        the authored courses

game/
  coursePhysics.ts   pure: watts + grade + mass + dt + v -> v'
  courseTracker.ts   pure: distance -> segment, grade, elevation, lookahead
  courseSplits.ts    pure: per-instance elapsed time and average watts
  courseReducer.ts   free-ride state + distance, speed, splits; ends on distance
  courseCommit.ts    finished state -> RideCommit + CourseResult

hooks/
  useCourseSession.ts

services/ble/
  ftmsControl.ts     + setSimulationParameters (0x11)
  TrainerDevice.ts   + setSimGrade, releaseSim

app/
  courses.tsx        library
  course/[id].tsx    detail + Start (behind useStartRideGate)
  courseRide.tsx     HUD

components/course/
  CourseProfileChart.tsx
```

### Domain types

```ts
// courses/types.ts
export interface CourseSegment {
  id: string;
  name: string;        // "The Wall", "False flat"
  distanceM: number;
  gradePct: number;    // constant over the segment
}

export interface Course {
  id: string;
  name: string;
  description: string;
  archetype: 'climb' | 'rolling' | 'crit' | 'flat';
  segments: CourseSegment[];
  laps?: number;       // the segment list repeats this many times
}
```

`expand.ts` turns `laps` into a flat list with cumulative start distances,
directly parallel to how `workouts/expand.ts` expands a `RepeatBlock`:

```ts
export interface ExpandedSegment {
  /** The authored segment's id. Identical on every lap — this is the PR key. */
  segmentId: string;
  /** Which pass over the segment list this is. 0 for a course without laps. */
  lap: number;
  name: string;
  startDistanceM: number;
  distanceM: number;
  gradePct: number;
}
```

Two identities, deliberately separate. `lap` distinguishes instances so the
splits table can show lap 1 against lap 8; `segmentId` is stable across laps so
records do not fragment. Nothing suffixes an id.

### Starter catalog

| Course | Shape |
|---|---|
| Rolling Road Race | ~30 km, grades −4% to +6%, no segment over 1.5 km |
| Alpine Climb | 4 km flat approach, then 11 km averaging 6.5% |
| The Crit | 8 × 2.4 km lap, each with a 250 m pitch at 8% and a fast descent |
| Flat Time Trial | 20 km at 0–1%, a control against the hilly ones |

All gradients capped at 8%, which is rideable at roughly 60 rpm on a 34×28.

### Physics

`game/coursePhysics.ts` is pure — no clock, no I/O — matching the discipline of
`game/rideRecorder.ts`.

```ts
advanceVirtualSpeed({ watts, gradePct, massKg, speedMps, dt }): number
```

Forward-Euler on the standard road model:

```
F_resist = m·g·(sin θ + Crr·cos θ) + Cw·v²
F_prop   = P / max(v, 1.0)
a        = (F_prop − F_resist) / m
v'       = max(0, v + a·dt)
```

The `max(v, 1.0)` floor on the propulsive term is what keeps a standing start
finite; without it `P/v` diverges at rest.

`gradePct` is a percentage, so `6.5` means 6.5% and `θ = atan(gradePct / 100)`.
Descents are negative. Both the physics and the FTMS encoder take the same
percentage form, so no unit conversion happens between them.

Constants: `Crr = 0.004` (asphalt, road tyres), `Cw = 0.4 kg/m`, bike mass
`8 kg`, rider mass from `profile.weight` with a `75 kg` fallback. Rider mass is
frozen at first render, the way `useFreeRideSession` freezes seed FTP, so a
late profile fetch cannot re-scale a ride already in progress.

The integrator supplies inertia: speed is carried onto the bottom of a ramp and
bled off, rather than snapping to the new steady state. That is most of what
makes a simulated course feel like a road.

`v` clamps at zero, so stopping pedalling on a climb stalls the rider and the
course stops advancing while the ride clock keeps running. A DNF is then the
rider's own decision rather than something the model forces.

Weight affects speed but not resistance — inherent to FTMS having no mass
field. `coursePhysics.ts` carries a comment saying so.

### BLE

```ts
// services/ble/ftmsControl.ts
setSimulationParameters({ windSpeedMps, gradePct, crr, cw }): number[]
// 0x11 | wind sint16 ×1000 | grade sint16 ×100 | crr uint8 ×10000 | cw uint8 ×100
```

Wind speed is always `0` — no drafting, no weather.

`TrainerDevice` gains `setSimGrade(gradePct)` and `releaseSim()`, reusing the
existing `ensureControl` / `writeControl` / `hasControl` plumbing.

Writes are throttled: on segment boundaries and at most once per second,
skipping unchanged grades. A crit lap changes grade a handful of times, so this
is a few writes per lap rather than 1 Hz of BLE traffic.

### ERG exclusion

The restriction is structural, not a flag. `useCourseSession` calls
`releaseErg()` on entry and on unmount, exactly as `app/freeRide.tsx` does, and
the course HUD renders no ERG control. There is no path from a course ride to
ERG.

### Ride-time layer

- **`courseTracker.ts`** — `(expandedSegments, distanceM) → { segmentIndex,
  gradePct, elevationGainM, remainingM, next: { segment, distanceToM } }`.
  Feeds the physics input and every HUD readout, including the lookahead.
- **`courseSplits.ts`** — accumulates elapsed seconds and average watts per
  segment *instance* as the index advances, so each lap of a crit is its own
  row.
- **`courseReducer.ts`** — free-ride state (effort budget, matches, paused, max
  watts) plus `distanceM`, `speedMps`, `splits`. Ends itself when `distanceM >=
  totalDistanceM`.
- **`useCourseSession.ts`** — mirrors `useFreeRideSession`: same
  `useRideClock`, same `useRideRecorder`, same commit-on-end effect, same
  retry.

### The recorder seam

`game/rideRecorder.ts` integrates distance from `tick.speedKph`, which is
trainer-reported and wrong for a course. Rather than teach the recorder a
second distance source, the course session substitutes the value before
recording:

```ts
recorder.record({ ...tick, speedKph: virtualKph }, dt, Date.now());
```

`ResolvedTick` is a plain object, so this is a spread. The recorder stays
untouched, and the ride's total distance, its per-sample distances, the speed
trace and the HUD all agree on one number.

### What carries over unchanged

- **Effort budget and matches** — on, same as both existing ride types.
- **Crack detection** — off. The shortfall detector measures against an
  interval target and a course has none, the same reason
  `buildFreeRideCommit` hardcodes `cracked: false`.
- **Commit seam** — the existing `RideCommit`, with `workoutSignature:
  'course:<id>'`, `workoutName: <course name>`, and `freeRide: true`. That flag
  means "no targets, do not read as a survived burn" in `game/capacity.ts`,
  which is exactly right for a course.

## Results and storage

```ts
interface CourseResult {
  courseId: string;
  completed: boolean;              // false = DNF
  finishTimeSec: number | null;
  elevationGainM: number;
  splits: {
    segmentId: string;
    lap: number;
    name: string;
    elapsedSec: number;
    avgWatts: number;
  }[];
}
```

Splits are one row per *instance* — a crit records 8 rows for the same
`segmentId`, one per lap.

Written as a single optional `courseResult` field on the existing
`rideOutcomes/{rideId}` document — optional because every ride written before
this feature has none, exactly as `distanceM` is optional on
`StoredRideOutcome` today.

PRs live in one document per course at `userDoc()/courseRecords/{courseId}`,
holding `bestFinishTimeSec`, a `bestSegmentSec` map keyed by segment id, the
winning `rideId` and an `achievedAt` server timestamp — one read and one write
per ride, mirroring `commitRideRecords` in `services/effortRecords.ts`.

`bestSegmentSec` is keyed by the authored `segmentId`, so a segment PR is
independent of where in the ride it happened. A crit lap's fastest ascent of
The Wall competes against every other ascent of The Wall — lap 8 of tonight
against lap 1 of last week — rather than fragmenting into eight separate
records that are each contested once per ride.

This is the same reasoning that keeps `archetype` out of `patternKey` in
`game/effortSets.ts`: a record is about the effort, not about where it sat in
the plan.

The consequence for `courseCommit`: a ride produces several instances of one
segment, so it folds them by `segmentId` and takes its own fastest before
comparing against the stored best. One candidate per segment per ride.

A DNF saves its splits but is never PR-eligible — neither the finish time nor
the segment bests are considered. Segments the rider *did* complete before
abandoning are still not eligible; a single rule is easier to explain than a
partial one, and a DNF's early segments are ridden under different pacing than
a full attempt.

## Navigation and HUD

```
Home → Courses card → app/courses.tsx      library: name, distance, elevation,
                                           thumbnail profile
                    → app/course/[id].tsx  detail: full profile, segment list,
                                           Start behind useStartRideGate
                    → app/courseRide.tsx   HUD
```

The tab bar stays at five. This mirrors the existing Workouts library → detail
→ ride flow, and gives the connect gate somewhere to put its modal.

HUD, built on the existing `HudCard` / `Tile` / `PowerRing` / `MetricTiles`:

- **Elevation profile with position marker** — new `CourseProfileChart`,
  modelled on `components/WorkoutProfileChart.tsx`, segments tinted by
  gradient.
- **Grade**, large, in the slot the workout HUD gives its interval badge.
- **Tiles** — distance covered, distance remaining, elevation gained,
  alongside the existing total time and matches.
- **Lookahead banner** — "The Wall — 250 m at 8% in 900 m", from the tracker's
  `next`.

No projected finish time. It jitters badly at low speed on steep pitches and
would need smoothing to be worth showing.

Summary on finish: finish time, PR badge, splits table, elevation gained.

## Error handling

- **Sim write rejected** — surfaced the way `ergError` already is: a message on
  the HUD, ride continues. The course still works off measured watts; only the
  resistance is uncontrolled.
- **Trainer disconnects mid-ride** — unchanged from the existing ride types.
  The clock keeps running at zero watts, virtual speed decays to zero, the
  course stops advancing, and the existing reconnect burst applies.
- **Commit failure** — unchanged. The same `commitStatus` / `commitError` /
  `retryCommit` triple both existing sessions use.
- **Sample-save failure** — unchanged. `saveSamplesQuietly` runs last and never
  reports the ride as lost.

## Testing

Following the existing split:

- **Pure modules** get direct unit tests: `coursePhysics` (including a
  regression fixture — known watts, weight and grade producing an expected
  steady-state speed), `courseTracker` (segment boundaries, lookahead across a
  lap seam, elevation accumulation), `courseSplits`, `expand` (stable
  `segmentId` across laps, incrementing `lap`), `derive`, `courseCommit`
  (folding several instances of one segment down to the ride's fastest before
  comparing against the stored best), `courseReducer`.
- **`ftmsControl`** gets byte-level encoding tests for `0x11`, matching the
  existing `services/ble/__tests__/ftmsControl-test.ts` — including negative
  grade, which exercises the sint16 two's-complement path.
- **`useCourseSession`** gets the treatment `useFreeRideSession-test.ts` has:
  frozen mass, distance accumulation, auto-end at course distance, commit and
  retry.
- **Screens** get the treatment `app/__tests__/justRide-test.tsx` has.

## Deferred

- Trainer-difficulty grade scaling (first thing to add if 8% rides badly).
- Ramped segments.
- Procedurally generated and GPX-imported courses.
- User-authored courses.
- Reading the FTMS Feature characteristic (`0x2ACC`) for sim capability.
- Drafting, wind, and any non-zero wind-speed field.
- Projected finish time.

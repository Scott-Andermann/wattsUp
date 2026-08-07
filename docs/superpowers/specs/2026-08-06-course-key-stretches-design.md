# wattsUp — Course Key Stretches (Design)

**Date:** 2026-08-06
**Status:** Approved
**Scope:** Give a course ride a small, rider-facing set of critical spots — climbs, descents and the run-in to the finish — in place of the segment-by-segment grade list it shows today.

## Problem

A course stores one `CourseSegment` per constant-gradient stretch. Catalog courses author a
handful; an imported GPX produces them by merging 100 m grade samples at `MERGE_TOLERANCE_PCT`
(1.5%), which on a real route yields dozens. Every one of those reaches the rider: the detail
screen lists them all, the ride HUD counts down to the next one, and the summary prints a split
per traversal.

That is the wrong granularity for a rider. "Climb 14 — 300 m at 4.1%" is not a thing anyone
paces for. What a rider tracks is the handful of places a course is won or lost: the long climb,
the long descent, the last few kilometres.

## Goal

Derive up to ten named stretches per lap and make those — not raw segments — the unit the rider
sees and is timed against.

## Non-Goals

- **No change to terrain.** Raw segments keep driving grade, virtual speed and the trainer's
  simulation-mode writes. Physics is untouched, and a steep pitch inside a long climb is still
  felt at its own gradient.
- **No change to the profile chart.** It stays drawn from raw segments; the picture stays
  detailed even though the list does not.
- **No change to the GPX importer.** `mergeSamples` and `MERGE_TOLERANCE_PCT` stay as they are.
- **No authored key stretches.** They are always derived, never stored. Catalog JSON is unchanged.
- **No coverage guarantee.** Key stretches are sparse highlights; connecting road is not named,
  and split times will not sum to the ride's elapsed time.

## Decisions

| Topic | Choice |
|---|---|
| Layer | New rider-facing layer over raw segments; segments stay the terrain |
| Coverage | Sparse — only notable stretches are named, no gapless partition |
| Selection | Rank candidates by relief, take the top N up to a cap |
| Finale | Always present, carved out first; overlapping candidates truncate to it |
| Short course | Finale = last `min(5 km, 25% of course)` |
| Laps | Picked from one lap's terrain and repeated; finale exists only on the final lap |
| `CourseSplit.segmentId` | Field name unchanged; it now carries a key-stretch id |

## The model

New type in `utilities/types.ts` — screens, hooks and `game/` all read it:

```ts
export interface KeyStretch {
  id: string;             // "k0" — stable, ordered by start within a lap
  lap: number;
  name: string;           // "Climb 2", "Descent 1", "Last 5.0 km"
  kind: "climb" | "descent" | "finale";
  /** Ride domain, the same one ExpandedSegment.startDistanceM lives in. */
  startDistanceM: number;
  distanceM: number;
  /** Distance-weighted average grade over the stretch. */
  gradePct: number;
  /** Metres gained (climb) or dropped (descent). Always positive. */
  reliefM: number;
}
```

New pure module `courses/keyStretches.ts` exporting one function,
`courseKeyStretches(course: Course): KeyStretch[]`. It is deterministic, so ids are stable
across every ride of the same course — which is what lets records key on them.

## The rule

Per lap, over `course.segments`:

1. **Build runs.** Classify each segment by the sign of its grade, with a dead band:
   `|gradePct| < FLAT_GRADE_PCT` (1.0) is flat. Group consecutive same-class segments into runs.
   An interruption shorter than `ABSORB_M` (300 m) is absorbed into the surrounding run when the
   run resumes the same class. This is what holds a long climb of varying grades together across
   a false flat or a short dip, instead of shattering it into three.
2. **Drop flat runs.** Connecting road is never a key stretch.
3. **Score by relief.** Climbs by metres gained, descents by metres dropped. Relief already
   scales with length times steepness, so no separate length weighting is invented. A run needs
   `MIN_RELIEF_M` (20 m) to be a candidate at all — a flat time trial produces none.
4. **Carve the finale first.** `finaleStartM = totalM - min(FINALE_MAX_M, FINALE_MAX_FRACTION * totalM)`,
   with `FINALE_MAX_M` 5000 and `FINALE_MAX_FRACTION` 0.25. Measured from the true finish, so on
   a lapped course it exists once, on the final lap. Named for its real length — "Last 5.0 km",
   or "Last 1.0 km" on a 4 km crit lap. Its own `gradePct` and `reliefM` are computed from the
   segments it spans.
5. **Rank and cap.** Sort candidates by score and take the best `MAX_KEY_STRETCHES - 1` (9),
   leaving the finale a slot. Survivors re-sort by start distance and are numbered in course
   order — "Climb 1", "Climb 2", "Descent 1" — and take ids `k0`, `k1`, … in that same order.
6. **Repeat per lap.** The lap's set is emitted once per lap, with `lap` set and
   `startDistanceM` moved into the ride domain. Ids and names are lap-local, so "Climb 2" is the
   same road on lap 1 and lap 8 — which is exactly what lets a record span laps.
7. **Carve the finale, on the last lap only.** The finale is a ride-domain stretch, so it exists
   once. Any last-lap instance crossing `finaleStartM` is truncated to end there, its grade and
   relief recomputed over the shortened range, and its id suffixed `-cut`. Any instance lying
   wholly inside the finale is dropped, as is a truncated one left under `MIN_STRETCH_M` (200 m)
   or back under `MIN_RELIEF_M`. Stretches therefore never overlap: every metre belongs to at
   most one.

The `-cut` suffix matters. A truncated climb is a shorter, faster effort than the same climb
ridden whole, so it must not compete for that stretch's record — it gets its own key or none at
all. It is also why the last lap of a lapped course can hold fewer stretches than the laps before
it, which is correct: the road really is different there.

Ten is a ceiling, not a quota. A course with nothing notable yields only the finale.

## Wiring

**Ride state.** `CourseRideState` gains `stretches: KeyStretch[]`; `initCourseRideState` takes
them alongside `segments`. `segments` and `segmentIndex` keep their existing job of resolving
grade for the physics.

**Crediting.** Splits can no longer be credited by `segmentIndex`, because stretches are sparse —
a tick can fall inside none of them. `creditSplit` becomes distance-ranged: the reducer knows the
distance before and after the tick and credits the stretch containing that interval's midpoint,
or nothing. At 1 Hz a tick covers roughly 10 m, so midpoint attribution rather than proportional
splitting across a boundary costs at most half a tick at each edge of a stretch.

**Lookahead.** `game/courseTracker.ts` gains `nextStretch(stretches, distanceM)`. The HUD line
keeps its shape — `Climb 3 — 2.4 km at 6.2% in 800 m` — but now points at the next thing that
matters rather than the next grade change. It goes quiet on connecting road; the screen already
renders nothing for a null.

**Detail screen** (`app/course/[id].tsx`). The `Segments` list becomes `Key stretches`, rendering
the lap-0 set plus the finale, marked `per lap` when the course is lapped. Always 1–10 rows.

**Summary and history.** `CourseSummary` and `RideDetail` need no logic change. Their splits
tables simply get shorter.

## Splits, records and the stored shape

`CourseSplit.segmentId` keeps its name and now carries a key-stretch id. The field is documented
to say so. Renaming it to `stretchId` was considered and rejected: nothing in the stored history
is worth protecting, and the rename would reach `CourseResult.splits`, the Firestore
`bestSegmentSec` map and `CourseRecordDelta.segmentPRs` for no behavioural gain.

One accepted consequence, independent of naming: the moment splits are keyed by stretch, the
segment-id keys already in `bestSegmentSec` stop being produced and never match again. Per-segment
personal records on course rides effectively restart. Finish-time records are unaffected, and
nothing errors — `commitCourseRecords` merges, so stale keys sit inert.

## Constants

All exported from `courses/keyStretches.ts` so they stay tunable and assertable:

| Constant | Value | Meaning |
|---|---|---|
| `MAX_KEY_STRETCHES` | 10 | Cap per lap, counting the finale |
| `FLAT_GRADE_PCT` | 1.0 | Dead band below which a segment is flat |
| `ABSORB_M` | 300 | Longest interruption a run swallows |
| `MIN_RELIEF_M` | 20 | Metres gained or dropped to be a candidate |
| `MIN_STRETCH_M` | 200 | Shortest surviving stretch after truncation |
| `FINALE_MAX_M` | 5000 | Longest finale |
| `FINALE_MAX_FRACTION` | 0.25 | Finale's share of a short course |

## Tests

- `courses/__tests__/keyStretches.test.ts` — run building and absorption across a false flat;
  flat runs dropped; ranking by relief; the cap leaving the finale its slot; finale truncation
  with the `-cut` id and the drop of a candidate inside it; finale scaling on a sub-5 km course;
  a flat course yielding only the finale; lap repetition with stable ids across laps and the
  finale once at the end. Every assertion exact, and each pins the constant its rule depends on.
- `game/__tests__/courseSplits-test.ts` — distance-ranged crediting, including a tick that falls
  in no stretch and a tick whose midpoint decides a boundary.
- `game/__tests__/courseReducer-test.ts` — a ride over a course whose splits cover only part of it.
- `game/__tests__/courseTracker-test.ts` — `nextStretch`, including the null past the last one.
- `app/course/__tests__/course-detail.test.tsx` — the key stretch list, and the `per lap` marker.
- `app/__tests__/courseRide.test.tsx` — the lookahead naming a stretch, and going quiet between.

## Glossary

Add, in the root `CLAUDE.md`:

- **key stretch** — one of the few places a course is won or lost: a ranked climb or descent, or
  the run-in to the finish. Derived from segments, never authored.
  `courses/keyStretches.ts#MAX_KEY_STRETCHES`

Amend **split** from "per-segment elapsed time and average watts on a course ride" to
"per-key-stretch elapsed time and average watts on a course ride".

## Rejected alternatives

- **Merge harder in the importer** so a course only ever stores 5–10 segments. Rejected: it
  coarsens the terrain, and a 12% pitch inside a long climb would be ridden at the climb's average.
- **A gapless partition** into 5–10 back-to-back stretches, so splits still account for the whole
  ride. Rejected: it forces names onto connecting road that does not deserve one.
- **Fixed thresholds with no cap.** Rejected: a large alpine import would still produce twenty.
- **Ranking across all laps at once.** Rejected: on an eight-lap crit the same climb ranks eight
  times and consumes the entire budget.

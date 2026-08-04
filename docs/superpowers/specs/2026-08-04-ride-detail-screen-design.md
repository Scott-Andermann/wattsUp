# wattsUp — Ride Detail Screen (Design)

**Date:** 2026-08-04
**Status:** Approved
**Scope:** Rebuild `app/ride-detail.tsx` from a labelled field dump into a ride artifact: power
trace, headline figures, course elevation, record medals.

## Problem

`ride-detail` was shipped as a debugging surface — every field of `StoredRideOutcome` printed
as `label: value`, including the workout signature, the ride id and raw joule counts. It tells
the rider nothing they would want to look at twice, and it does not touch the two richest
things the app already stores about a finished ride: the 1 Hz sample recording and, for a
course, the terrain it was ridden over.

## Goals

- Show the recorded power over the whole ride as a chart.
- Lead with name, date and elapsed time.
- Show the elevation profile and total ascent for a course ride.
- Badge any personal record the ride set.
- Read as the same object the post-ride summary shows, in the same palette.

## Non-goals

- No editing, renaming or deleting a ride.
- No re-riding a past workout from this screen.
- No lap/interval breakdown for workout rides — the outcome document stores no per-landmark
  data, and adding it is a separate change.
- No heart-rate or cadence traces. Both channels are recorded, but no heart-rate client exists
  yet and a second trace fights the power chart for the same space.
- No backfill of medals onto rides already in history.
- No changes to the History list.

## Decisions

| Topic | Choice |
|---|---|
| Palette | HUD dark, always — not `Themed*` |
| Raw fields | Workout signature, ride id, joule counts and the end-reason field are dropped |
| Burn | Rendered as matches, never joules |
| Power chart source | The stored 1 Hz recording (`rideSamples`), not the planned targets |
| Chart form | Filled area, columns coloured by zone against `ftpAtRide` |
| Avg / max power | Derived from the recording; absent when there is no recording |
| Records | Persisted onto the outcome at commit time |
| Elevation profile | Existing `CourseProfileChart`, geometry from the course in the library |
| Splits | Rendered locally, not extracted into a component shared with `CourseSummary` |

### Palette

The screen adopts `HUD` directly — `HUD.bg` ground, `HUD_MONO` uppercase labels, accent yellow
figures — matching `RideSummary` and `CourseSummary` rather than the `Themed*` History tab it
is pushed from. This is a deliberate departure from the light/dark chrome: the zone and grade
colour ramps are tuned against a dark ground, and this screen shows the same object the
post-ride summary does.

### Records

The outcome document does not currently record which records a ride set. `RideCommit.records`
is computed at commit time and `commitRideOutcome` drops it; the only surviving trace is the
`rideId` stamped on the winning `effortRecords` document, which moves the moment a later ride
beats it.

Records are therefore persisted onto the outcome. "You set a PR on this ride" is a historical
fact and must stay true after the PR is beaten. The cost is that rides already in history show
no medals, which is accepted — there is no backfill.

### Avg and max power

Derived from the loaded recording rather than persisted. Persisting them would mean widening
`RideCommit` and all three commit builders (`buildRideCommit`, `buildCourseCommit`,
`buildFreeRideCommit`) plus their tests, to duplicate numbers the recording already contains.
A ride with no recording — recorded before the sample recorder existed, or one whose sample
write failed while the outcome write succeeded — shows neither tile and no chart.

## Rejected alternatives

- **Query current records by `rideId`.** No write-path change and works retroactively, but a
  medal would silently vanish from a past ride the day it is beaten. Wrong semantics for a
  history screen.
- **Persist records *and* fall back to the query.** Correct in every case, including old rides,
  at the cost of two code paths and an extra read on every open. Not worth it for a medal.
- **Overlay the planned target profile behind the power trace.** The outcome stores only
  `workoutSignature`, not the expanded intervals, so the targets cannot be reconstructed. Would
  require persisting the interval list per ride.
- **Keep the raw fields behind a "Details" disclosure.** Rejected: the debugging fields have no
  reader, and a disclosure is a place for them to rot.
- **Extract a shared split list with `CourseSummary`.** The two consume different types
  (`CourseSplit` with `wattSum` live, `CourseSplitResult` with `avgWatts` stored), so sharing
  needs a third normalised row type and a change to a screen this work does not otherwise
  touch. Raised separately.

## Architecture

```
app/ride-detail.tsx            wiring only: params, queries, loading/error gating
        │
        ├── loadRideOutcome(rideId)      services/effortRecords.ts
        ├── loadRideSamples(rideId)      services/rideSamples.ts
        └── useCourse(courseId)          hooks/useCourseLibrary.ts  (course rides only)
        │
        ▼
components/ride/RideDetail.tsx           all presentation
        ├── components/ride/PowerTraceChart.tsx    (new)
        ├── components/course/CourseProfileChart.tsx
        └── components/ride/HudTile.tsx
```

### Modules

- `app/ride-detail.tsx` — rewritten to queries plus gating.
- `components/ride/RideDetail.tsx` — new; the whole layout.
- `components/ride/PowerTraceChart.tsx` — new; pure geometry plus SVG.
- `services/effortRecords.ts` — `commitRideOutcome` writes `records`; new
  `saveCourseRecordDelta`.
- `hooks/useCourseSession.ts` — calls `saveCourseRecordDelta` after `commitCourseRecords`.
- `utilities/types.ts` — two optional fields on `StoredRideOutcome`.

## Data model

```ts
// StoredRideOutcome, both optional — every existing document lacks them
records?: RideCommitRecord[];      // effort-set PRs this ride set
courseRecord?: CourseRecordDelta;  // course finish-time and segment PRs
```

`records` comes straight off the commit inside `commitRideOutcome`.

`courseRecord` cannot: `useCourseSession` writes the outcome at `useCourseSession.ts:196` and
only learns the delta from `commitCourseRecords` at line 211, after. It is therefore a second
merge write into the outcome document, made inside the existing best-effort `try` that already
wraps `commitCourseRecords`. A failure there costs a medal and never reports the ride as lost,
which is the same posture that block already takes.

Workout and free rides never write `courseRecord`; course rides never write `records`
(`buildCourseCommit` produces none).

## UI

Top to bottom. Every block below the header is conditional; nothing renders an empty shell.

| Block | Content | Rendered when |
|---|---|---|
| Header | kicker, name, `Mon 12 May · 6:14 PM` | always; kicker only when not a clean finish |
| Hero | elapsed via `formatTime`, 44pt mono accent; `· 2:30 paused` beneath | always; paused line at ≥1s |
| Medals | one chip per record | any record present |
| Power chart | filled area, zone-coloured, dashed FTP hairline | recording exists |
| Stat grid | `HudTile` 2-up | per field |
| Elevation | `CourseProfileChart`, no rider marker, caption `12.4 km · 340 m` | course ride and course found |
| Splits | name · time · avg W, `★` on a segment PR | course ride |
| Verdict | `Held it together` / `You cracked at 18:42` pill | workout ride only |

**Kicker.** `ENDED EARLY` for an abandoned workout or free ride, `DID NOT FINISH` for a course
ride with `courseResult.completed === false`, absent otherwise.

**Medals.** `★ 4×2 MIN — 312 W` per entry in `records` (`formatPatternKey` supplies the label);
`★ COURSE RECORD — 24:15` when `courseRecord.finishTimeIsPR`; one chip per id in
`courseRecord.segmentPRs`, named from the matching split.

**Stat grid.** Avg power and max power (recording only), distance (`distanceM`, absent on
rides recorded before the sample recorder existed), matches, ascent (course only). Matches are
`toMatches(totalBurnJ, defaultBudgetConfig(ftpAtRide))` — derived, not stored.

**Verdict.** Reuses the pill from `RideSummary`. A free ride has no targets and a course ride
has none either, so `cracked` is structurally false for both and the pill would be a lie; it is
shown for workout rides only.

### Power chart

`powerTraceGeometry(samples, ftp, width, height)` is pure and exported separately from the
component, the same split `CourseProfileChart` and `WorkoutProfileChart` use.

- Samples are bucketed into at most 200 columns by mean watts. At 200 columns an hour-long ride
  keeps roughly 18-second resolution. Mean rather than max: a max-per-bucket silhouette
  preserves sprint spikes but reads as noise across a long ride.
- A column's colour is `ZONE_COLORS[classifyZone(mean / ftp * 100)]`.
- Height scales to the ride's own peak bucket with the same headroom idea as
  `WorkoutProfileChart`, so a recovery spin fills the chart as well as a threshold session does.
- A dashed hairline marks FTP, labelled with the value, omitted when FTP sits above the peak.
- Empty or all-zero samples produce no bands and the component renders nothing.

### Missing data

| Case | Behaviour |
|---|---|
| No recording (`loadRideSamples` → null) | No chart, no avg/max tiles. Everything else renders. |
| Sample load fails | Same as no recording. The ride is not reported as broken. |
| Course deleted from the library | No elevation profile. Ascent still reads from `courseResult.elevationGainM`; splits still render from their stored names. |
| No `courseResult` | Course blocks absent — this is a workout or free ride. |
| Outcome missing | Existing "Ride not found" gate, restyled. |

## Testing

- `components/ride/__tests__/PowerTraceChart.test.tsx` — geometry: bucket count at and below
  the cap, height scaling against the peak, zone colour per column, FTP line position, empty
  input yields no bands.
- `app/__tests__/ride-detail.test.tsx` — extended: medals render from `records` and
  `courseRecord`; course blocks appear only with a `courseResult`; chart and avg/max absent when
  `loadRideSamples` resolves null; verdict absent on a free ride; the dropped fields
  (signature, ride id) are gone.
- `services/__tests__/effortRecords-test.ts` — `commitRideOutcome` writes `records`;
  `saveCourseRecordDelta` merges without clobbering the outcome.

## Assumptions

- Avg and max power are absent, not zero, on a ride with no recording.
- The screen is dark in light mode, unlike the History tab it is pushed from.
- Rides already in history show no medals.

## Out of scope follow-ups

- Extract a shared split list between `CourseSummary` and this screen.
- Heart-rate and cadence traces once a heart-rate client exists.
- Per-interval breakdown for workout rides, which needs new persisted data.

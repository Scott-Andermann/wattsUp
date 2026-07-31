# GPX Course Import — Design

**Date:** 2026-07-30
**Status:** Approved, ready for planning

## Summary

A rider picks a `.gpx` file from their device and gets a rideable course out of
it. The route's trackpoints are resampled into fixed 100 m stretches, each
carrying the average grade over that stretch, and adjacent stretches of similar
grade are merged into named segments. The result is an ordinary `Course` —
saved to the rider's Firestore library, listed alongside the catalog courses,
ridden through the existing course ride path, and accumulating course records
like any other.

## Motivation

The course catalog is four hand-authored routes. A rider who wants to ride the
climb they did last summer, or the route of a race they have entered, has no
way to get it into the app. GPX is the format every device and every route
planner already exports, so the file already exists on their phone.

Nothing downstream of the `Course` model needs to change. The ride session, the
physics, the splits, the records — all of it already works against a segment
list. This feature is a new way to produce that list.

## Decisions

### Imported courses live in the rider's Firestore library

Mirrors user workouts exactly (`services/workouts.ts`, `users/{uid}/workouts`).
An imported course is written to `users/{uid}/courses` and appears in the
Courses list next to the catalog courses — one merged list, no "My courses"
tab.

The alternative of local-only storage (AsyncStorage) was rejected because it
diverges from the workouts precedent for no gain, and one-shot "ride this file
now, discard it" was rejected because course records are keyed per course id
(`services/courseRecords.ts`) and mean nothing without a durable course.

### `Course` gains a `source` field

```ts
source: "catalog" | "user";
```

Directly parallel to `Workout.source` (`utilities/types.ts:51`).
`normalizeAuthoredCourse` stamps `"catalog"`; the importer stamps `"user"`.

Id namespaces stay disjoint without extra machinery: catalog courses keep the
`course:` prefix (`COURSE_ID_PREFIX`), user courses use the raw Firestore doc
id. This is the same split workouts already uses.

### The grade cap is 15% for imported courses, 8% for the catalog

`MAX_AUTHORED_GRADE_PCT = 8` exists because there is no trainer-difficulty
setting, so the authored grade reaches the trainer unscaled. That ceiling is
right for authored courses and wrong for real terrain: a 100 m stretch of a
real climb hits 12–15% routinely.

`validateCourse` becomes source-aware — one function, one branch:

| Source | Cap |
|---|---|
| `catalog` | `MAX_AUTHORED_GRADE_PCT` = 8 |
| `user` | `MAX_IMPORTED_GRADE_PCT` = 15 |

15% is a realistic occasional maximum on a road. Clamping everything to 8%
was rejected: it neuters the feature for riders who want hard courses, which is
most of the reason to import a route at all.

Anything steeper than 15% in the source file is clamped rather than rejected —
above 15% is nearly always elevation noise on a single trackpoint, not road,
and the import should never fail on it.

### Sample at 100 m, then merge — 100 m is not the final segment size

100 m is the resolution at which grade is *measured*. It is not the resolution
at which the course is *stored*.

A 40 km route at 100 m is 400 segments. Segments are what the splits list
renders one row each (`components/course/CourseSummary.tsx:65`), what course
records key on (`bestSegmentSec`, one entry per segment), and what the profile
chart draws as SVG bands. 400 of each is a wall of rows, a records document of
400 keys, and per-100 m PR stars that no rider is trying to beat.

So consecutive 100 m samples within **1.5%** of the running distance-weighted
average grade collapse into a single segment. A steady climb becomes one long
segment; a rolling stretch stays fine-grained. Segment count lands in the tens.

The trainer therefore sees a grade smoothed to within 1.5% of the sampled
profile, and segment lengths vary. Both are accepted: the smoothing is small
relative to the resolution of the terrain data itself, and variable-length
segments are already what the catalog authors by hand.

Keeping 100 m all the way through was rejected on the splits/records cost
above. Maintaining two granularities — 100 m for the trainer, 1 km for splits
and records — was rejected because it splits `CourseSegment` into two concepts
and touches the splits and records path for a readability gain the merge
already delivers.

### XML is parsed with `fast-xml-parser`, not regex

The parse is the one step where a wrong answer is invisible. A regex that drops
a third of the trackpoints — because the file uses `gpx:trkpt`, or orders
attributes `lon` before `lat` — produces a plausible-looking course with wrong
distance and wrong grades, and nothing downstream can detect it.

`fast-xml-parser` is pure JS, so it adds no native build cost.

### Segment names are terrain-derived and numbered

GPX carries no segment names, but splits render them
(`components/course/CourseSummary.tsx:74`). Each merged segment is named from
its average grade and numbered within its own kind: "Climb 1", "Descent 1",
"Climb 2", "Flat 1".

| Name | Merged grade |
|---|---|
| Climb | ≥ 3% |
| Rise | ≥ 0.5% |
| Flat | −0.5% … 0.5% |
| Descent | ≤ −0.5% |

Distance ranges ("3.2–5.4 km") were rejected: the split list is read as a story
of the ride, and "Climb 2 was slower than Climb 1" is the comparison a rider
actually makes.

### Import is confirmed on a preview screen before it is saved

Pick file → preview → Save. The preview renders the parsed profile so the rider
can see the shape of the route before committing to it, which is the only way
to notice a file whose elevation data is missing or noisy. It is also the one
place with room to report that segments were clamped.

Saving straight to the library and using the detail screen as the preview was
rejected: a junk file becomes a saved course you then have to delete, and
clamping has nowhere to be reported.

## Architecture

### `courses/gpx/` — pure, no React, no I/O

The screen reads the file; these modules take a string.

**`parse.ts`** — GPX text → `TrackPoint[]` (`{ lat, lon, eleM }`). Reads
`<trkpt>`, falling back to `<rtept>` for route-only files. Namespace prefixes
are stripped. Rejects with a message the preview renders verbatim:

| Condition | Message |
|---|---|
| fewer than 2 points | "This file has no track data." |
| any point missing `<ele>` | "This GPX has no elevation data." |
| total distance under 500 m | "This route is too short to ride." |

**`sample.ts`** — `TrackPoint[]` → fixed 100 m samples. Cumulative horizontal
distance by haversine; elevation linearly interpolated at each 100 m boundary;
grade is rise over run. A trailing remainder under 50 m folds into the previous
sample, 50 m or more stands as its own shorter sample. Each sample's grade is
then clamped to ±15% — clamping happens here, before the merge, so one noisy
trackpoint cannot drag a whole merged segment steep.

**`merge.ts`** — samples → `CourseSegment[]`. Extends the current run while the
next sample's grade is within `MERGE_TOLERANCE_PCT` (1.5) of the run's
distance-weighted average. Each segment's grade is the distance-weighted
average of its clamped samples, so total elevation is preserved exactly against
the clamped profile. Names assigned per the table above.

`MERGE_TOLERANCE_PCT` is the one number expected to need tuning after riding a
real file. It is a single exported constant.

**`import.ts`** — the entry point. GPX text plus filename →
`{ course, notices }`.

| Field | Source |
|---|---|
| `name` | `<trk><name>`, else the filename without extension |
| `description` | `<desc>` if present, else empty |
| `archetype` | elevation gain per km: ≥25 m/km `climb`, ≥10 m/km `rolling`, else `flat` |
| `laps` | undefined — a GPX is one pass |
| `segments` | from `merge.ts`, ids `s0, s1, …` |
| `source` | `"user"` |

`crit` is a lap format and is never inferred.

`notices` carries what the rider should know before saving. Currently one
entry: the count of 100 m samples whose grade was clamped, phrased as "3 of 412
stretches were clamped to 15%". Clamping happens at sample level, so the count
is of samples, not of merged segments.

Segment ids are assigned at import and never renumbered, because course records
key on them.

### `services/courses.ts` — side effects

A direct sibling of `services/workouts.ts`: `listUserCourses`,
`getUserCourse`, `saveUserCourse`, `deleteUserCourse` against
`users/{uid}/courses`.

### `hooks/useCourseLibrary.ts` — React glue

Three screens (`app/courses.tsx:28`, `app/course/[id].tsx:32`,
`app/courseRide.tsx:52`) each run `useQuery(loadCourseCatalog)` followed by
`findCourse`. All three now need catalog and user courses merged. Rather than
triple the query wiring, they move behind `useCourseLibrary()` and
`useCourse(id)`.

This is a targeted cleanup of code the feature has to touch anyway, not a
general refactor.

### `app/course/import.tsx` — wiring only

- Picks with `expo-document-picker` (`copyToCacheDirectory: true`), reads the
  text with `expo-file-system`.
- On success: `CourseProfileChart` over the parsed segments, the stats line the
  Courses cards use (`deriveCourseMetadata`), an editable name field pre-filled
  from the GPX, notices, Save / Cancel.
- On a parse error: the message from `parse.ts`, with "Choose another file".
- Save calls `saveUserCourse`, invalidates the course-library query, and
  `router.replace`s to `/course/[id]`.

Entry point is an Import button in the Courses screen header
(`app/courses.tsx:36`).

### Detail screen

Gains Delete for `source: "user"` courses only.

## Data flow

```
file picker → file text
    → parse.ts    → TrackPoint[]
    → sample.ts   → 100 m samples, grades clamped to ±15%
    → merge.ts    → CourseSegment[] (tens of segments, named)
    → import.ts   → { course, notices }
    → preview screen (rider edits name, confirms)
    → saveUserCourse → users/{uid}/courses/{id}
    → course library → detail screen → course ride (unchanged)
```

## Error handling

Every rejection is a message rendered on the preview screen with a "Choose
another file" action. No import failure is silent, and no partial course is
ever saved — `import.ts` either returns a complete course or throws.

Firestore write failures surface on the preview screen; the parsed course stays
in local state so Save can be retried without re-picking the file.

## Testing

TDD throughout, per `CLAUDE.md`.

| Test | Covers |
|---|---|
| `courses/gpx/__tests__/parse.test.ts` | namespaced tags, `rtept` fallback, each rejection message |
| `courses/gpx/__tests__/sample.test.ts` | haversine against known coordinates, boundary interpolation, trailing remainder either side of 50 m, ±15% clamp |
| `courses/gpx/__tests__/merge.test.ts` | tolerance boundary, distance-weighted grade, name numbering per kind |
| `courses/gpx/__tests__/import.test.ts` | fixture GPX end to end, archetype thresholds, clamp notice |
| `courses/__tests__/catalog.test.ts` (extend) | 12% passes as `user`, fails as `catalog` |
| `services/__tests__/courses.test.ts` | CRUD, mirroring `workouts.test.ts` mocks |
| `app/course/__tests__/course-import.test.tsx` | picker mocked: happy path saves, error path renders |

## Non-goals

- **Renaming after import.** The name is set on the preview screen and fixed
  thereafter.
- **Deduplicating re-imports.** Importing the same route twice makes two
  courses, each with its own records. Merging into an existing course would
  require route matching and a rule for what happens to records when the
  geometry differs.
- **Laps on imported courses.** A GPX is one pass.
- **Trainer difficulty scaling.** Still absent; it is what would let the cap
  rise above 15%.
- **Exporting a course as GPX.**
- **Position, mapping, or anything using latitude and longitude beyond
  computing distance.** The course model is distance and grade.

## Rejected alternatives

- **Clamping every imported grade to 8%** — see the grade cap decision.
- **100 m segments end to end** — see the sampling decision.
- **Separate granularities for trainer and splits** — see the sampling
  decision.
- **Hand-rolled regex XML extraction** — see the parser decision.
- **Local-only (AsyncStorage) storage** and **one-shot ride-and-discard** — see
  the storage decision.
- **A separate "My courses" tab.** One merged list; the source distinction only
  matters for the grade cap and for whether Delete appears.

## Native build note

`expo-document-picker` and `expo-file-system` are both native modules. Adding
them requires `npx expo run:ios` / `run:android`; a Metro reload will not pick
them up. `fast-xml-parser` is pure JS and needs no rebuild.

Neither picker nor file system is available in a meaningful way on the
Simulator for the *file selection* step, but the parse, sample, merge and
import path is pure and fully covered by unit tests, and the preview screen
test mocks the picker.

# wattsUp — Ride Builder & Workout Library (Design)

**Date:** 2026-07-26
**Status:** Design — awaiting user review
**Scope:** Workout data model, persistence, bundled library, builder, and detail screen.
Stops at the handoff to the gamification layer.

## Goal

Give the rider two ways to arrive at a structured workout, in the mould of TrainerRoad:

1. **Pick one from a library** of curated, pre-built rides, filtered by time available,
   workout type, and difficulty.
2. **Build their own** in an interval editor that understands ramps and repeat blocks.

Both paths produce the same thing: a validated workout that expands to a flat
`RideInterval[]`, which — together with the rider's FTP — is the entire contract with the
[ride gamification layer](./2026-07-24-ride-gamification-design.md).

## Non-Goals (this build)

- **No community / shared library.** Riders cannot publish workouts for other riders. That
  drags in moderation, discovery, and permissions, and belongs in its own spec.
- **No in-ride changes.** `ride.tsx` is not touched. "Start Ride" navigates to it with a
  workout id; the gamification plan's step 9 owns the wiring on the other side of that seam.
- **No `.zwo` / `.erg` import or export.**
- **No progression levels.** No TrainerRoad-style "Threshold 4.2" ratings; that is a
  calibration project, not a feature.
- **No remote catalog.** The catalog ships as bundled JSON. The loader is shaped so moving
  it to Firestore later is a one-file change.

## Architecture

The feature divides into a pure logic core with no React and no network, and a thin screen
layer over it. Everything that can be **derived** is derived rather than stored: the flat
interval list is derived from the authored form, and the filter/sort metadata is derived from
the flat list. Nothing hand-entered can go stale.

```
/workouts
  types.ts        # Workout, WorkoutSegment, RepeatBlock, RideInterval  <- canonical
  expand.ts       # expandWorkout(workout) -> RideInterval[]
  zones.ts        # %FTP zone boundaries + classification
  derive.ts       # deriveMetadata(workout, ftp) -> WorkoutMetadata
  validate.ts     # validateWorkout(workout) -> ValidationResult
  duplicate.ts    # duplicateWorkout(source, authorUid) -> Workout  (pure)
  catalog.ts      # loadCatalog() — bundled JSON now, remote-shaped
  catalog/*.json  # the seed workouts (data, not code)
  __tests__/

/services
  workouts.ts     # Firestore CRUD under users/{uid}/workouts

/components
  WorkoutProfileChart.tsx   # stepped, zone-coloured block chart
  WorkoutCard.tsx           # list row: mini profile + derived stats

/app/(tabs)/workouts.tsx    # segmented: Library | My Workouts   (replaces build.tsx)
/app/workout/[id].tsx       # detail
/app/workout/edit.tsx       # builder — create and edit
```

`components/RideChart.tsx` is a line/area chart over arbitrary `(x, y)` points and is **not**
reused here — a workout profile is a stepped, zone-coloured block chart. `RideChart` stays as
it is, for live ride telemetry.

## Domain Model (`workouts/types.ts`)

```ts
type PowerType = "watts" | "percent";

/** The flat, expanded unit. Canonical definition lives here. */
interface RideInterval {
  id: string;
  duration: number;               // seconds
  powerValue: number;             // start power
  powerEndValue?: number;         // present => linear ramp to this value
  powerType: PowerType;
  targetRpm?: number;
}

interface RepeatBlock      { kind: "repeat";   id: string; reps: number; children: RideInterval[] }
interface IntervalSegment  { kind: "interval"; id: string; interval: RideInterval }
type WorkoutSegment = IntervalSegment | RepeatBlock;

/** The authored form. This is what is stored. */
interface Workout {
  id: string;
  name: string;
  description: string;
  segments: WorkoutSegment[];
  source: "catalog" | "user";
  authorUid?: string;             // user workouts only
  createdAt?: unknown;            // Firestore timestamp
  updatedAt?: unknown;
}
```

### Type ownership

`RideInterval` currently lives in `game/types.ts`, where the in-flight gamification work
already imports it. The canonical definition moves to `workouts/types.ts` — the workout model
is this feature's domain and the game layer is its consumer — and **`game/types.ts` re-exports
it**, so no existing import breaks. `powerEndValue` is new; it is optional, so existing
gamification code compiles unchanged.

### Three model decisions

**Repeat blocks nest one level only.** A block holds intervals, never other blocks. Expansion
stays a single flat map and the builder never indents past one step. Genuinely nested
structures are authored as two adjacent blocks.

**Ramps survive expansion.** `expandWorkout()` flattens *structure*, not power: a ramp remains
one interval carrying both endpoints. The chart and the derived stats sample it.

**Ramps resolve to mean watts at the gamification handoff.** The gamification spec's `Landmark`
carries a single scalar `targetWatts`, and a ramp has no single value. Mean is correct for
warmups and cooldowns, which the crack detector never evaluates anyway. It is wrong for a ramp
test, where mean power badly understates the closing minutes — see Open Decisions.

## Expansion (`expand.ts`)

**`expandWorkout(workout): RideInterval[]`** — interval segments pass through; repeat blocks
emit their children `reps` times in order. Expanded intervals receive deterministic derived ids
of the form `${segmentId}:${rep}:${childId}`, so the chart keys stably across edits and a
future "which segment is this interval from?" lookup is possible without a side table.

Pure, and needs no FTP. Storing only the authored form and deriving the flat list on demand is
what keeps the repeat block the rider typed intact across a save/reopen round-trip.

**`resolveWatts(interval, ftp): { startW: number; endW: number }`** resolves `percent` against
FTP and passes `watts` through, filling `endW` from `startW` when the interval is not a ramp.
Used by both the chart and `derive.ts`.

## Zones (`zones.ts`)

Boundaries as exported, tunable constants, in % of FTP:

| zone | %FTP |
|---|---|
| `recovery` | ≤ 55 |
| `endurance` | 56–75 |
| `tempo` | 76–87 |
| `sweetSpot` | 88–94 |
| `threshold` | 95–105 |
| `vo2max` | 106–120 |
| `anaerobic` | > 120 |

`classifyZone(pctFtp): Zone`.

## Derived Metadata (`derive.ts`)

```ts
interface WorkoutMetadata {
  totalDurationSec: number;
  normalizedPowerPct: number;          // NP expressed as % of FTP
  intensityFactor: number;             // NP / FTP
  tss: number;
  primaryType: Zone;
  zoneSeconds: Record<Zone, number>;
}

deriveMetadata(workout: Workout, ftp: number): WorkoutMetadata
```

1. Build a 1 Hz target curve in %FTP from the expanded intervals; ramps interpolate linearly.
2. Normalized power by the standard algorithm: 30 s rolling mean → fourth power → mean →
   fourth root.
3. `intensityFactor = normalizedPowerPct / 100`;
   `tss = totalDurationSec × IF² / 3600 × 100`.
4. `primaryType` is the **highest-intensity** zone holding at least
   `max(8 min, 10% of totalDurationSec)` of the ride, falling back to whichever zone holds the
   most time when none qualifies. `recovery` is excluded from **both** the qualifying test and
   the fallback, so a rest-heavy VO2 session is never classified as recovery. `primaryType` is
   therefore always one of the six filterable types, and the Library's type chips are exactly
   those six — no chip can be dead by construction.

**FTP-independence.** For a workout authored entirely in `percent`, FTP cancels out of NP, IF,
and TSS — the catalog's numbers are identical for every rider. The `ftp` argument only does
real work for watts-authored rider workouts. This is what makes deriving at load time both
cheap and safe.

## Catalog (`catalog.ts`, `catalog/*.json`)

**`loadCatalog(): Promise<Workout[]>`** — parses and validates the bundled JSON, stamps
`source: "catalog"` and `catalog:`-prefixed ids. It returns a Promise despite being synchronous
today; that is the remote seam. Moving the catalog to Firestore later edits this file only.

The seed set is **12–18 workouts** — at least two at each of the six filterable types
(endurance, tempo, sweet spot, threshold, VO2 max, anaerobic) spread across short, medium, and
long durations. The catalog is *data*: with a schema and a validation test in place, growing it
to sixty later is content editing that touches no code.

**Bundled workouts are authored in `percent` only, never raw watts.** A shared workout has to
mean the same thing to a 180 W rider and a 320 W rider. Raw watts remain available in
rider-authored workouts, where they are meaningful. `validate.ts` enforces this for
`source: "catalog"`.

## Persistence (`services/workouts.ts`)

Firestore, under `users/{uid}/workouts/{id}`, following the existing convention in
`services/firestore.ts` (`merge: true`, `serverTimestamp()`).

```ts
listUserWorkouts(): Promise<Workout[]>
getUserWorkout(id: string): Promise<Workout | null>
saveUserWorkout(workout: Workout): Promise<string>       // create or update
deleteUserWorkout(id: string): Promise<void>
```

Duplication is **not** a service call. `workouts/duplicate.ts` exports a pure
`duplicateWorkout(source, authorUid): Workout` that returns a fresh id, `source: "user"`, the
given `authorUid`, a suffixed name, and regenerated segment/interval ids. The builder holds
that value as unsaved state and writes it through the ordinary `saveUserWorkout` on Save.

Keeping it pure means "Duplicate & Edit" on a workout the rider then abandons leaves nothing
behind in Firestore, and there is exactly one write path instead of two. It remains the **only**
way a catalog workout becomes editable — the bundled catalog itself is read-only.

Offline behaviour comes from the SDK rather than from code: React Native Firebase enables
offline persistence by default, so cached workouts open without signal and writes queue.

react-query keys: `["catalog"]`, `["userWorkouts"]`, `["userWorkout", id]`. Mutations
invalidate the relevant keys.

## Screens

**`app/(tabs)/workouts.tsx`** — replaces the Build tab. A segmented control switches between
*Library* and *My Workouts*. Riders pick a workout far more often than they author one, so the
library is the tab's default face and the builder is one push away.

- *Library*: filter bar (duration buckets, type chips, sort by TSS) over `WorkoutCard` rows.
- *My Workouts*: the same rows, a "+" to the builder, and an empty state pointing at the
  library.

Filtering and derivation run client-side across the whole catalog. At 12–60 workouts that cost
is negligible, and it keeps filtering a pure function of data already in memory.

**`app/workout/[id].tsx`** — full `WorkoutProfileChart`, name, description, a derived stats row
(duration / IF / TSS / type), and a read-only segment list. Actions: **Start Ride** always;
**Duplicate & Edit** for catalog workouts; **Edit** and **Delete** for the rider's own. Ids
prefixed `catalog:` resolve from the bundled catalog, all others from Firestore.

**`app/workout/edit.tsx`** — the builder, ported from `build.tsx`. A read-only profile chart is
pinned at the top and updates as the rider types; the existing inline `TextInput` rows stay,
since numeric entry is most of what this screen does and the rows are already keyboard-friendly.
Repeat blocks render as a collapsible group header (`4× · 8:00`) wrapping their child rows.

Creating a block is **"Add Repeat" inserts an empty block; "Add Interval" adds into the
selected block if one is selected**, rather than a multi-select "group these rows" mode — less
transient state to manage, and no mode to escape from. Tapping a block header selects it;
tapping it again deselects. With nothing selected, "Add Interval" appends at the top level.

**Ramps** are authored per row: a toggle on the power field reveals a second "to" input, and
filling it sets `powerEndValue`. Clearing it makes the interval constant again.

**Reordering** operates within a row's own level — a child moves inside its block, a top-level
segment moves among top-level segments. Blocks move as a unit.

The footer shows derived stats in place of today's total/avg. Route params are `id?` for edit
and `duplicateFrom?` for the duplicate flow, with an unsaved-changes guard on back.

**`/ride`** — unchanged. Receives `workoutId`.

### Data flow

```
catalog.ts ──┐
             ├─> react-query ──> deriveMetadata(workout, ftp) ──> filter/sort ──> WorkoutCard
services/    │                          (memoized per workout+ftp)
 workouts ───┘

detail ──> expandWorkout ──> WorkoutProfileChart
       └─> Start Ride ──> router.push('/ride', { workoutId })
```

## Validation (`validate.ts`)

**`validateWorkout(workout): { ok: boolean; errors: ValidationError[] }`**

- `name` non-empty, ≤ 60 characters.
- At least one interval after expansion.
- Every interval duration between 5 s and 4 h.
- `percent` targets within 1–200; `watts` targets within 1–2000. `powerEndValue`, when present,
  obeys the same bounds as `powerValue`.
- Repeat blocks: `reps` between 2 and 20, `children` non-empty.
- Total expanded duration ≤ 6 h.
- `source: "catalog"` only: every interval must be `powerType === "percent"`.

The builder disables Save while a workout is invalid and marks the offending row inline.
Catalog JSON is validated in a test, so a malformed seed workout fails CI; `loadCatalog()`
additionally skips-and-warns at runtime rather than blanking the library screen.

## Error Handling

- **Firestore read failure.** The Library renders fully regardless, because the catalog is
  local. My Workouts shows an error row with react-query's retry.
- **Save failure.** Alert, remain on the builder, preserve state. Nothing is lost.
- **Unknown workout id.** Not-found state with a back action.
- **Missing FTP on the profile.** Falls back to 200, as `build.tsx` does today. Catalog
  metadata is unaffected either way, since percent-only workouts are FTP-independent.

## Testing Strategy

Steps 1–7 of the build sequence are pure logic with no UI, testable without a device.

- **expand** — repeat expansion count and order; deterministic derived ids; ramps preserved
  rather than subdivided; a block with one child; interval and block segments interleaved.
- **zones** — every boundary value on both sides.
- **derive** — NP of a steady-state workout equals its steady power; ramp interpolation;
  known-workout fixtures produce expected duration/IF/TSS; the `max(8 min, 10%)` `primaryType`
  rule and its most-time fallback; FTP-independence for percent-only workouts (two different
  FTPs, identical metadata).
- **validate** — each rule asserted both positive and negative; the catalog percent-only rule
  fires only for `source: "catalog"`.
- **catalog** — every bundled JSON parses and validates; all ids unique; every workout is
  percent-only; **every type filter returns at least one workout**, which is the test that
  keeps the library from shipping dead filters.
- **duplicate** — `duplicateWorkout` sets a new id, `source: "user"`, and `authorUid`;
  regenerates every segment and interval id; leaves the source object untouched.
- **services/workouts** — against a mocked Firestore: create versus update; delete; list scoped
  to the current uid.
- **WorkoutProfileChart** — block count and relative widths for a workout combining a repeat
  block and a ramp.
- **Builder screen** — add, remove, and reorder an interval; add a repeat block; Save calls the
  mutation with the expected payload; Save is disabled while invalid.

## Open Decisions Flagged for Review

- **Ramps resolve to mean watts at the gamification handoff.** Correct for warmups and
  cooldowns; wrong for a ramp test. The alternative — subdividing a ramp into fixed steps —
  was rejected because it would make the gamification layer's `detectEffortSets()` see twenty
  bogus reps. If ramp tests become a first-class feature, revisit with an explicit
  `isRampTest` flag rather than by changing expansion.
- **Zone boundaries and the `max(8 min, 10%)` `primaryType` threshold are conventional
  starting values**, exported as constants so they can be tuned against the real catalog.

## Build Sequence (for the implementation plan)

1. `workouts/types.ts`; `game/types.ts` re-exports `RideInterval`.
2. `expand.ts` (+ tests).
3. `zones.ts`, `derive.ts` (+ tests).
4. `validate.ts` (+ tests).
5. `WorkoutProfileChart.tsx` (+ tests).
6. Seed catalog JSON + `catalog.ts` (+ catalog validation test).
7. `duplicate.ts` and `services/workouts.ts` (+ mocked-Firestore tests).
8. `app/(tabs)/workouts.tsx` replacing `build.tsx`, plus `WorkoutCard`.
9. `app/workout/[id].tsx` detail screen.
10. `app/workout/edit.tsx` builder.
11. Start Ride handoff → `/ride?workoutId=`.

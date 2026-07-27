# wattsUp — Ride History Tab (Design)

**Date:** 2026-07-27  
**Status:** Approved  
**Scope:** New History tab listing `rideOutcomes`, with a detail screen for a single outcome.

## Goal

Let the rider browse past rides in a scrolling list (newest first) and open one to see its full stored outcome. Completed and abandoned rides both appear, visually distinguished.

## Non-Goals (v1)

- No text search or stat filters
- No delete / rename / edit of outcomes
- No charts or power curves
- No re-opening a past workout as a new ride
- No changes to the stub `search.tsx` or Home’s Search button
- No backfill of `workoutName` on existing documents

## Decisions

| Topic | Choice |
|---|---|
| Navigation | New `(tabs)/history` tab + root stack `ride-detail` (same pattern as `ride` / `search`) |
| Data source | Existing `users/{uid}/rideOutcomes` collection |
| Ordering | `endedAtMs` descending, all time |
| Workout name | Persist optional `workoutName`; hard-code `"default ride"` on new commits |
| Missing name | List falls back to formatted `endedAtMs` as primary label |
| Scope of list | All outcomes; badge Completed vs Abandoned |
| Tap | Push `/ride-detail?rideId=…` with full field dump |

## Architecture

```
History tab (FlatList + react-query)
        │  loadRideOutcomes()
        ▼
services/effortRecords.ts  →  Firestore rideOutcomes
        │  loadRideOutcome(rideId)
        ▼
ride-detail (root Stack screen)
```

### Modules

- `app/(tabs)/history.tsx` — list screen
- `app/(tabs)/_layout.tsx` — register History tab (before Settings)
- `app/ride-detail.tsx` — detail screen
- `app/_layout.tsx` — register `ride-detail` with header + back
- `services/effortRecords.ts` — `loadRideOutcomes`, `loadRideOutcome`; write `workoutName` in `commitRideOutcome`
- `game/rideCommit.ts` — add `workoutName` to `RideCommit` / build path (hard-coded `"default ride"`)

## Data model

Extend the persisted outcome (and the commit payload that feeds it):

```ts
// on StoredRideOutcome / RideCommit
workoutName?: string; // written as "default ride" for new rides
```

Existing documents without `workoutName` remain valid. `loadRecentOutcomes` (capacity window) is unchanged and does not require the new field.

### Loaders

- `loadRideOutcomes(): Promise<StoredRideOutcome[]>`  
  Query `rideOutcomes` with `orderBy('endedAtMs', 'desc')`.  
  If Firestore requires an index, add it when the console prompts; single-field `orderBy` usually needs none.

- `loadRideOutcome(rideId: string): Promise<StoredRideOutcome | null>`  
  `doc(rideId).get()`; return `null` if missing.

### Commit

`commitRideOutcome` / `buildRideCommit` always set `workoutName: "default ride"` until real workout titles exist.

## UI

### History tab

- Safe-area + Themed* layout consistent with other tabs
- `useQuery({ queryKey: ['rideOutcomes'], queryFn: loadRideOutcomes })`
- `FlatList` with pull-to-refresh (`refetch`)
- Empty: “No rides yet”
- Loading / error: same patterns as Home / Settings where practical
- Row:
  - Primary: `workoutName` if present, else formatted `endedAtMs`
  - Secondary: date (if name is primary) + Completed / Abandoned badge
  - Abandoned: muted text or subdued badge color
- Tap → `router.push({ pathname: '/ride-detail', params: { rideId } })`

### Detail screen

- Header title from `workoutName` or “Ride”
- Scroll of labeled fields from `StoredRideOutcome`: name, date, end reason, FTP, total/peak burn, cracked, burn at crack, crack elapsed, paused, workout signature, ride id
- Missing / failed load: “Ride not found” with ability to go back

## Error handling

- Unauthenticated: existing auth redirect; loaders may throw “User not authenticated” like other effortRecords helpers
- Network / Firestore errors: surface on list via query error state; detail shows not-found or error message
- Stale cache: pull-to-refresh; optional invalidate of `['rideOutcomes']` after a successful ride commit is nice-to-have, not required for v1

## Testing

- Unit: `commitRideOutcome` writes `workoutName: "default ride"`
- Unit: `loadRideOutcomes` / `loadRideOutcome` against the existing Firestore mocks in `services/__tests__/effortRecords-test.ts`
- Unit: `buildRideCommit` includes `workoutName` when that field is added on the commit type
- No new end-to-end or heavy screen tests unless the repo already patterns that for tabs

## Tab placement

Order: Home → Just Ride → Build → **History** → Settings.  
Icon: `clock.fill` via `IconSymbol` (map a Material fallback if the symbol table requires it, same as other tabs).

## Out of scope follow-ups

- Search / filter
- Real workout names from the builder / library
- Home “Last Ride” powered by the same loader
- Invalidate query on ride end

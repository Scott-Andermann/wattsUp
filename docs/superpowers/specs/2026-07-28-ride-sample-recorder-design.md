# Ride sample recorder

Written against `main` at 90e41ed (free ride detail hides crack fields, post-save
edit routing tested).

## Goal

Record per-tick ride data. Persist to Firestore. Foundation for TCX export to
Strava and per-ride charts.

Today app scores rides, not records them. `useRideClock` ticks 1Hz, forwards
only `watts` + `dt`. Reducers fold into accumulators (`wattSum`, `weightedSec`,
`maxWatts`). `commitRideOutcome` writes totals. Cadence, speed, HR dropped on
floor. No time series anywhere -> nothing to upload, nothing to chart.

## Scope

In scope:

- Widen `useRideClock` tick -> carry cadence/speed/hr, not just watts.
- One staleness rule for whole reading, shared by clock + HUD.
- Pure recorder module. Buffers samples, accumulates distance.
- Distance integrated from `speedKph`. Stored on outcome + per sample.
- Firestore persistence, columnar chunks, written once at ride end.
- Both ride paths: workout ride + free ride.
- `hr` field reserved, nullable.

Out of scope:

- BLE heart-rate client. `SensorRole` has `'heartRate'`; only `TrainerDevice`
  exists. Field stays null till HRM lands.
- Chart UI on ride-detail. `RideChart` exists, stays unwired. Separate change.
- TCX/FIT encoder. Strava OAuth. Strava upload.
- Sample recording for `ftpRamp` mode. See Decisions.
- Backfill of existing rides.

## Decisions

| Question | Decision |
| --- | --- |
| Where samples live? | Firestore subcollection `users/{uid}/rideSamples/{rideId}`. No new deps, mirrors `rideOutcomes`, gets offline queue free, charts on any device. |
| When written? | Once at ride end, beside `commitRideOutcome`. Buffer in ref during ride. Matches durability outcomes already have — force-quit loses ride today too. |
| Capture inside reducer? | No. Reducer = pure game model (burn, crack, zones). Sample log = I/O. Also spreading growing array into new state 3600x/ride. |
| Capture from BLE feed direct? | No. Records before start + through pauses, no `dt` clamp, duplicate staleness logic, stream never lines up with `elapsedSec`. |
| Record while paused? | No. Both reducers return early on pause, never advance `elapsedSec`. Recorder skips too -> invariant `samples.length === elapsedSec`. Pause = timestamp gap, which is how TCX says "stopped". |
| Sample timestamp form? | `tMs` offset from `startedAtMs`. Not ride-seconds — ride-seconds compress pauses out -> Strava reports moving time == elapsed on every paused ride. Not epoch — bigger for no gain. |
| Row or columnar in Firestore? | Columnar. Firestore stores field name per map entry; rows repeat 6 key names 3600x/hr. Columns store name once per chunk. |
| Chunk? | Yes, 3600 samples. Without it 5hr ride exceeds 1MB doc cap -> write fails *after* ride over. Cost = loop over slices. |
| Samples fail to write? | Ride still saved. `commitStatus` stays `'saved'`, separate `sampleError` set. Flipping to `'error'` tells rider ride lost when it is not. |
| `ftpRamp` samples? | Not saved. `commit()` returns early for ramp, writes no outcome -> samples would orphan. Recorder runs, snapshot discarded. |

## Components

### New: `game/rideRecorder.ts`

```ts
export interface RideSample {
  /** Offset from the recording's startedAtMs. Wall clock, so a pause is a gap. */
  tMs: number;
  watts: number;
  cadence: number | null;
  speedKph: number | null;
  hr: number | null;
  /** Cumulative metres at this sample. */
  distanceM: number;
}

export interface RideRecording {
  startedAtMs: number;
  samples: RideSample[];
  distanceM: number;
}

export function createRideRecorder(startedAtMs: number): {
  record(tick: ResolvedTick, dt: number, atMs: number): void;
  snapshot(): RideRecording;
};
```

`atMs` param, not `Date.now()` inside -> recorder pure, test drives hour of
riding in loop.

Distance: `distanceM += (speedKph ?? 0) / 3.6 * dt`. Trainer without speed ->
0, never `NaN`. One `NaN` propagates through every later cumulative value.

Recorder never throws. Array push + arithmetic.

### Modified: `game/rideClock.ts`

`resolveTickWatts` -> `resolveTickSample(sample, nowMs, staleMs): ResolvedTick`.
One staleness rule, whole reading: past `SAMPLE_STALE_MS`, watts -> 0,
cadence/speedKph/hr -> `null`.

```ts
export interface ResolvedTick {
  watts: number;
  cadence: number | null;
  speedKph: number | null;
  hr: number | null;
  /** False once the last sample aged out — rider stopped or link dropped. */
  fresh: boolean;
}
```

`RideSample` above imports this type from here.

`resolveTickDt` untouched. Still clamps to `MAX_TICK_DT_SEC` -> backgrounded app
cannot inject one huge sample.

### Modified: `hooks/useRideClock.ts`

`sampleRef` widens `{ watts, atMs }` -> full `SensorTick` + `atMs`.
Callback `onTick(tick: ResolvedTick, dt: number)`.

### Modified: `hooks/useFreshTick.ts`

Delegates to `resolveTickSample`. Stops re-implementing staleness compare.
Public `FreshTick` shape unchanged -> `ride.tsx` + `freeRide.tsx` untouched.

### Modified: `hooks/useRideSession.ts`, `hooks/useFreeRideSession.ts`

```ts
// Lazy, not useRef(createRideRecorder(Date.now())).current — that form
// re-allocates a recorder every render and throws it away. Same pattern as
// seedFtpRef already in this file.
const recorderRef = useRef<RideRecorder | null>(null);
if (recorderRef.current === null) {
  recorderRef.current = createRideRecorder(Date.now());
}
const recorder = recorderRef.current;

useRideClock(lastTick, !ended, (tick, dt) => {
  dispatch({ type: 'tick', watts: tick.watts, hr: tick.hr ?? 0, dt });
  if (!stateRef.current.paused) recorder.record(tick, dt, Date.now());
});
```

Pause check reads `stateRef` already present for commit effect. Holds the
invariant. Mirrors reducers' own early return.

Ordering: `stateRef` today declared *after* `useRideClock` in both hooks
(`useRideSession.ts:227`, `useFreeRideSession.ts:87`). Closure reads it only
once interval fires, so it works — but move both declarations above the
`useRideClock` call. Reads as a bug otherwise.

Session gains `sampleError: string | null`.

### Modified: `game/rideCommit.ts`, `game/freeRideCommit.ts`

`RideCommit` gains `distanceM`, sourced via `BuildRideCommitOptions` — distance
is recording concern, not game concern. Never touches burn or crack. Both
builders share options type -> one addition.

### Modified: `services/effortRecords.ts`

`StoredRideOutcome` gains `distanceM`. Ride-detail + future Strava upload read
distance without pulling samples.

### New: `services/rideSamples.ts`

`saveRideSamples(rideId, recording)`, `loadRideSamples(rideId)`.

## Firestore layout

```
users/{uid}/rideSamples/{rideId}            ← meta doc
users/{uid}/rideSamples/{rideId}/chunks/{i} ← columnar sample chunks
```

Meta doc:

```ts
{ rideId, schemaVersion: 1, startedAtMs, sampleCount, chunkCount, distanceM }
```

Chunk doc:

```ts
{
  index: number,
  tMs: number[],
  watts: number[],
  distanceM: number[],
  cadence?: number[],   // omitted when the sensor never reported
  speedKph?: number[],
  hr?: number[],
}
```

`null` inside present column = mid-ride dropout. Absent column = sensor never
reported at all. `hr` absent until HRM client exists.

Chunk size 3600. 6 columns x 3600 x ~9 bytes ≈ 194KB. Well under 1MB cap.

Write = single `writeBatch`, meta + all chunks, atomic. 500-doc batch cap; 10hr
ride = 11 docs. Fixed doc ids + `.set()` -> idempotent -> `retryCommit`
re-running whole commit is safe. Same property `commitRideOutcome`'s merge-set
relies on.

Read = meta, then chunks `orderBy('index')`, unpack columns -> `RideSample[]`.
Meta absent -> return `null`. Every pre-change ride hits that path. No
migration.

`schemaVersion: 1` so a later format change is detectable, not guessed.

## Error handling

Commit order:

```ts
await commitRideRecords(payload);
await commitRideOutcome(payload);
await saveRideSamples(rideId, recorder.snapshot());  // last, deliberately
```

Outcome = source of truth (capacity model, PRs, ride tally). Samples
supplementary. Outcome write fails -> existing `'error'` + `retryCommit`,
unchanged. Samples write fails -> `commitStatus` reaches `'saved'`,
`sampleError` set, `console.error` as rest of codebase does.

No UI renders `sampleError` this change (chart work out of scope). Exposed not
swallowed -> next change has seam, failure not invisible.

Edge cases:

- Zero samples (rider backs out before first tick) -> skip write entirely. No
  meta doc, no empty chunk. `loadRideSamples` -> `null`.
- No speed from trainer -> distance 0, no `NaN`.
- Long suspension -> nothing new. `resolveTickDt` clamp already handles.
- `ftpRamp` -> recorder runs, snapshot discarded.

## Manual step, outside repo

No `firestore.rules` in repo — rules live in Firebase console. If written
`match /users/{uid}/{document=**}`, new path already covered. If collections
enumerated explicitly, add `rideSamples` + its `chunks` subcollection, else
every write fails permission-denied at ride end.

## Testing

New:

- `game/__tests__/rideRecorder-test.ts` — pure, no mocks. Drive ticks in loop:
  sample count, `tMs` offsets, cumulative distance from `speedKph`, `null`
  passthrough when sensor absent, zero distance + no `NaN` when speed missing.
- `services/__tests__/rideSamples-test.ts` — pack/unpack round-trip. Chunk
  boundary at exactly 3600 (3600 -> 1 chunk, 3601 -> 2). Column omitted when
  every value null. Meta counts match. Follow `effortRecords-test.ts` mock
  pattern.

Updated:

- `game/__tests__/rideClock-test.ts` — `resolveTickWatts` cases become
  `resolveTickSample` cases. Add: staleness nulls cadence/speed/hr, not only
  zeroes watts.
- `hooks/__tests__/useRideClock-test.ts` — new callback shape, full reading
  forwarded.
- `hooks/__tests__/useFreshTick-test.ts` — behaviour unchanged, should pass
  untouched. If it fails, refactor broke something.
- `game/__tests__/rideCommit-test.ts`, `game/__tests__/freeRideCommit-test.ts`,
  `services/__tests__/effortRecords-test.ts` — `distanceM` through options into
  payload, into Firestore.
- `hooks/__tests__/useFreeRideSession-test.ts` — samples saved after outcome.
  Samples failure leaves `commitStatus === 'saved'` with `sampleError` set.

Invariant test that matters most: tick, pause, tick, resume, tick ->
`recorder.snapshot().samples.length === state.elapsedSec`. Design wrong
anywhere, shows there.

Manual: one real Kickr ride. Firestore console -> meta doc, chunk count,
distance all plausible.

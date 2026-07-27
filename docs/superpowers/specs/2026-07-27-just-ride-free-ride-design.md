# Just Ride — free ride mode

Written against `main` at 8666179 (BLE connect gate merged, History tab, ride
keep-awake, `workoutName` on outcomes).

## Goal

Start an unstructured ride from the **Just Ride** tab. Same HUD language as the
workout ride, minus everything that only exists because a plan does: no
intervals, no interval chrome, no ERG, and no target watts in the gauge.

The gauge instead becomes a full ring whose *colour* carries the intensity —
blue when easy, yellow at FTP, red when deep.

## Scope

In scope:

- A launcher screen on the Just Ride tab, behind the existing BLE connect gate.
- Routing the Home screen's **Just Ride** button to the free ride. It currently
  calls `requestRide({ id: '2', type: 'featured' })`, which opens the workout
  ride screen — the button has been mislabelled since it was added.
- A free-ride HUD screen.
- A free-ride reducer and session hook.
- An intensity colour scale, and an intensity mode on `PowerRing`.
- A free-ride summary.
- Persistence: ride outcome flagged as a free ride, excluded from the capacity
  model; profile ride counter bumped after five minutes of riding.

Out of scope:

- Distance, route, or elevation. Nothing accumulates distance today.
- Free-ride PRs. Effort records are keyed on interval structure, which a free
  ride has none of.
- Changes to the workout ride's behaviour, beyond extractions that leave it
  functionally identical.

## Decisions

| Question | Decision |
| --- | --- |
| What does selecting the tab do? | Shows a launcher screen; a **Start riding** button opens the HUD. An accidental tab tap must not begin recording a ride. |
| ERG on a free ride? | Dropped entirely. No ERG pill, no ±5W buttons. Resistance mode only. |
| Gauge without a target? | Full ring at all times, coloured by intensity. No fill arc, no over-state. |
| Colour scale endpoints? | Blue at or below 0.5×FTP, yellow at FTP, red at or above 1.5×FTP, interpolated smoothly. |
| Second tile? | Avg power and Matches, under a full-width Total time. |
| Header title? | "Just Ride". |
| Persisted? | Yes — ride outcome with a `freeRide` flag, excluded from the capacity model. No effort records. |
| Ride counter? | Bumped after 5 minutes of riding time. |
| Reducer? | A separate free-ride reducer, not a mode flag on `rideReducer`. |

## Why a separate reducer

Three options were weighed.

**A synthetic single landmark** — one open-ended landmark with `targetWatts: 0`
run through the existing reducer — is cheapest to write and dishonest
everywhere else. `isInZone(watts, 0, 0.05)` is true only at exactly zero watts,
so `timeInZonePct` becomes noise; the duration is a sentinel that must be large
enough never to expire; `generateStage` invents a theme for a ride with no
story. Every consumer would then need to know which fields are meaningless.

**A `mode` flag on `RideState`** keeps one reducer but branches inside
`handleTick`, which is the most intricate function in the codebase and carries
several hard-won fixes — variable and multi-second `dt`, ticks spanning several
landmarks, deduped PR flagging. Threading a second mode through its
landmark-walk loop risks all of that for a mode that never advances a landmark.

`useRideSession` already carries a `RideMode` (`'standard' | 'ftpRamp'`), so
this is the option with local precedent. It does not extend to free ride,
though, and the difference is the point: an FTP ramp is still a workout. It
builds a real `Stage` through `buildFtpRampStage`, with landmarks, targets and
durations, and `handleTick` walks it exactly as it walks any other. `mode`
there selects *which* stage to build. A free ride has no stage at all — there
is nothing for the landmark loop, the zone accounting, the shortfall detector
or the effort-set finalizer to operate on. It is a different reducer, not a
different stage.

**A separate free-ride reducer** was chosen. A free ride's state is genuinely
smaller: elapsed, paused, burn, average and max watts. The two modes share
telemetry *sources* — the effort budget and the ride clock — not structure, and
those sources are already factored into reusable modules.

For the same reason there is no shared `RideSession` interface. Forcing one
would make a free ride carry `timeInZonePct`, `setResults` and `landmark`
fields it cannot populate. What is shared is presentational components and pure
modules.

## Components

### `game/freeRideReducer.ts` (new)

```ts
interface FreeRideState {
  config: EffortBudgetConfig;
  elapsedSec: number;
  pausedSec: number;
  wattSum: number;      // watt-seconds; ÷ elapsedSec gives the average
  maxWatts: number;
  effort: EffortBudgetState;
  paused: boolean;
  status: 'active' | 'ended';
}

type FreeRideAction =
  | { type: 'tick'; watts: number; dt: number }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'end' };
```

`tick` folds one sample: `updateBudget` for the burn, `wattSum += watts * dt`,
`elapsedSec += dt`, and a `maxWatts` high-water mark. A tick while paused adds
to `pausedSec` only, so paused time never dilutes the average. Ticks after
`end` are ignored, matching `rideReducer`.

There is no `weightedSec`. That field exists in the workout reducer because a
ride can end mid-interval and only credited time should count; on a free ride
every second is credited, so `elapsedSec` is the denominator.

No landmarks, no shortfall, no zone accounting, no effort sets — none of them
have anything to measure against without a target.

### `hooks/useFreeRideSession.ts` (new)

Mirrors `useRideSession`'s shape. Loads FTP from the `userProfile` query,
builds `defaultBudgetConfig(ftp)`, runs the reducer off the ride clock, and
owns the commit lifecycle.

Exposes flat values: `elapsedSec`, `pausedSec`, `avgWatts`, `maxWatts`,
`matchesBurned`, `paused`, `ended`, `commitStatus`, `commitError`, `pause`,
`resume`, `end`, `retryCommit`.

`end()` takes no argument. `useRideSession.end` takes an `ExitReason` only
because the answer sets or clears a crack latch, and a free ride has none.

### `hooks/useRideClock.ts` (extracted)

Both sessions need the same thing: hold `lastTick` in a ref, fire a one-second
wall-clock interval, resolve `dt` and watts through `resolveTickDt` /
`resolveTickWatts`, and stop once ended. Currently inline in `useRideSession`.

```ts
useRideClock(lastTick: SensorTick | null, active: boolean, onTick: (watts: number, dt: number) => void)
```

`onTick` is held in a ref so a new callback identity does not tear down and
rebuild the interval on every render. `useRideSession` refactors onto it and
keeps passing `hr: 0` in its own action.

### `hooks/useFreshTick.ts` (extracted)

The sample-staleness rule — a trainer that has gone quiet means zero watts, not
the last number it sent — is currently inline in `app/ride.tsx`. Both HUDs need
it. Returns `{ watts, cadence, speedKph, fresh }`.

### `game/intensityColor.ts` (new)

The colour rule as a pure, testable module.

Interpolation is over **hue**, not RGB. Blue to yellow in RGB passes through a
muddy olive-grey at the midpoint, which is exactly where FTP sits. Hue
interpolation runs blue → cyan → green → yellow → orange → red, which is the
ramp intended.

Two segments, so yellow lands exactly on FTP:

| ratio (watts ÷ FTP) | hue | reads as |
| --- | --- | --- |
| ≤ 0.50 | 210° | blue (clamped) |
| 0.50 → 1.00 | 210° → 48° | blue → cyan → green → yellow |
| 1.00 | 48° | yellow, matching `HUD.accent` #F5C518 |
| 1.00 → 1.50 | 48° → 8° | yellow → orange → red |
| ≥ 1.50 | 8° | red (clamped) |

Saturation and lightness are fixed at 90% / 53%, which is what puts 48° on
`HUD.accent` almost exactly. The module converts to hex internally and returns
a hex string, so nothing downstream depends on React Native SVG's `hsl()`
parsing and the output is trivial to assert.

`zoneLabel` moves here from `app/ride.tsx`. Both answer "what does this wattage
mean against FTP", and both want tests.

### `components/ride/PowerRing.tsx` (changed)

The bare `target` prop becomes a discriminated union:

```ts
scale: { kind: 'target'; target: number }
     | { kind: 'intensity'; ftp: number }
```

`target` keeps today's behaviour exactly — arc fills to target, turns orange
past it, `target 250 W` beneath the number.

`intensity` draws the full circle stroked with `intensityColor(watts, ftp)`.
No partial arc, no over-state, and the background track is not drawn since the
full ring covers it. The sublabel slot carries the **zone name**, tinted with
the same colour: it keeps the readout's vertical rhythm intact and gives the
zone a home, since free ride drops the progress block where it currently lives.

At 0 W the ring is a solid blue circle rather than empty — coasting reads as
cold, not off. The `live` prop still renders `--` when the trainer has sent
nothing at all, so a disconnected trainer stays distinguishable from a stopped
rider.

### `app/(tabs)/justRide.tsx` (replaces the stub)

The launcher. Same dark HUD treatment as the ride screen so the transition is
not jarring: the title "Just Ride", a line of copy, the trainer status row, and
a full-width **Start riding** button.

**Start riding** goes through `useStartRideGate` rather than pushing directly,
so a free ride gets the same connect-before-you-ride treatment as every other
ride start: connected riders go straight through, everyone else gets
`ConnectTrainerModal` and is forwarded automatically once the trainer comes up.
The screen renders `<ConnectTrainerModal visible={modalVisible} onCancel={cancel} />`
exactly as Home does.

This supersedes the earlier plan to enable the button with no trainer connected
and let the ride connect underneath. The gate landed after this design was
first written and is now the established path; a second, weaker rule for one
entry point would be worse than the inconsistency it saves.

### `hooks/useStartRideGate.ts` (changed)

`pushRide` currently hardcodes `router.push({ pathname: '/ride', params })`.
It gains a destination so the same gate can front both ride screens:

```ts
requestRide(params: RideNavParams, pathname: string = '/ride')
```

Per call rather than per hook, so Home's one gate instance can serve both its
workout buttons and its Just Ride button. The pending-navigation state widens
from `RideNavParams | null` to `{ pathname, params } | null` so a request that
waits on the connect modal remembers where it was going. Defaulting to `/ride`
leaves Home's existing call sites untouched apart from the one being fixed.

The rest of the hook — the connected fast path, the double-tap debounce, the
`autoConnect` guard, the forward-on-connect effect — is unchanged and applies
to free rides as-is.

### `app/(tabs)/index.tsx` (changed)

The **Just Ride** button calls `requestRide({ id: '2', type: 'featured' })`,
which opens the workout ride screen with featured-ride params. It moves onto a
second gate instance pointed at `/freeRide`. Its `accessibilityLabel` is
already "Free ride", so only the destination is wrong.

### `app/freeRide.tsx` (new)

The HUD. A sibling of `app/ride.tsx`, registered in the root `Stack` in
`app/_layout.tsx`.

| Region | Content |
| --- | --- |
| Header | back chevron · `wattsUp` · status dot + device · title **Just Ride** |
| Banner | `RecordingGapBanner`, when a background gap was detected |
| Tile row | Total time (full width) |
| Tile row | Avg power · Matches |
| Ring | full circle, intensity-coloured, zone name beneath the number |
| Tile row | Cadence · Speed |
| Controls | **Pause / Resume**, full width |
| Footer | End ride |

Absent versus the workout HUD: interval badge, interval-time tile, interval
progress bar, ERG pill, ±5W buttons. The screen never calls `setErgEnabled` or
`setTargetWatts`, and calls `releaseErg` on unmount so a target left holding
from an earlier workout ride cannot persist into a free ride.

Present, and carried over from the workout HUD verbatim — a free ride is just
as long, just as backgrounded, and just as dependent on the JS clock:

- `useRideKeepAwake(!ended && !paused)`
- `useRideBackgroundGapNotice(!ended)`, rendering `RecordingGapBanner`
- `autoConnect` on mount and the `reconnectAttempted` retry on disconnect

A separate screen rather than a `mode` branch inside `ride.tsx`: roughly half
that file's body is interval chrome, and the ERG effects exist only to re-lock
the trainer onto each new interval. Branching all of it would leave one file
doing two jobs.

### Shared extractions

Pulled out of `app/ride.tsx` as the free-ride HUD is built, leaving the workout
HUD functionally identical:

- `components/ride/TrainerStatus.tsx` — status dot, device label, `statusColor`
- `components/ride/MetricTiles.tsx` — the cadence / speed row
- `components/ride/Tile.tsx` — the label / value / sub tile

### `components/ride/ConfirmExit.tsx` (new)

`ExitPrompt` asks "I'm cooked" versus "I have to go", and both answers exist
only to set or clear a crack latch. A free ride has no latch, so it gets a
plain confirm sheet — "End ride?" / **End ride** / "Keep riding" — sharing
`ExitPrompt`'s backdrop and sheet styling.

### `components/ride/FreeRideSummary.tsx` (new)

Shown in place of the HUD once ended, as `RideSummary` is. Kicker "Ride
complete", then Total time · Avg power · Max power · Matches, the paused-time
note, save status with retry, and Done.

No verdict badge, no on-target block, no efforts block, no crack confirmation —
none of them have inputs on a free ride.

The `Stat` component and the stat and footer styles move out of
`RideSummary.tsx` into `components/ride/SummaryStats.tsx` so both summaries
render identical tiles.

## Persistence

### `game/freeRideCommit.ts` (new)

`buildFreeRideCommit(state, { rideId, ftpAtRide, endedAtMs })` returns the same
`RideCommit` shape the workout path produces, so `commitRideOutcome` and
`commitRideRecords` need no changes:

| Field | Value |
| --- | --- |
| `freeRide` | `true` — new field on `RideCommit` |
| `records` | `[]` — no patternKeys exist, so no PR writes |
| `cracked` | `false` |
| `burnAtCrackJ` / `crackAtElapsedSec` | `null` |
| `workoutSignature` | `'free'` — a fixed sentinel; there is no structure to hash |
| `workoutName` | `'Just Ride'` |
| `elapsedSec` | riding seconds from the reducer |
| `endReason` | `'completed'` — a free ride the rider ends is finished, not abandoned |
| `countsAsCompletedRide` | `elapsedSec >= 300` |

`workoutName` and `elapsedSec` both arrived on `RideCommit` after this design
was first written. `workoutName` is what the History list uses as a row's
primary label, so `'Just Ride'` rather than `DEFAULT_WORKOUT_NAME` is what makes
free rides legible there — see below.

`countsAsCompletedRide` changes meaning. Today it is derived from
`endReason === 'completed'` and reads as "reached the end of the plan". It
becomes "counts toward the rider's ride tally", which is the only thing it
drives — the counter bump in `commitRideRecords`. Its doc comment is updated to
say so.

The 300 s threshold is riding time, not wall clock: paused seconds accumulate
separately and do not count toward it.

A free ride calls both `commitRideRecords` and `commitRideOutcome`, exactly as
a workout ride does. The former's record loop no-ops on an empty `records`
array, leaving the counter bump as its only effect.

### Capacity model

`RideOutcome` gains `freeRide?: boolean`, and `estimateCapacity` filters those
out alongside the window cutoff. The field is optional, so existing documents
without it keep counting exactly as they do now.

Free rides can only ever move `lowerJ` and `sampleCount`, since they never
crack. Excluding them entirely is both simplest and correct: a rider who blows
up on a free ride and soft-pedals home would otherwise report a survived burn
they did not survive. Crack detection needs a target to measure shortfall
against, so a free ride cannot tell the difference.

`StoredRideOutcome` carries the flag through to Firestore.

### History and ride detail

Free rides land in the History tab automatically, since it lists every
`rideOutcomes` document. With `workoutName: 'Just Ride'` and
`endReason: 'completed'`, a row reads **Just Ride** over "*date* · Completed" —
correct with no change to `history.tsx`.

`ride-detail.tsx` renders a fixed field list, three entries of which are dead
on a free ride: Cracked (always "No"), Burn at crack and Crack at (always "—").
Workout signature also shows the bare sentinel `free`. Those four fields are
hidden when `freeRide` is set. It is a small change and the alternative is a
detail screen that answers questions the ride could never have been asked.

## Testing

Following the existing `game/__tests__` pattern:

- **`freeRideReducer-test`** — burn accrues through `updateBudget`; paused ticks
  add to `pausedSec` and leave `elapsedSec` and `wattSum` untouched, so the
  average is not diluted; `maxWatts` survives a later easy stretch; ticks after
  `end` are ignored; variable `dt` accumulates proportionally.
- **`intensityColor-test`** — the hue at FTP matches `HUD.accent`; clamps below
  0.5× and above 1.5×; hue decreases monotonically across the range;
  `zoneLabel` boundaries.
- **`freeRideCommit-test`** — `freeRide` set, `records` empty, `cracked` false,
  `workoutName` `'Just Ride'`; `countsAsCompletedRide` false at 299 s and true at
  300 s; paused time excluded from that threshold.
- **`capacity-test`** (additions) — a free-ride outcome raises neither `lowerJ`
  nor `sampleCount`; an outcome with no `freeRide` field still counts.
- **`effortRecords-test`** (additions) — `commitRideOutcome` writes `freeRide`
  through to the document; a free-ride commit bumps the ride counter only past
  the threshold, and never writes an effort record.
- **`useStartRideGate-test`** (additions) — the default destination is still
  `/ride`, and an explicit pathname is pushed instead when given. The existing
  suite covers the gate's behaviour and must stay green.
- **`FreeRideSummary-test`** — alongside the existing `RideSummary-test`.

Neither BLE nor SVG rendering runs under Jest, so the ring and the trainer path
need a manual pass: start from the Just Ride tab with the Kickr connected,
confirm the ring is blue at rest, yellow around FTP and red in a sprint; that
pause holds both the clock and the average; and that a ride over five minutes
bumps the profile ride counter while a shorter one does not.

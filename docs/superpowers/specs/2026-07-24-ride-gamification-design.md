# wattsUp — Ride Gamification Layer (Design)

**Date:** 2026-07-24
**Status:** Design — awaiting user review
**Scope:** Logic / data layer only. No in-ride UI beyond what is needed to exercise the modules; visuals wired in a later pass.

## Goal

Keep the rider engaged through long (1+ hour) structured workouts by turning each ride
into a **stage story** the rider progresses through, layered with two self-referential
game mechanics:

1. **Effort budget ("matches burned")** — an open-ended accumulator of work done above
   threshold. There is no preset capacity: how many matches a rider can burn before cracking is
   *learned* from their own history rather than derived from a formula. The burn total doubles
   as a difficulty rating for the ride and, bracketed against crack events, as a fitness trend
   against their past self.
2. **Effort-structure personal records** — bests keyed by the *structure* of an effort set
   (`1×4min`, `4×2min`, `8×30s`), with average power as the number chased. Because records
   cross workouts, they surface genuine fitness progression over time.

Immersion (stage story) + "beat yourself" (records + budget), per earlier direction. No
social/ghost/live-target-scoring mechanics in this build.

## Non-Goals (this build)

- No Bluetooth / BLE sensor integration. A **simulated feed** drives power; real sensors plug
  into the same seam later.
- No polished in-ride UI. Selectors expose everything a future UI needs; wiring is a later pass.
- No free-ride ("Just Ride") gamification. Covered structured (Built) rides only; Just Ride
  stays a stub for now.
- No live ghost rider, no live target-adherence score.

## Architecture

**Architecture A — pure reducer + selectors.** A single deterministic `rideReducer(state, tick)`
folds a stream of power samples into ride state. Everything the UI reads later is a pure
selector over that state. Story generation and record persistence are separate boundary modules.
The simulated feed and (later) real BLE are interchangeable tick producers.

```
/game
  types.ts            # domain types
  storySignature.ts   # stable hash of interval structure + seeded RNG
  storyGenerator.ts   # generateStage() — procedural, offline, deterministic
  storyEmbellish.ts   # embellishStage() — optional async LLM garnish (isolated boundary)
  effortSets.ts       # detectEffortSets() — group consecutive equal-duration efforts
  effortBudget.ts     # updateBudget() — open-ended match-burn accumulator
  crackDetector.ts    # sustained-shortfall detection → cracked label
  capacity.ts         # estimateCapacity() — learned bracket from ride history
  rideReducer.ts      # initRideState() + rideReducer(state, action)
  selectors.ts        # pure selectors for the future UI
  simulatedFeed.ts    # (stage, onTick) => stop — dev/test power producer
  __tests__/          # unit tests per module

/services
  effortRecords.ts    # Firestore persistence for effort-structure PRs
```

The `RideInterval` shape already defined in `app/(tabs)/build.tsx`
(`{ id, duration, powerValue, powerType: "watts"|"percent", targetRpm? }`) is the generator's
input. That interface should be lifted into `game/types.ts` (or a shared location) so both the
Build screen and the game layer import one definition.

## Domain Types (`game/types.ts`)

```ts
type LandmarkArchetype =
  | "warmup" | "climb" | "sprint" | "tempo" | "recovery" | "cooldown";

interface Landmark {
  index: number;            // position in the stage
  name: string;             // "The Village Roll-out", "Switchback 3"
  archetype: LandmarkArchetype;
  durationSec: number;
  targetWatts: number;      // resolved from watts or %FTP at generation time
  isWork: boolean;          // true for climb/sprint/tempo; false for warmup/recovery/cooldown
  flavor?: string;          // optional LLM embellishment
}

interface Stage {
  workoutSignature: string; // stable hash of interval structure (see storySignature)
  theme: string;            // "Alpine Col", "Coastal Sprint Circuit"
  landmarks: Landmark[];
  totalDurationSec: number;
}

interface EffortSet {
  patternKey: string;       // "4x120" — reps × bucketed duration in seconds
  reps: number;
  durationSec: number;      // bucketed rep duration
  landmarkIndices: number[];// the work landmarks this set spans
  archetype: LandmarkArchetype; // metadata only, NOT part of patternKey
}
```

## Story Generator — Hybrid (`storyGenerator.ts`, `storyEmbellish.ts`, `storySignature.ts`)

- **`storySignature(intervals): string`** — deterministic hash over the ordered
  `(bucketedDuration, resolvedTargetWatts, powerType)` tuples. Same structure → same signature.
  The signature also seeds a small deterministic RNG (e.g. mulberry32) so name/theme selection
  is reproducible: **the same workout always produces the same story.**

- **`generateStage(intervals, ftp): Stage`** — procedural, offline, pure:
  1. Resolve each interval's `targetWatts` (`percent` → `powerValue/100 * ftp`).
  2. Classify archetype from intensity (`targetWatts/ftp`) and duration
     (e.g. ≥120% short → `sprint`; 90–120% sustained → `climb`; 75–90% → `tempo`;
     <60% → `recovery`; leading low block → `warmup`; trailing low block → `cooldown`).
  3. Pick a `theme` from a curated pool via the seeded RNG.
  4. Assign each landmark a `name` from archetype-specific pools via the seeded RNG.

- **`embellishStage(stage): Promise<Stage>`** — optional async LLM pass filling `flavor`.
  Fully isolated: wrapped so timeout/offline/error returns the input stage unchanged. The only
  network-touching code in `/game`. Never on the critical path — the ride is fully playable
  without it. (Uses the latest Claude model per repo conventions; keyed via existing config.)

## Effort Sets (`effortSets.ts`)

**`detectEffortSets(landmarks): EffortSet[]`** — walks the stage and groups **maximal runs of
consecutive work landmarks (`isWork`) sharing the same bucketed duration**, where the runs may
be separated by `recovery` landmarks (the rest between reps). Each run becomes one `EffortSet`:

- A lone 4-min work effort → `{ patternKey: "1x240", reps: 1, durationSec: 240 }`.
- Four 2-min efforts separated by recoveries → `{ patternKey: "4x120", reps: 4, durationSec: 120 }`.

**Duration bucketing:** snap each rep duration to the nearest standard training duration
(`{15,30,45,60,90,120,180,240,300,480,600,1200}` sec) within a tolerance (default ±10%);
outside tolerance, bucket to the raw seconds. Bucketing keeps `4:00` and `4:03` the same effort.
Constants are exported and tunable. **Design decision:** `archetype` is stored on the set as
metadata but is **not** part of `patternKey`, so "best 4×2min" stays unified rather than
fragmenting into climb-vs-sprint variants. *(Flagged for user veto.)*

## Effort Budget Engine (`effortBudget.ts`)

An **open-ended** accumulator of work above threshold. There is no preset capacity and no
"remaining" number — the engine counts only what the rider has spent. How much they *can* spend
is learned from history (see Learned Capacity below), never derived from a formula.

```ts
interface EffortBudgetConfig {
  thresholdWatts: number;   // = FTP in effect at ride time (stored on the ride record)
  regenFactor: number;      // 0..1 scaling of below-threshold recovery
  joulesPerMatch: number;   // display unit: burnedJ / joulesPerMatch => integer "matches"
}
interface EffortBudgetState {
  burnedJ: number;          // running total, floored at 0, no ceiling
  peakBurnedJ: number;      // high-water mark (regen can pull burnedJ back down)
}

updateBudget(state, watts, dtSec, config): EffortBudgetState
```

- Above threshold: `burnedJ += (watts - threshold) * dt` (burn ∝ how far over).
- Below threshold: `burnedJ -= (threshold - watts) * dt * regenFactor`, floored at 0.
- `peakBurnedJ` tracks the maximum `burnedJ` reached, so a rider who digs deep and then recovers
  still has the depth of that effort on record.
- **No capacity clamp and no `cracked` flag — cracking is no longer this module's concern.**

`joulesPerMatch` defaults to a value scaled off FTP so "matches" reads as a human-friendly
integer (a hard 4-min effort should cost a handful of matches, not 40 000 of anything).

Pure function — tested with scripted `(watts, dt)` arrays asserting burn, regen, the zero floor,
and peak tracking.

## Crack Detection & Ride Outcome (`crackDetector.ts`)

Cracking is a **workout-failure label**, detected independently of the burn counter.

```ts
interface CrackConfig {
  shortfallPct: number;   // default 0.10 — more than 10% under target counts as shortfall
  sustainedSec: number;   // default 30 — consecutive seconds required to latch
}
```

- **Automatic:** during `isWork` landmarks only, if `watts < targetWatts * (1 - shortfallPct)`
  continuously for `sustainedSec`, the ride latches as `cracked`. Warmup, recovery, and cooldown
  landmarks are never evaluated. The latch holds for the rest of the *ride* — a rider who blows
  up and then rallies still cracked. Only the rider can clear it, and only once the ride has
  ended (via an "I have to go" exit or the post-ride confirmation below).
- **Explicit early exit:** a rider ending before the stage completes picks a reason, and **that
  reason is authoritative**:
  - **"I'm cooked"** → `cracked`.
  - **"I have to go"** → **not** cracked, no penalty — and this **clears any latch the detector
    already set**.
- **The rider's stated reason outranks the detector.** Soft-pedalling through a two-minute
  conversation before deciding to head home is, to the detector, indistinguishable from blowing
  up. wattsUp is meant to be encouraging, so ambiguous cases resolve in the rider's favour. A
  rider who misreports distorts only their own capacity estimate — a cost they alone bear, and a
  poor reason to call an honest rider a failure.

The division of labour that falls out:

| Ride ended by | `cracked` determined by |
|---|---|
| Finishing the stage | The detector, **subject to post-ride confirmation** — a rider who quietly soft-pedals the last two intervals to the finish is still caught, but gets the final word on it. |
| Exiting early | The rider's stated reason alone. |

Two mechanisms keep an honest rider from being mislabeled on a ride they *did* finish — the case
an exit prompt never reaches:

- **Pause** (`pause` / `resume` actions). While paused, ticks accumulate `pausedSec` and nothing
  else: no elapsed time, no landmark progress, no burn or regen, and the detector does not run.
  `shortfallSec` resets to 0 on resume, so a dip from before the break cannot carry across it.
  This is the root-cause fix for conversations, mechanicals, and bottle refills.
- **Post-ride confirmation** (`reclassify` action). Offered *only* when a detector latch fired on
  a ride the rider finished — never after a clean ride, and never after an early exit where they
  already gave a reason. The prompt names the moment (`crackAtElapsedSec`, e.g. "you dropped off
  target at 24:00 — blow up, or a break?") and lets them reclassify.

Pause is the clean path; the confirmation is the safety net for the ride where they forgot to
reach for it.

Outcome is therefore **two independent fields, not one enum** — which is what correctly handles
the rider who blows up mid-workout and still limps to the finish:

```ts
cracked: boolean;                    // latched by the detector or an "I'm cooked" exit;
                                     // clearable by the rider once the ride has ended
burnAtCrackJ: number | null;         // burnedJ at the moment it latched
crackAtElapsedSec: number | null;    // when it latched, for the post-ride prompt
endReason: "completed" | "abandoned";
```

## Learned Capacity (`capacity.ts`)

Every ride emits one labeled data point, and the rider's true capacity is **bracketed** between
two of them:

- **Lower bound — "survived burn":** `max(totalBurnJ)` across rides where `cracked === false`.
  This deliberately **includes `abandoned` rides**: a rider who burned 300 matches and left for
  a school pickup still demonstrated they could survive 300 matches. Leaving early costs them a
  workout completion, not evidence.
- **Upper bound — "crack burn":** `min(burnAtCrackJ)` across rides where `cracked === true`.

```ts
estimateCapacity(rideOutcomes, opts): {
  lowerJ: number | null;    // null until any non-cracked ride exists in the window
  upperJ: number | null;    // null at cold start — no cracked ride yet
  inverted: boolean;        // lowerJ > upperJ; expected, see below
  sampleCount: number;
}
```

Computed over a **rolling window (default 90 days)** rather than all-time, for two reasons: one
bad day (illness, heat, no sleep) shouldn't permanently depress the upper bound, and the window
stops the bracket mixing rides recorded against materially different FTPs. The bracket rising
across successive windows is the fitness trend the rider actually reads.

**Cold start.** Until the rider has at least one `cracked` ride inside the window there is no
upper bound. Surface the lower bound alone — "most you've handled: 42 matches" — and show no
bracket at all. Inventing a ceiling from an FTP formula would undo the entire point of this
model.

**Inverted brackets are expected, not a bug.** Because an "I have to go" exit is taken at the
rider's word, the lower bound can legitimately exceed the upper bound (a rider who genuinely
cracked, reported otherwise, and banked the burn as survived). `estimateCapacity` returns the
bracket as-is with `inverted: true` rather than clamping or discarding data; callers fall back
to showing the lower bound alone, exactly as in the cold-start case.

## Ride Reducer (`rideReducer.ts`) & Selectors (`selectors.ts`)

```ts
interface LandmarkAccumulator {
  wattSum: number; sampleCount: number; maxWatts: number; timeInZoneSec: number; elapsedSec: number;
}
interface SetAccumulator { wattSum: number; sampleCount: number; completedReps: number; }
interface EffortSetResult { patternKey: string; avgWatts: number; isNewPR: boolean; }

interface RideState {
  stage: Stage;
  effortSets: EffortSet[];
  loadedPRs: Record<string, number>;   // patternKey -> bestAvgWatts, seeded before ride
  elapsedSec: number;
  currentLandmarkIndex: number;
  landmarkProgressSec: number;
  perLandmark: LandmarkAccumulator[];
  perSet: SetAccumulator[];
  setResults: EffortSetResult[];        // finalized as each set completes
  effort: EffortBudgetState;
  shortfallSec: number;                 // consecutive under-target seconds, resets on recovery
  paused: boolean;
  pausedSec: number;                    // total time spent paused
  cracked: boolean;
  burnAtCrackJ: number | null;
  crackAtElapsedSec: number | null;     // when the latch fired, for the post-ride prompt
  status: "active" | "ended";
  endReason: "completed" | "abandoned" | null;
}

initRideState(stage, config, loadedPRs): RideState
rideReducer(state, action): RideState
```

The reducer is **action-based**, since ending a ride early is now a first-class event rather
than something inferred from the tick stream:

```ts
type RideAction =
  | { type: "tick"; watts: number; hr: number; dt: number }
  | { type: "pause" }
  | { type: "resume" }                                  // also resets shortfallSec
  | { type: "end"; reason: "abandoned" | "cracked" }    // rider-supplied exit reason
  | { type: "reclassify"; cracked: boolean };           // post-ride only
```

On `tick`: if `paused`, add `dt` to `pausedSec` and return — nothing else advances. Otherwise:
1. Advance `elapsedSec` and `landmarkProgressSec`.
2. Accumulate into the current landmark (watt sum, max, time-in-zone) and, if that landmark
   belongs to an effort set, into that set's accumulator.
3. Call `updateBudget`.
4. If the current landmark `isWork`, update `shortfallSec`; on crossing `sustainedSec`, latch
   `cracked = true` and record `burnAtCrackJ` and `crackAtElapsedSec` (only the first latch
   writes).
5. On landmark completion (`landmarkProgressSec >= durationSec`): advance the index, reset
   `shortfallSec`; if this was a set's final rep, finalize an `EffortSetResult` (avg watts
   across the set's work intervals) and flag `isNewPR` against `loadedPRs[patternKey]`.
6. After the last landmark: `status = "ended"`, `endReason = "completed"`.

On `end`: set `status = "ended"` and `endReason = "abandoned"`, then set `cracked` **from the
supplied reason** — `"cracked"` latches it (recording `burnAtCrackJ` if not already set), and
`"abandoned"` **clears** both `cracked` and `burnAtCrackJ`. The rider's reason is the final word
on an early exit.

Note that **both** exit reasons produce `endReason = "abandoned"` — that field means only "did
not finish the stage." The `cracked` flag is what separates them, and the two are read together:
`cracked === false && endReason === "abandoned"` is the unpenalized "I have to go" case, which
still contributes a survived-burn lower bound.

On `reclassify` (rejected unless `status === "ended"`): set `cracked` to the rider's answer,
clearing `burnAtCrackJ` and `crackAtElapsedSec` when set to `false`. Persistence runs **after**
any reclassification, so a corrected label is what reaches the capacity model.

Effort-set PRs fall out correctly for early exits with no extra handling: sets are only
finalized when their last rep completes, so a set cut short by an exit simply never produces a
result, while sets finished before the exit still count.

Pure selectors for the future UI: `selectCurrentLandmark`, `selectStoryProgressPct`,
`selectMatchesBurned`, `selectCapacityBracket`, `selectCracked`, `selectPaused`,
`selectNeedsCrackConfirmation`, `selectSetResults`, `selectNewPRs`.

## Record Persistence (`services/effortRecords.ts`)

Follows the existing Firestore convention (`users/{uid}`, `merge`).

- Collection: `users/{uid}/effortRecords/{patternKey}` →
  `{ patternKey, bestAvgWatts, achievedAt, rideId }`.
- **`loadEffortPRs(patternKeys: string[]): Promise<Record<string, number>>`** — called before the
  ride to seed the reducer so PRs can flag live.
- **`commitRideRecords(rideState): Promise<CommitSummary>`** — after the ride, diff each
  `EffortSetResult` against its stored record, write improvements (`achievedAt` =
  `serverTimestamp()`), and increment the profile `rides` counter. Returns which patterns were
  newly set for post-ride display.

Ride outcomes are stored separately, since they feed the capacity model rather than the PR model:

- Collection: `users/{uid}/rideOutcomes/{rideId}` →
  `{ rideId, workoutSignature, endedAt, ftpAtRide, totalBurnJ, peakBurnJ, cracked,
     burnAtCrackJ, crackAtElapsedSec, pausedSec, endReason }`.
- `ftpAtRide` is stored explicitly so a burn total is always interpretable against the threshold
  it was measured with — this is what makes the "absolute joules" choice safe over months.
- **`loadRecentOutcomes(windowDays): Promise<RideOutcome[]>`** — feeds `estimateCapacity`.
- **`commitRideOutcome(rideState): Promise<void>`** — writes one outcome doc per ride, including
  `abandoned` ones (they carry a valid survived-burn lower bound).

Only `endReason === "completed"` increments the profile `rides` counter; `abandoned` rides are
recorded but not counted as completed workouts.

## Simulated Feed (`simulatedFeed.ts`)

`simulateRide(stage, onTick, opts?): stop` — emits `{ watts, hr, dt }` ticks (default 1 Hz)
trending toward the current landmark's `targetWatts` with configurable noise/compliance. Drives
the reducer for dev play and serves as a deterministic test-fixture generator (seedable). Real
BLE later implements the same `(onTick) => stop` seam.

## Testing Strategy

Pure units, no device needed:

- **storySignature** — determinism (same intervals → same signature/story; reordering changes it).
- **storyGenerator** — archetype classification boundaries; %FTP resolution; reproducible
  names/theme under a fixed seed.
- **effortSets** — grouping of consecutive equal-duration efforts; recovery-as-separator;
  duration bucketing and tolerance; `patternKey` formatting.
- **effortBudget** — burn above threshold, regen below, floor at zero, peak high-water tracking.
- **crackDetector** — latches only after `sustainedSec` *consecutive* under-target seconds;
  resets on recovery; ignores non-work landmarks; stays latched after a rally; never advances
  while paused.
- **capacity** — bracket from mixed outcomes; `abandoned` rides raise the lower bound;
  `cracked` rides set the upper bound; rides outside the window are excluded.
- **rideReducer** — scripted tick arrays → correct landmark finalization, set avg-power, live PR
  flagging, completion; a full simulated stage end-to-end. Plus the outcome matrix explicitly:
  clean completion; soft-pedal to the finish (→ `cracked` by detector); crack-then-rally-to-
  finish (→ stays `cracked`); `"I have to go"` exit with no prior shortfall (→ not cracked);
  `"I have to go"` exit *after* a shortfall latched (→ latch **cleared**, not cracked);
  `"I'm cooked"` exit with no prior shortfall (→ `cracked`).
- **rideReducer, pause & reclassify** — a long zero-watt pause mid-work-interval advances only
  `pausedSec` and never latches (the conversation case); `shortfallSec` resets across a
  pause/resume so a pre-break dip cannot carry over; `reclassify` on an ended ride clears the
  latch and its metadata; `reclassify` is rejected while `status === "active"`;
  `selectNeedsCrackConfirmation` is true only for a detector latch on a `completed` ride and
  false after a clean ride or an early exit.
- **effortRecords** — against a mocked Firestore: PR diff writes only improvements; outcome doc
  written for abandoned rides; `rides` increments only on `completed`.

## Open Decisions Flagged for Review

- **Archetype excluded from `patternKey`** (best 4×2min is unified across climb/sprint). Change
  to include archetype if per-type records are wanted instead.
- **Shortfall defaults (10% / 30s) are guesses** and should be tuned against real rides. They
  are exported constants for exactly that reason.

## Build Sequence (for the implementation plan)

1. `types.ts` (+ lift `RideInterval` into shared types).
2. `storySignature.ts` → `storyGenerator.ts` (+ tests).
3. `effortSets.ts` (+ tests).
4. `effortBudget.ts` (+ tests).
5. `crackDetector.ts` (+ tests).
6. `rideReducer.ts` + `selectors.ts` (+ tests, incl. the outcome matrix).
7. `capacity.ts` (+ tests).
8. `services/effortRecords.ts` — PRs + ride outcomes (+ mocked-Firestore tests).
9. `simulatedFeed.ts` + a thin dev hook wiring the reducer to `ride.tsx` to prove the seam.
10. `storyEmbellish.ts` (optional LLM garnish) last — off the critical path.

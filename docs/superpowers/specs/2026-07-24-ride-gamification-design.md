# wattsUp — Ride Gamification Layer (Design)

**Date:** 2026-07-24
**Status:** Design — awaiting user review
**Scope:** Logic / data layer only. No in-ride UI beyond what is needed to exercise the modules; visuals wired in a later pass.

## Goal

Keep the rider engaged through long (1+ hour) structured workouts by turning each ride
into a **stage story** the rider progresses through, layered with two self-referential
game mechanics:

1. **Effort budget ("matches")** — a depleting, pacing-focused resource that makes each
   individual ride a decision-making game: spend matches to chase records, but blow through
   them early and you risk cracking before the stage ends.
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
  effortBudget.ts     # updateBudget() — simplified W′-balance analogue
  rideReducer.ts      # initRideState() + rideReducer(state, tick)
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

A simplified, tunable analogue of the sports-science **W′ balance** model, parameterized off FTP.

```ts
interface EffortBudgetConfig {
  thresholdWatts: number;   // default = ftp
  capacityJ: number;        // "match book" size, default derived from ftp (tunable)
  regenFactor: number;      // 0..1 scaling of below-threshold recovery
}
interface EffortBudgetState {
  remainingJ: number;       // current matches, in joules
  capacityJ: number;
  cracked: boolean;         // true once remainingJ hits 0 this ride
}

updateBudget(state, watts, dtSec, config): EffortBudgetState
```

- Above threshold: `remainingJ -= (watts - threshold) * dt` (burn ∝ how far over).
- Below threshold: `remainingJ += (threshold - watts) * dt * regenFactor`, capped at `capacityJ`.
- Clamp `remainingJ` to `[0, capacityJ]`; set `cracked = true` the first time it reaches 0.
  `cracked` is a persistent signal for the ride, independent of records (records are just best
  avg power; cracking is a separate pacing outcome the UI can surface).

Pure function — tested with scripted `(watts, dt)` arrays asserting burn, regen, cap, and crack.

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
  status: "active" | "completed";
}

initRideState(stage, config, loadedPRs): RideState
rideReducer(state, tick /* {watts, hr, dt} */): RideState
```

Per tick, the reducer:
1. Advances `elapsedSec` and `landmarkProgressSec`.
2. Accumulates into the current landmark (watt sum, max, time-in-zone) and, if the landmark
   belongs to an effort set, into that set's accumulator.
3. Calls `updateBudget`.
4. On landmark completion (`landmarkProgressSec >= durationSec`): advances the index; if this
   was a set's final rep, finalizes an `EffortSetResult` (avg watts across the set's work
   intervals) and flags `isNewPR` against `loadedPRs[patternKey]`.
5. Sets `status = "completed"` after the last landmark.

Pure selectors for the future UI: `selectCurrentLandmark`, `selectStoryProgressPct`,
`selectEffortPct`, `selectCracked`, `selectSetResults`, `selectNewPRs`.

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
- **effortBudget** — burn above threshold, regen below, cap at capacity, crack at zero.
- **rideReducer** — scripted tick arrays → correct landmark finalization, set avg-power, live PR
  flagging, completion; a full simulated stage end-to-end.
- **effortRecords** — against a mocked Firestore: PR diff writes only improvements; `rides`
  increments.

## Open Decision Flagged for Review

- **Archetype excluded from `patternKey`** (best 4×2min is unified across climb/sprint). Change
  to include archetype if per-type records are wanted instead.

## Build Sequence (for the implementation plan)

1. `types.ts` (+ lift `RideInterval` into shared types).
2. `storySignature.ts` → `storyGenerator.ts` (+ tests).
3. `effortSets.ts` (+ tests).
4. `effortBudget.ts` (+ tests).
5. `rideReducer.ts` + `selectors.ts` (+ tests).
6. `services/effortRecords.ts` (+ mocked-Firestore tests).
7. `simulatedFeed.ts` + a thin dev hook wiring the reducer to `ride.tsx` to prove the seam.
8. `storyEmbellish.ts` (optional LLM garnish) last — off the critical path.

# Roguelike Run Implementation Plan

> **For agentic workers:** every task is test-first. Use the `mattpocock-skills:tdd` skill or
> the `tdd-implementer` agent, one task at a time and in order. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Spec:** [`docs/superpowers/specs/2026-10-27-roguelike-run-design.md`](../specs/2026-10-27-roguelike-run-design.md)

**Goal:** A fifth ride mode. Six 3–5 minute rooms, plus one 20 s sprint, make up a ~30-minute
main run. A 90 s draft window between rooms offers three cards, which stack into
points × mult. After the finish the run continues into endless, where intensity rises 4% per
room and the first crack ends it.

**Architecture:** the run logic is pure and lives in `game/`, split into four modules:

- `runFormat` — the room sequence and intensity.
- `runRooms` — per-room trainer command, crack floor and point accrual.
- `runCards` — the card pool, the offer draw and card effects.
- `runReducer` — the fold.

`runCommit` builds the payload. `useRunSession` binds the reducer to the ride clock and the
recorder. `app/runRide.tsx` writes the reducer's trainer command and commits on exit. One
`services/ble/` change closes the sim→ERG handoff gap.

**Tech stack:** TypeScript, Expo / React Native, expo-router, Jest (`jest-expo`),
`@testing-library/react-native`.

## Global Constants

Copy these values verbatim. Every value is a tuning guess from the spec, exported so tests
pin it.

| Constant | Value | Home |
|---|---|---|
| `WARMUP_SEC` | `180` | `game/runFormat.ts` |
| `DRAFT_WINDOW_SEC` | `90` | `game/runFormat.ts` |
| `DRAFT_SKIP_LEAD_SEC` | `5` | `game/runFormat.ts` |
| `MAIN_ROOM_COUNT` | `6` | `game/runFormat.ts` |
| `ENDLESS_INTENSITY_STEP` | `0.04` | `game/runFormat.ts` |
| `COOLDOWN_GRADE_PCT` | `0` | `game/runFormat.ts` |
| `HOLD_SEC` | `240` | `game/runRooms.ts` |
| `HOLD_GRADE_PCT` | `2` | `game/runRooms.ts` |
| `HOLD_BAND_PCT` | `[0.88, 0.94]` | `game/runRooms.ts` |
| `CLIMB_SEC` | `240` | `game/runRooms.ts` |
| `CLIMB_GRADE_PCT` | `5` | `game/runRooms.ts` |
| `CLIMB_PAR_PCT` | `0.90` | `game/runRooms.ts` |
| `CLIMB_FLOOR_PCT` | `0.85` | `game/runRooms.ts` |
| `SPRINT_SEC` | `20` | `game/runRooms.ts` |
| `SPRINT_GRADE_PCT` | `1` | `game/runRooms.ts` |
| `SPRINT_PEAK_WINDOW_SEC` | `5` | `game/runRooms.ts` |
| `GRIND_SEC` | `180` | `game/runRooms.ts` |
| `GRIND_PCT` | `1.00` | `game/runRooms.ts` |
| `RAMP_START_PCT` | `0.90` | `game/runRooms.ts` |
| `RAMP_STEP_PCT` | `0.05` | `game/runRooms.ts` |
| `RAMP_CAP_PCT` | `1.20` | `game/runRooms.ts` |
| `RAMP_STEP_SEC` | `30` | `game/runRooms.ts` |
| `RAMP_POINTS_PER_STEP` | `30` | `game/runRooms.ts` |
| `ERG_SETTLE_SEC` | `3` | `game/runRooms.ts` |
| `DEV_TIME_WARPS` | `[1, 10, 30]` | `game/runDev.ts` |
| `DEV_START_ROOMS` | `[1, 6, 7, 13]` | `game/runDev.ts` |
| `DEV_MAX_STEP_SEC` | `1` | `game/runDev.ts` |

Derived values that tests should assert:

- The ramp has 7 steps (0.90 → 1.20 in steps of 0.05), so it lasts `7 × 30 = 210 s`.
- Main-run riding time, assuming every room is cleared:
  `180 + 4×(Hold/Climb/Grind, which average ~220) + 20 + 210 + 5×90` falls between 27 and
  31 minutes.

## Project rules that apply throughout

- `game/` is pure: no React, no I/O, no `Date.now()`, no `Math.random()`. The seed arrives
  as a parameter.
- Tests are colocated as `__tests__/<name>.test.ts(x)`. Build fixtures with
  `game/testing/helpers.ts` and add run factories there (Task 4).
- Run `npm test` and `npm run typecheck` before every commit. Use conventional commits, one
  logical change each.
- Pin constants in tests. For example, assert Hold points against `HOLD_BAND_PCT`, not only
  against a literal.

**Before starting:** `package-lock.json` has an unrelated uncommitted change. Leave it out of
every commit in this plan.

## Assumptions this plan makes (the spec left them open)

1. **Randomness is stateless.** `mulberry32` returns a closure, which cannot live in reducer
   state. Each decision gets its own generator:
   - room blocks: `mulberry32(mixSeed(seed, "block", blockIndex))`
   - card offers: `mulberry32(mixSeed(seed, "offer", draftIndex))`

   `mixSeed` is `seedFromSignature(hashString(...))`, built from `storySignature.ts`.
2. **Glass Legs stacks multiplicatively on the crack timer.** With n copies,
   `sustainedSec = DEFAULT_CRACK_CONFIG.sustainedSec / 2^n`. There is no floor; that is the
   gamble.
3. **Pyro's "matches burned this run"** is `toMatches(budget.peakBurnedJ)`.
4. **Snowball counts rooms cleared before the room being scored**, not including it.
5. **The cooldown is rider-length.** When the run ends (an endless crack or an End tap) the
   phase becomes `cooldown` at 0% grade and the results show. A **Done** tap ends the ride
   and commits. Cooldown time counts toward `elapsedSec`.
6. **Commit fields:**
   - `endReason` is `"completed"` if the finish was reached, otherwise `"abandoned"`.
   - No crack or capacity data (spec, Cracks). The commit sets `cracked: false`,
     `burnAtCrackJ: null` and `crackAtElapsedSec: null`, plus `freeRide: true` so
     `estimateCapacity` skips it, following `buildCourseCommit` and `buildRaceCommit`.
   - `countsAsCompletedRide` follows `raceCommit`: completed and at least 300 s.
7. **Pause** mirrors `raceReducer`. Ticks while paused add to `pausedSec` and change nothing
   else.
8. **Ride detail and history** show a run as a generic ride named "Run". A run results
   panel in ride detail is out of scope (follow-up).

---

### Task 1: Entering ERG clears desired simulation

This closes the handoff gap from the spec. `MockTrainerDevice.setErgEnabled(true)` already
clears sim; `TrainerDevice` must match.

**Files:**
- Modify: `services/ble/TrainerDevice.ts` (`setErgEnabled`)
- Test: `services/ble/__tests__/TrainerDevice.test.ts`

**Behaviour:**
- `setErgEnabled(true)` sets desired sim to `null` with `setDesired(this.sim, null)` before
  it writes the target power.
- It rejects outstanding sim waiters with `SupersededError`.
- After the ERG write lands, it clears `applied` the way `releaseSim` does (`simOnDisconnect`).
  It does **not** send `stopControl`, because that would drop the control ERG just took.

**Tests (follow the file's existing fakes for the BLE device and indications):**
- [ ] With sim desired at 5% and applied, `setErgEnabled(true)` then a simulated disconnect
      and reconnect writes **no** `0x11` on reconnect.
- [ ] A pending `setSimGrade` Promise rejects with `SupersededError` when ERG is enabled.
- [ ] `setErgEnabled(true)` sends no `stopControl` (`0x01`). The only procedures are
      `requestControl` (if needed) and `setTargetPower`.
- [ ] Regression: `setDesiredSim` after ERG still disables ERG first (existing behaviour).

**Commit:** `fix(ble): clear desired simulation when entering ERG`

Note in the commit body that this is **unverified on hardware** (per `services/ble/CLAUDE.md`).

---

### Task 2: Run types

**Files:**
- Modify: `utilities/types.ts`. Add a `// Roguelike run` section next to the race types.
- Modify: `game/types.ts`. Add the room and card internals.

**Interfaces.** Screens read these, so they go in `utilities/types.ts`:

```ts
export type RunRoomKind = "hold" | "climb" | "sprint" | "grind" | "ramp";
export type RunCardId =
  | "metronome" | "mountainGoat" | "kick" | "snowball" | "pyro" | "steady"
  | "secondWind" | "tailwind" | "deepBreath" | "allIn" | "glassLegs";

export type TrainerCommand =
  | { mode: "sim"; gradePct: number }
  | { mode: "erg"; watts: number };

export interface RunRoomResult {
  index: number;            // 1-based
  kind: RunRoomKind;
  intensity: number;
  basePoints: number;
  score: number;            // after cards
  cleared: boolean;
  shortfallSec: number;
}

export type RunPhase =
  | { kind: "warmup"; elapsedSec: number }
  | { kind: "room"; index: number; roomKind: RunRoomKind; elapsedSec: number;
      basePoints: number; shortfallSec: number; shortfallTotalSec: number;
      speedMps: number; recent: { watts: number; dtSec: number }[];
      allIn: boolean; tailwind: boolean }
  | { kind: "draft"; nextIndex: number; offer: RunCardId[]; picked: RunCardId | null;
      remainingSec: number }
  | { kind: "cooldown" };

export interface RunState {
  seed: number;
  ftp: number;
  massKg: number;
  status: "running" | "ended";
  paused: boolean;
  phase: RunPhase;
  elapsedSec: number;
  pausedSec: number;
  budget: EffortBudgetState;
  cards: { id: RunCardId; consumed: boolean }[];
  /** One-shots picked in the current draft, applied to the next room or window. */
  pending: { tailwind: boolean; allIn: boolean; deepBreath: boolean };
  rooms: RunRoomResult[];
  score: number;
  /** Score when R6 ended; null until then. */
  scoreAtFinish: number | null;
  endCause: "endless-crack" | "rider-ended" | null;
}

export type RunAction =
  | { type: "tick"; watts: number; dtSec: number }
  | { type: "pick"; card: RunCardId }
  | { type: "ready" }
  | { type: "end" }    // rider taps End → cooldown
  | { type: "done" }   // rider taps Done in cooldown → status ended
  | { type: "pause" }
  | { type: "resume" };

export interface RunResult {
  seed: number;
  score: number;
  scoreAtFinish: number | null;
  roomsRidden: number;
  roomsCleared: number;
  endCause: "endless-crack" | "rider-ended";
  cards: RunCardId[];
  rooms: RunRoomResult[];
}
```

- `RideCommit` gains `runResult?: RunResult`.
- `StoredRideOutcome` gets the same field if it mirrors `raceResult`. Check its definition.

**Tests:** none; this is types only. `npm run typecheck` must pass.

**Commit:** `feat(run): add roguelike run types`

---

### Task 3: `runFormat` — sequence, intensity, seeds

**Files:**
- Create: `game/runFormat.ts`
- Test: `game/__tests__/runFormat.test.ts`

**Interfaces:**

```ts
export function mixSeed(seed: number, salt: string, index: number): number;
/** Rooms for block b (0-based): six kinds, last is "ramp". */
export function roomBlock(seed: number, blockIndex: number): RunRoomKind[];
/** 1-based room index → kind. */
export function roomKindAt(seed: number, roomIndex: number): RunRoomKind;
/** 1.00 for rooms 1–MAIN_ROOM_COUNT; then 1 + ENDLESS_INTENSITY_STEP × (index − MAIN_ROOM_COUNT). */
export function roomIntensity(roomIndex: number): number;
export function isEndless(roomIndex: number): boolean;
```

**Tests:**
- [ ] `roomBlock`: positions 1–5 contain hold, climb, sprint and grind each at least once,
      plus exactly one extra drawn from {hold, climb, grind}. Position 6 is `"ramp"`.
- [ ] No kind appears twice in a row, including across the block boundary (position 6 of
      block b, then position 1 of block b+1). Check 200 seeds.
- [ ] Deterministic: same seed, same block. Different seeds produce different blocks for at
      least one of 20 seeds.
- [ ] `roomIntensity(6) === 1`, `roomIntensity(7) === 1 + ENDLESS_INTENSITY_STEP`, and
      `roomIntensity(12) === 1 + 6 × ENDLESS_INTENSITY_STEP`.
- [ ] `isEndless(6) === false` and `isEndless(7) === true`.

**Commit:** `feat(run): seeded room sequence and endless intensity`

---

### Task 4: `runRooms` — commands, crack floors, point accrual

**Files:**
- Create: `game/runRooms.ts`
- Modify: `game/coursePhysics.ts`. Add `steadySpeedMps(watts, gradePct, massKg)`, found by
  bisection on the force balance `advanceVirtualSpeed` uses. Test it in
  `game/__tests__/coursePhysics.test.ts`.
- Modify: `game/testing/helpers.ts`. Add `makeRunState(overrides)` and
  `rideRun(state, watts, seconds)`, mirroring `ride()`.
- Test: `game/__tests__/runRooms.test.ts`

**Interfaces:**

```ts
export interface RoomContext { ftp: number; massKg: number; intensity: number;
  tailwind: boolean; allIn: boolean }
export function roomDurationSec(kind: RunRoomKind): number;           // ramp = 7 × RAMP_STEP_SEC
export function roomCommand(kind: RunRoomKind, elapsedSec: number, ctx: RoomContext): TrainerCommand;
/** Watts the shared crack detector measures against; null = no crack check. */
export function crackFloorWatts(kind: RunRoomKind, elapsedSec: number, ctx: RoomContext): number | null;
/** Points earned by one sample. Sprint returns 0 here; see sprintPoints. */
export function accruePoints(kind: RunRoomKind, watts: number, dtSec: number,
  speedMps: number, ctx: RoomContext): number;
export function sprintPoints(recent: { watts: number; dtSec: number }[], ftp: number): number;
export function rampStepsSurvived(elapsedSec: number): number;
```

**How the modifiers work:**
- **Effective intensity** is `ctx.intensity × (allIn ? 1.10 : 1)`. It scales every target,
  floor, band and ERG watt value, and the climb grade.
- **Tailwind:** sim grade −1, ERG watts × 0.95.
- **Climb par speed** is computed on the un-Tailwinded grade. That is what makes Tailwind
  pay out.

**Tests (FTP 250, mass 85 + bike, intensity 1):**
- [ ] Hold: 1 s at 230 W accrues 1 and 1 s at 215 W accrues 0. The band edges are
      `250 × HOLD_BAND_PCT`.
- [ ] Hold crack floor is `250 × 0.88`; Climb crack floor is `250 × CLIMB_FLOOR_PCT`.
- [ ] Climb: 1 s at par speed accrues exactly 1, and at twice par speed accrues 2.
- [ ] Grind: the command is `{ mode: "erg", watts: 250 }`. During the first
      `ERG_SETTLE_SEC` accrual is 0 and the crack floor is null.
- [ ] Ramp: at 0 s the command is 225 W; at 30 s it is 237.5 W; at 180 s it is `250 × RAMP_CAP_PCT`.
      `roomDurationSec("ramp") === 210`. `rampStepsSurvived(59) === 1` and
      `rampStepsSurvived(60) === 2`.
- [ ] Sprint: there is no crack floor. `sprintPoints` takes the best 5 s window. A constant
      500 W for 20 s gives `100 × 500 / 250 = 200`.
- [ ] Intensity 1.04 scales the Hold band and the Grind watts by 1.04.
- [ ] All In scales targets by 1.10. Tailwind lowers the Climb grade by 1 and Grind watts
      by 5%.
- [ ] `steadySpeedMps`: feeding it back into `advanceVirtualSpeed` gives zero acceleration
      within 1e-6.

**Commit:** `feat(run): room definitions — commands, crack floors, points`

---

### Task 5: `runCards` — pool, offers, scoring

**Files:**
- Create: `game/runCards.ts`
- Test: `game/__tests__/runCards.test.ts`

**Interfaces:**

```ts
export const CARD_POOL: readonly RunCardId[];   // all 11, fixed order
export const ONE_SHOT_CARDS: readonly RunCardId[]; // tailwind, deepBreath, allIn
/** 3 distinct ids from the pool. The only ownership filter: Second Wind is excluded while an unused one is held. */
export function offerCards(seed: number, draftIndex: number, holdsUnusedSecondWind: boolean): RunCardId[];
export function roomScore(input: {
  basePoints: number; kind: RunRoomKind; shortfallSec: number;
  cards: RunState["cards"]; roomsClearedBefore: number; matchesBurned: number; allIn: boolean;
}): number;
```

**Scoring.** Duplicates stack: every owned copy applies once.
- Additive mult: Metronome +2 on Hold, Mountain Goat +2 on Climb,
  Snowball +0.25 × roomsClearedBefore, Pyro +0.5 × matchesBurned, Glass Legs +1.5.
- Multiplicative: Kick ×1.5 on Sprint, Steady ×1.5 when shortfallSec is 0, All In ×2.
- Multiplicative cards apply in drafted order. Then `Math.round`.

**Tests:**
- [ ] `offerCards` returns 3 distinct cards and is deterministic per (seed, draftIndex).
- [ ] Over 500 draft indices for one seed with `holdsUnusedSecondWind: false`, every card
      in `CARD_POOL` is offered at least once.
- [ ] With `holdsUnusedSecondWind: true`, Second Wind is never offered across 500 indices.
      Every other card still is.
- [ ] No cards: 240 base points gives 240.
- [ ] Metronome on Hold: 240 → 720. Metronome on Climb: 240 → 240.
- [ ] Metronome + Snowball (4 cleared before) on Hold: `240 × (1 + 2 + 1) = 960`.
- [ ] Two Metronomes on Hold: `240 × (1 + 4) = 1200`.
- [ ] Two Kicks on a Sprint, no Steady: `200 × 1.5 × 1.5 = 450`.
- [ ] Steady + Kick on a Sprint with 0 shortfall: `200 × 1.5 × 1.5 = 450`.
- [ ] All In doubles the score after the mults.
- [ ] Pyro with 3 matches burned: `100 × 2.5 = 250`.

**Commit:** `feat(run): card pool, seeded offers and room scoring`

---

### Task 6: `runReducer` — the fold

**Files:**
- Create: `game/runReducer.ts`
- Test: `game/__tests__/runReducer.test.ts`

**Interfaces:**

```ts
export function initRunState(input: { seed: number; ftp: number; massKg: number;
  /** Dev harness only. Duplicates kept; any Second Wind beyond the first is dropped. */
  startingCards?: RunCardId[] }): RunState;
export function runReducer(state: RunState, action: RunAction): RunState;
/** What the trainer should hold right now, including the lead into the next room. */
export function trainerCommand(state: RunState): TrainerCommand;
```

**Phase rules:**

1. **Warmup.** The phase lasts `WARMUP_SEC`, then becomes room 1. Warmup has no burn and no
   points, but it does advance `elapsedSec`. Burn accrues in every other phase, using
   `updateBudget` with `defaultBudgetConfig(ftp)`.
2. **Room.** Each tick:
   - Accrue points.
   - Update `speedMps` with `advanceVirtualSpeed` (climb only).
   - Keep the last `SPRINT_PEAK_WINDOW_SEC` of samples (sprint only).
   - Advance `shortfallSec` against the crack floor with `advanceShortfall`. Use
     `DEFAULT_CRACK_CONFIG`, with `sustainedSec` halved once per Glass Legs copy owned.

   **On a latch:**
   - If an unconsumed Second Wind is held (there is at most one), consume it, reset
     `shortfallSec` and continue.
   - Otherwise:
     - **main run:** close the room as `cleared: false` and go to the draft.
     - **endless:** close the room as `cleared: false`, set
       `endCause: "endless-crack"` and go to cooldown.

   **On reaching the duration:** close the room as `cleared: true`.

   **Closing a room** appends a `RunRoomResult`, scored with `roomScore`, and adds it to
   `score`. When closing room `MAIN_ROOM_COUNT`, set `scoreAtFinish`.
3. **Draft.**
   - The offer comes from `offerCards(seed, draftIndex, holdsUnusedSecondWind)`, where
     `draftIndex = nextIndex − 2`.
   - `remainingSec` is `DRAFT_WINDOW_SEC`, plus 30 if `pending.deepBreath` (which is then
     cleared).
   - `pick` is accepted once. A passive card goes to `cards`; a one-shot sets `pending`.
   - `ready` is accepted only after a pick, and only when `remainingSec > DRAFT_SKIP_LEAD_SEC`.
     It sets `remainingSec = DRAFT_SKIP_LEAD_SEC`.
   - When the window expires without a pick, `offer[0]` is auto-picked.
   - Then the next room starts. It takes `pending.tailwind` and `pending.allIn` onto the room
     phase and clears them.
4. **End and done.**
   - `end`, from any phase except cooldown: close the current room as scored-so-far with
     `cleared: false`, set `endCause: "rider-ended"` and go to cooldown.
   - `done` in cooldown sets `status: "ended"`.

**`trainerCommand`:**

| Phase | Command |
|---|---|
| Warmup | sim 0 % |
| Room | `roomCommand(...)` |
| Draft | sim 0 %, switching to the next room's command at elapsed 0 once `remainingSec ≤ DRAFT_SKIP_LEAD_SEC`. Use the pending modifiers. |
| Cooldown | sim `COOLDOWN_GRADE_PCT` |

**Tests:** use `makeRunState` / `rideRun`, and pin a seed whose block is known.
- [ ] Warmup → room 1 after exactly `WARMUP_SEC`.
- [ ] A Hold room ridden in-band to the end is cleared with `basePoints === HOLD_SEC`.
- [ ] A main-run latch closes the room uncleared, keeps the points earned so far, enters the
      draft, and leaves `status` running.
- [ ] An endless latch goes to cooldown with `endCause "endless-crack"`.
- [ ] Second Wind absorbs the first latch and is consumed. The second latch behaves normally.
- [ ] A draft while holding an unused Second Wind does not offer it. The first draft after
      it is consumed may offer it again, and picking it then makes the next latch forgiven.
- [ ] Glass Legs halves the time to latch. Two copies quarter it (7.5 s).
- [ ] Picking a stackable card already owned appends a second copy to `cards`.
- [ ] Draft auto-pick takes `offer[0]` at `DRAFT_WINDOW_SEC`.
- [ ] `ready` before a pick is ignored. After a pick it cuts `remainingSec` to 5, and inside
      the last 5 s it is ignored.
- [ ] Deep Breath lengthens the next window to 120 s.
- [ ] Tailwind and All In apply to the next room only.
- [ ] `trainerCommand` in the last 5 s of a draft before a Grind returns the Grind's ERG
      command.
- [ ] `scoreAtFinish` is set exactly when room 6 closes, and room 7's intensity is 1.04.
- [ ] `end` mid-room banks the partial points. `done` sets `status` to ended.
- [ ] Pause: ticks add to `pausedSec` only.
- [ ] Purity: the same seed and the same tick stream produce deep-equal states.
- [ ] `startingCards: ["metronome", "metronome", "secondWind", "secondWind"]` yields two
      Metronomes and one unused Second Wind.

**Commit:** `feat(run): run reducer and trainer command selector`

---

### Task 7: `runCommit` and personal best

**Files:**
- Create: `game/runCommit.ts`
- Modify: `services/effortRecords.ts` (`commitRideOutcome` copies `runResult`, like `raceResult`)
- Test: `game/__tests__/runCommit.test.ts` and the existing `services/__tests__` file for
  `commitRideOutcome`, if there is one

**Interfaces:**

```ts
export const RUN_SIGNATURE = "run";
export function buildRunCommit(state: RunState, options: BuildRideCommitOptions): RideCommit;
export function bestRunScore(outcomes: StoredRideOutcome[]): number | null;
```

**Tests:**
- [ ] The commit has `workoutSignature` set to `RUN_SIGNATURE`, `workoutName` "Run",
      `records` empty and `freeRide: true`, and its `runResult` mirrors the state.
- [ ] `endReason` is `"completed"` iff `scoreAtFinish !== null`.
- [ ] A run that latched in several rooms still commits `cracked: false`,
      `burnAtCrackJ: null` and `crackAtElapsedSec: null`.
- [ ] `estimateCapacity` over a run commit plus one workout ride gives the same bracket as
      the workout ride alone.
- [ ] `countsAsCompletedRide` requires completed and `elapsedSec >= 300`.
- [ ] `bestRunScore` ignores outcomes without `runResult` and returns null when there are none.
- [ ] `commitRideOutcome` writes `runResult` when present.

**Commit:** `feat(run): build run commit and personal best`

---

### Task 8: `runHarness` — a full simulated run

The spec requires this before tuning starts. It is also the end-to-end test of the fold.

**Files:**
- Create: `game/runHarness.ts`
- Test: `game/__tests__/runHarness.test.ts`

**Interfaces:**

```ts
/** Watts a steady, competent rider produces for the current phase. */
export function competentRunWatts(state: RunState): number;
export function simulateRun(input: { seed: number; ftp: number; massKg: number;
  maxRooms: number; watts?: (s: RunState) => number }): RunState;
```

The competent rider's watts:

| Phase | Watts |
|---|---|
| Hold | band midpoint |
| Climb | par |
| Sprint | 2 × FTP |
| ERG rooms | the target |
| Draft | 55 % FTP |

The rider auto-picks (never taps) and stops after `maxRooms` with `end`.

**Tests:**
- [ ] With `maxRooms: 6`, a competent rider reaches the finish with every room cleared and
      `elapsedSec` between 27 and 31 minutes. This is the spec's ~30 min budget.
- [ ] A rider who holds 85 % FTP in endless eventually cracks out with
      `endCause "endless-crack"` before room 20. This shows the intensity step bites.
- [ ] A rider at 50 % FTP, with `maxRooms: 6`, latches in every room yet still closes
      room 6 with `scoreAtFinish` set and no `endCause` before the harness's `end`. This
      shows the main run can't stop the ride.

**Commit:** `test(run): simulated-run harness`

---

### Task 9: `runDev` — warp, fast-forward, skip, crack

These are the pure halves of the dev harness. Each operation is a tick stream folded through
`runReducer`; nothing edits state by hand.

**Files:**
- Create: `game/runDev.ts`
- Test: `game/__tests__/runDev.test.ts`

**Interfaces:**

```ts
/** One clock tick × warp, split into steps of ≤ DEV_MAX_STEP_SEC with the same watts. */
export function warpTicks(watts: number, dtSec: number, warp: number): RunAction[];
/** Fold competent-rider ticks (auto-pick) until room `roomIndex` has just started. */
export function fastForwardToRoom(state: RunState, roomIndex: number): RunState;
/** Fold competent-rider ticks until the phase kind or room index changes. */
export function skipPhase(state: RunState): RunState;
/** Fold 0 W ticks until the current room closes. No-op outside a room or in a Sprint (no floor). */
export function forceCrack(state: RunState): RunState;
```

All three folds take `competentRunWatts` from `game/runHarness.ts`, and each has a step cap
so a bug can't loop forever.

**Tests:**
- [ ] `warpTicks(200, 1, 30)` gives 30 tick actions of `dtSec: 1, watts: 200`, and
      `warpTicks(200, 1.5, 1)` gives `[1, 0.5]`. The sum of `dtSec` always equals
      `dtSec × warp`.
- [ ] Folding `warpTicks` is deep-equal to folding the same 1 s ticks directly.
- [ ] `fastForwardToRoom(init, 7)` lands in the room phase with `index === 7`,
      `scoreAtFinish` set and intensity 1.04. With `roomIndex === 1`, it lands at room 1's
      start.
- [ ] `skipPhase` from warmup gives room 1. From a Hold room, the room is cleared. From a
      draft, the next room starts and `offer[0]` is auto-picked when nothing was picked.
- [ ] `forceCrack` in a main-run room closes it uncleared and moves on to the draft. In
      endless it reaches cooldown with `endCause "endless-crack"`. With an unused Second
      Wind it consumes the card first and then cracks.
- [ ] `forceCrack` in a Sprint or a draft returns the state unchanged.

**Commit:** `feat(run): dev fold helpers — warp, fast-forward, skip, crack`

---

### Task 10: `useRunSession`

**Files:**
- Create: `hooks/useRunSession.ts`
- Test: `hooks/__tests__/useRunSession.test.ts`, modelled on `useRaceSession.test.ts`

**Behaviour:**
- `useRunSession({ ftp, massKg, dev? })` creates the seed once with `Date.now()` and keeps
  it in a ref, unless `dev.seed` is given. That is allowed in `hooks/`.
- `dev?: { seed?: number; timeWarp: number; startRoom: number; startingCards: RunCardId[] }`
  - The initial state is `fastForwardToRoom(initRunState({ ..., startingCards }), startRoom)`.
  - Each clock tick dispatches `warpTicks(watts, dt, timeWarp)` in order.
- The hook wraps `runReducer` in a hook-local reducer that also accepts
  `{ type: "devReplace", state }`. `devSkip` and `devCrack` dispatch it with
  `skipPhase(state)` and `forceCrack(state)`. Using either sets `devUsed`.
- `isDevRun` is `dev !== undefined || devUsed`.
- It drives `runReducer` from the ride clock (`useRideClock`), exactly as `useRaceSession`
  does, and feeds `useRideRecorder`.
- It returns `{ state, command: trainerCommand(state), pick, ready, end, done, pause,
  resume, snapshotRecording, devSkip, devCrack, isDevRun }`.

**Tests:**
- [ ] Ticks advance the state.
- [ ] `pick` and `ready` dispatch.
- [ ] `command` follows the phase.
- [ ] The seed is stable across re-renders, and `dev.seed` overrides it.
- [ ] With `dev.timeWarp: 10`, one clock tick advances `elapsedSec` by 10.
- [ ] With `dev.startRoom: 7`, the first render is already in room 7.
- [ ] `devSkip` moves warmup to room 1 and sets `isDevRun`. Without `dev`, `isDevRun` starts
      false.

**Commit:** `feat(run): useRunSession hook`

---

### Task 11: Run screens and entry point

**Files:**
- Create: `app/runRide.tsx`, `components/run/RunHud.tsx`, `components/run/DraftPanel.tsx`,
  `components/run/RunResults.tsx` and `components/run/RunDevBar.tsx`
- Modify: `app/(tabs)/rideHub.tsx`. Add a "Run" card using
  `requestRide({}, "/runRide")`, like Just Ride, so the connect gate applies.
- Test: `app/__tests__/runRide.test.tsx` and `components/run/__tests__/*.test.tsx`

**Screen wiring (`app/runRide.tsx`):**
- **Applying the command.** An effect keyed on the command's value **and** `connected`
  applies `command`, so a reconnect reasserts it:
  - `erg`: `setTargetWatts(watts)`, then `setErgEnabled(true)` if ERG is not on.
  - `sim`: `setSimGrade(gradePct)`. This releases ERG, per `setDesiredSim`.
- **Dedupe** on value equality, so a steady room writes nothing.
- **Teardown** on unmount follows `raceRide.tsx`: `releaseErg` and `releaseSim`.
- **Harness params.** In `__DEV__` only, read `seed`, `warp`, `startRoom` and `cards`
  (comma list) from the route params and pass them to `useRunSession` as `dev`. Outside
  `__DEV__`, ignore the params.
- **Warp guard.** If `warp > 1` and `SensorRegistry.isMockEnabled()` is false, fall back to
  ×1 and show a notice.
- **Dev bar.** `components/run/RunDevBar.tsx` has Skip and Crack, plus a warp badge. It
  renders only when `__DEV__` is true.
- **Commit on `status === "ended"`**, unless `isDevRun`, in which case go straight to
  `router.back()`. Otherwise copy the `raceRide.tsx` pattern:
  1. `snapshotRecording`
  2. `buildRunCommit`
  3. `commitRideOutcome`
  4. `saveSamplesQuietly`
  5. `router.back()`
- **Personal best:** load it once on mount through `loadRideOutcomes` and `bestRunScore`.
- **Keep-awake** via `useRideKeepAwake`. Put a pause control and an **End** button in the HUD.

**Components** use `HUD` constants and `useThemeColor`, with large tap targets:

| Component | Shows |
|---|---|
| `RunHud` | room name and index; time left; watts against band, floor or target; room points; live mult (`roomScore` with current cards over current base); run score; burn meter |
| `DraftPanel` | 3 cards (name + one-line effect, each ≥ 88 pt tall); countdown; next-room preview; **Ready** after a pick; finish banner when `nextIndex === MAIN_ROOM_COUNT + 1` |
| `RunResults` | final score, PB (with a "new best" flag), score at finish, rooms cleared/ridden, cards; **Done** |

**Tests:**
- [ ] `DraftPanel`: tapping a card calls `pick`. Ready is hidden before a pick and calls
      `ready` after one. The finish banner shows only after room 6.
- [ ] `RunResults`: shows "new best" only when score > PB.
- [ ] `runRide`:
  - Uses the mock trainer, as in `raceRide.test.tsx`.
  - A command change to ERG calls `setTargetWatts` and `setErgEnabled(true)`. A change back
    to sim calls `setSimGrade`. A reconnect reapplies the command.
  - Done commits `runResult` and navigates back.
  - For a dev run (`startRoom` param, or after Skip): Done navigates back **without** calling
    `commitRideOutcome` or `saveSamplesQuietly`.
  - `warp=30` without the mock trainer runs at ×1.
- [ ] `rideHub`: the Run card routes through the connect gate.

**Manual check:** this cannot be done in CI. Run a dev build (`npx expo run:ios` or
`run:android`, never Expo Go) with the simulated trainer (Settings → Devices). Ride
warmup → room 1 → draft → pick → Ready, and confirm the HUD and the command changes.
Hardware handoff timing stays unverified until it is ridden on a real trainer.

**Commit:** `feat(run): run ride screen, HUD, draft panel and results`

---

### Task 12: Run harness setup screen

**Files:**
- Create: `app/dev/runSetup.tsx`. Return null outside `__DEV__`, like `app/dev/ftmsProbe.tsx`.
- Modify: `app/(tabs)/settings.tsx`. Add a "Run harness" pill in the `__DEV__` block, next to
  "FTMS response probe".
- Test: `app/__tests__/runSetup.test.tsx`

**Behaviour:**
- **Seed:** "Random" or a number field.
- **Start room:** a segmented control over `DEV_START_ROOMS`.
- **Time warp:** a segmented control over `DEV_TIME_WARPS`. It shows a hint when the mock
  trainer is off.
- **Cards:** a grid of all `CARD_POOL` cards, where a tap adds a copy, plus a removable list
  of chosen cards. A second Second Wind is disabled.
- **Start:** calls `requestRide(params, "/runRide")` from `useStartRideGate`.

**Tests:**
- [ ] Start pushes `/runRide` with `seed`, `warp`, `startRoom` and `cards` params matching
      the choices.
- [ ] Two Metronome taps give `cards=metronome,metronome`. A second Second Wind tap is a
      no-op.
- [ ] The Settings pill navigates to `/dev/runSetup`.

**Manual check:** use a dev build with the simulated trainer. Start at room 7 with ×30 and
two Metronomes. Confirm the endless intensity, Skip, Crack ending the run, and that nothing
appears in ride history.

**Commit:** `feat(run): dev run harness setup screen`

---

### Task 13: Glossary

**Files:**
- Modify: `CLAUDE.md`. Add these entries inside the `glossary` markers, after **race**-adjacent
  entries.

| Term | Citation | Definition |
|---|---|---|
| **run** | `game/runReducer.ts#initRunState` | A seeded roguelike ride: rooms, draft windows and cards toward a high score. |
| **room** | `game/runRooms.ts#roomCommand` | One timed challenge in a run, with its own trainer mode, crack floor and point accrual. |
| **card** | `game/runCards.ts#CARD_POOL` | A drafted passive modifier or one-shot that changes scoring or difficulty. |
| **draft window** | `game/runFormat.ts#DRAFT_WINDOW_SEC` | The easy-spin interval between rooms where one card is picked. |
| **crack floor** | `game/runRooms.ts#crackFloorWatts` | The watts a room's shortfall is measured against. |
| **finish** | `game/runFormat.ts#MAIN_ROOM_COUNT` | The end of the main run; cracks before it never end the run. |
| **endless** | `game/runFormat.ts#ENDLESS_INTENSITY_STEP` | Rooms past the finish, rising in intensity until a crack. |

- [ ] `npm test` passes, including `scripts/__tests__/glossary.test.ts`.

The spec asks for the glossary to land with the code it cites. Each entry can only be
committed once its symbol exists, so this task follows Task 12. If you'd rather keep them
strictly together, add each entry in the commit of Tasks 3–6 instead.

**Commit:** `docs: add roguelike run vocabulary to glossary`

---

## Out of scope (follow-ups)

- A run results panel in `components/ride/RideDetail.tsx`. Today a run shows the generic
  verdict.
- Duel rooms, path forks, daily seed, card unlocks (spec non-goals).
- Tuning passes against `runHarness` and real rides.

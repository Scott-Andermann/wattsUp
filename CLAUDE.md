# wattsUp

Indoor cycling app. Expo / React Native, expo-router, Firebase, and a Bluetooth FTMS
smart trainer. A ride is a workout of power targets driven against measured watts.

## Commands

```bash
npm test            # jest
npm run typecheck   # tsc --noEmit
npm run lint
npx expo run:ios    # or run:android — builds and launches the dev client
```

**Never use or suggest Expo Go.** The app depends on native modules (`react-native-ble-plx`,
Firebase) that Expo Go cannot load. A development build is required, always. After changing
BLE code, native dependencies, or `app.json`, rebuild natively — a Metro reload is not enough.

Bluetooth LE does not exist on the iOS Simulator. Use the simulated trainer (Settings →
Devices, `__DEV__` only) to reach the ride screens without hardware.

## Layers

| Directory | Holds | Rule |
|---|---|---|
| `app/` | expo-router screens | Wiring only — gating, navigation, commit-on-exit |
| `components/` | presentation | Themed via `useThemeColor` / `constants/Colors.ts` |
| `hooks/` | React glue | Binds pure logic to sensors, queries and screen state |
| `game/` | ride logic | Pure. No React, no I/O, no nondeterminism. See `game/CLAUDE.md` |
| `workouts/`, `courses/` | domain models | Authoring, expansion, validation |
| `services/` | side effects | BLE, Firestore, AsyncStorage. See `services/ble/CLAUDE.md` |
| `utilities/` | cross-cutting types | See below |
| `constants/` | colours, HUD sizing | |

Logic goes down, effects go out, React stays thin. New rules belong in a pure module under
`game/`/`workouts/`/`courses/` with its own test, not inside a hook or component.

## Types

A type read by more than its owning directory and `hooks/` lives in `utilities/types.ts`.
A type read only by its owner — and optionally `hooks/` — stays in that directory's
`types.ts`. Those local `types.ts` files hold types and no logic; `game/types.ts` and
`courses/types.ts` document the split in their headers.

Keep a const with its type: if `Zone` is in `utilities/types.ts`, `ZONE_UPPER_PCT` may stay
in `workouts/zones.ts`, but say so rather than splitting silently.

## Tests

**Use the test driven development skill, no exceptions**

- Colocated as `__tests__/<name>.test.ts(x)`.
- Factories in `game/testing/helpers.ts` and `workouts/testing/helpers.ts` — use them.
- Bugfixes: fix and test in one pass. No separate red checkpoint.
- Never claim a change works without running `npm test` and `npm run typecheck` first.

## Scope

Touch only what the request requires.

- **Blocking** — the plan is wrong, a required behavior is undefined, or a decision is the
  user's to make: stop, state the problem in a paragraph with a recommendation, and wait.
  Write nothing.
- **Non-blocking** — dead code, a stale comment, a bug in an adjacent module, missing
  coverage: leave it alone and raise it as a background task chip.
- **Resolvable ambiguity** — decide as a careful colleague would, do the work, and state the
  assumption in the final message. Never stall on something answerable.

Surface every assumption made. Never deviate from an agreed plan without asking first.

## Simplicity

Prefer the simplest implementation that solves the stated problem. No abstraction, config or
generality the current requirement does not need.

This is about implementation, not architecture. Do not collapse layers to save files — but
if the layering reads as ceremony for a given change, say so and make the case rather than
working around it. Exercising the real code path beats a shortcut that bypasses it: the
simulated trainer implements the trainer interface and swaps into `SensorRegistry` precisely
so status transitions, reconnects and control writes still run.

## Communication

Very concise. No preamble, no restating the request, no summary of work the diff already
shows. Lead with the answer. Flag assumptions and risks explicitly.

## Glossary

Load-bearing vocabulary. Each term cites its definition; `scripts/__tests__/glossary-test.ts`
fails if a citation stops resolving, so update this block in the same commit as the rename.

<!-- glossary:start -->
- **FTP** — functional threshold power in watts; the reference every percentage target and
  zone is computed against. `game/defaultWorkout.ts#DEFAULT_FTP`
- **zone** — named intensity band as a share of FTP, recovery through anaerobic.
  `workouts/zones.ts#ZONE_UPPER_PCT`
- **interval** — the flat, expanded unit of work: duration plus a power target, optionally
  ramping. `utilities/types.ts#RideInterval`
- **segment** — the authored unit: either one interval or a repeat block. Segments are
  stored; the flat interval list is derived. `utilities/types.ts#WorkoutSegment`
- **expand** — flatten authored segments into the interval list a ride actually runs.
  `workouts/expand.ts#expandWorkout`
- **stage** — a workout narrated as a route: a theme plus one landmark per interval.
  `utilities/types.ts#Stage`
- **landmark** — one interval presented as a story beat, with a name and archetype.
  `utilities/types.ts#Landmark`
- **archetype** — a landmark's character (climb, sprint, tempo, recovery, warmup, cooldown),
  classified from intensity and length. `utilities/types.ts#LandmarkArchetype`
- **effort set** — consecutive work landmarks of equal bucketed duration, e.g. 4x2min. The
  unit personal records are kept against. `game/effortSets.ts#detectEffortSets`
- **duration bucket** — snaps a raw effort length to a standard training duration so 4:00 and
  4:03 count as the same effort. `game/durationBuckets.ts#bucketDuration`
- **burn** — joules accumulated above threshold, partially clawed back below it. The running
  cost of going hard. `game/effortBudget.ts#updateBudget`
- **match** — burn expressed in rider-scale units rather than joules, sized off FTP.
  "Burning a match" is spending one. `game/effortBudget.ts#toMatches`
- **crack** — a sustained shortfall against target that latches; the rider has blown up
  rather than dipped. `game/crackDetector.ts#hasLatched`
- **racing skill** (**trait**) — one of four independent rider attributes — braking,
  cornering, drafting, attacking — as an integer level 0–100. A bot is a rider with a
  different set. `game/racingSkills.ts#BASELINE_SKILLS`
- **shelter** — the fraction of aero drag a rider ahead removes, on a linear gap curve.
  Modelled as reduced `cw`; felt as a grade offset. `game/drafting.ts#MAX_SHELTER`
- **draft gain** — wire-only multiplier on the felt draft offset, because physics-faithful
  shelter is barely perceptible. Never reaches the physics.
  `game/drafting.ts#DEFAULT_DRAFT_GAIN_KAPPA`
- **bot** — a computer-controlled rider. Same physics kernel, same effort budget, same
  crack rule as the player; only the numbers differ. `game/botTactics.ts#botTargetWatts`
- **race** — a ride against a field of bots over laps of a track, graded by finish
  position rather than by power held. `game/raceReducer.ts#initRaceState`
- **lap** — one circuit of a track. Laps wrap rather than expand: one lap of geometry,
  `distance mod lapDistanceM` for position. `game/lapPosition.ts#lapPosition`
- **field** — every rider in a race, the player included. Bot count is derived from it.
  `game/raceFormat.ts#RACE_FIELD_SIZE`
- **rolling start** — the field crosses the line already at speed, staggered single-file
  so drafting is live from the first tick. `game/raceFormat.ts#ROLLING_START_SPEED_MPS`
- **neutral zone** — the untimed approach to the line: an optional flat warm-up,
  then a fixed rolling stretch the whole field covers at one speed.
  `game/neutralZone.ts#NEUTRAL_ROLLOUT_SEC`
- **grid slot** — a rider's 1-based place in that stagger; the player's is fixed mid-pack.
  `game/raceFormat.ts#PLAYER_GRID_SLOT`
- **speed gate** — a per-corner speed a rider must reach before the resistance wall
  releases. Nothing clamps speed; the wall is the only brake.
  `game/speedGates.ts#GATE_WALL_GRADE_PCT`
- **gate lead** — authored road before a corner over which the wall is held; the knob
  that decides whether a gate is passable. `tracks/types.ts#TrackElement`
- **run** — a seeded roguelike ride: a warmup, then timed rooms toward a high score, then a
  cooldown. `game/runReducer.ts#initRunState`
- **room** — one timed challenge in a run, with its own trainer command and point accrual.
  `game/runRooms.ts#roomCommand`
- **crack floor** — the watts a room's shortfall is measured against by the shared crack
  detector. A latch closes the room uncleared; before the finish it never ends the run.
  `game/runRooms.ts#crackFloorWatts`
- **ERG settle** — the opening seconds of an ERG room, while the trainer finds its target:
  the room earns nothing and has no crack floor. `game/runRooms.ts#ERG_SETTLE_SEC`
- **boss** — the last room of every block of six, always the Ramp: ERG stepping up from
  90 % to 120 % FTP, paid per step survived. `game/runFormat.ts#BOSS_ROOM_KIND`
- **finish** — the end of the main run, reached when its last room closes; the run's score
  is banked there as the score at finish. `game/runFormat.ts#MAIN_ROOM_COUNT`
- **endless** — the rooms past the finish, in blocks of six like the main run, each 4 % more
  intense than the last, uncapped. Its first unforgiven latch ends the run.
  `game/runFormat.ts#ENDLESS_INTENSITY_STEP`
- **card** — a drafted modifier that changes how a run's rooms score or play; copies stack.
  `game/runCards.ts#CARD_POOL`
- **draft window** — the soft-pedal spell between two rooms in which one of three offered
  cards is picked; untapped, the first is taken. `game/runFormat.ts#DRAFT_WINDOW_SEC`
- **one-shot** — a card that is never held: drafting it changes only the next room (Tailwind,
  All In) or the next draft window (Deep Breath). `game/runCards.ts#ONE_SHOT_CARDS`
- **capacity bracket** — the rider's match ceiling bracketed between the most burn survived
  and the least that cracked them, over a rolling window. `game/capacity.ts#estimateCapacity`
- **course** — a distance-and-grade route ridden instead of a power workout, optionally
  lapped. `utilities/types.ts#Course`
- **track** — a closed circuit ridden in laps, authored as ordered elements rather
  than as a polyline. `tracks/types.ts#AuthoredTrack`
- **element** — the authored unit of a track: a straight or a corner, each with a
  constant grade. `tracks/types.ts#TrackElement`
- **corner** — a turn of fixed radius and signed angle. Radius drives the geometry;
  the speed a rider must reach through it is authored, not derived.
  `tracks/geometry.ts#trackPolyline`
- **virtual speed** — position derived from watts, grade and rider mass, because FTMS
  simulation mode carries no mass field. `game/coursePhysics.ts#advanceVirtualSpeed`
- **split** — per-segment elapsed time and average watts on a course ride.
  `game/courseSplits.ts#creditSplit`
- **ERG** — trainer mode where the app writes an absolute watt target and the trainer holds
  it regardless of cadence. Used by power workouts and a run's Grind and Ramp.
  `services/ble/ftmsControl.ts#setTargetPower`
- **simulation grade** — trainer mode where the app writes gradient and physical constants
  and resistance follows the terrain. Used by course rides.
  `services/ble/ftmsControl.ts#setSimulationParameters`
- **tick** — one sample fanned out from the trainer: watts, cadence, timestamp.
  `utilities/types.ts#SensorTick`
- **commit** — the persisted record of a finished ride, built from reducer state.
  `game/rideCommit.ts#buildRideCommit`
- **outcome** — the graded result of a ride: burn, matches, whether the rider cracked. Feeds
  the capacity bracket. `utilities/types.ts#RideOutcome`
- **recording** — the raw sample stream captured during a ride, saved separately from the
  commit. `game/rideRecorder.ts#createRideRecorder`
- **simulated trainer** — `__DEV__` fake trainer that swaps into the registry so ride screens
  run with no hardware. `services/sensors/MockTrainerDevice.ts#MockTrainerDevice`
<!-- glossary:end -->

## Workflow

Design and planning documents live in `docs/superpowers/`: a dated `specs/*-design.md` stating
problem, goals, non-goals and rejected alternatives, then a `plans/*.md` breaking it into
tasks. Non-trivial features get a spec before code.

Conventional commits (`feat:`, `fix:`, `refactor:`, `test:`, `docs:`, `chore:`), one logical
change each. Branches for feature work; worktrees under `.worktrees/`.

## Agent skills

### Issue tracker

GitHub Issues on `Scott-Andermann/wattsUp`, via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five canonical strings, unchanged: `needs-triage`, `needs-info`, `ready-for-agent`,
`ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context. There is no `CONTEXT.md` — the domain language is the Glossary in this file.
See `docs/agents/domain.md`.

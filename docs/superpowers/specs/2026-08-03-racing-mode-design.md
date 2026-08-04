# Racing Mode — Design

**Date:** 2026-08-03
**Status:** Approved, ready for planning
**Map:** [#5 — Racing mode: playable crit race vs. bots](https://github.com/Scott-Andermann/wattsUp/issues/5)

## Problem Statement

The app has two ride types — power workouts and free rides — and a course ride
that turns terrain into resistance. None of them put a rider against other
riders. A solo climb is a climb; a climb with a wheel in front and a gap to
protect is a race. The difference is motivational: effort changes when there is
someone to chase, someone to hold off, and a field position to defend.

The trainer can deliver this. Simulation mode writes grade and the rider feels
the road; the missing piece is a model that places eight riders on that road
simultaneously, with physics, tactics, and the trainer actuating the forces that
racing creates — braking into a corner and shelter in the draft.

## Solution

A **playable vertical slice of Racing mode**: one hand-authored 4-corner
criterium lap, the player against seven bots, with automatic corner braking and
drafting, both felt through the trainer. The slice answers one question no
document can: **does slowing the rider with a grade spike into a corner, and
sheltering them with a drafting grade offset, actually feel good on a real
trainer?**

Racing is a **third ride mode**, sitting alongside power workouts and course
rides. It reuses the existing `advanceVirtualSpeed` physics kernel, the
simulation-parameter write path and its reconciler safety, the 1 Hz ride clock,
the effort budget, and the commit seam. It adds the pure modules that make a
race a race: a state reducer, automatic braking, drafting, a bot tactical state
machine, attack detection, and difficulty scaling.

Every decision below was settled on the wayfinder map [ #5 ](https://github.com/Scott-Andermann/wattsUp/issues/5) and its daughter tickets. They are recorded here as the spec they produced, not re-derived.

### How the slice answers the core question

The destination is the smallest rideable artifact that puts a trainer write and a
felt draft in the rider's legs. The player pedals at their own watts; the model
slows them with a grade spike into each corner (automatic, the rider's braking
skill setting how well it is done) and shelters them with a grade offset when
they sit in a wheel. Every bot is integrated through the same `advanceVirtualSpeed`
so no rider is ever fast for a reason the model cannot explain. If the braking
and drafting read as natural through the legs, the mode works. If they feel
arbitrary or laggy or invisible, the whole foundation is wrong. The slice ships
before any progression system, any additional tracks, or any multiplayer.

## Goals

1. A race that is rideable on a real trainer from the start gate to the finish
   line, with the same connect→ride→commit flow the existing modes use.
2. Braking and drafting that are felt through the trainer, not just shown on a
   screen, because the design bets on the legs as the primary channel.
3. Bots that behave like riders — they have an FTP, a skills set, an effort
   budget, a tactical state machine, and they crack exactly as the player does.
   A bot that covered three attacks has genuinely paid for them; no
   rubber-banding.
4. Deterministic bytestream replay, so a bot that misbehaves can be reproduced
   and fixed.
5. A seeding and difficulty system that anchors bot strength to the player's
   FTP, with three settings (Easy/Standard/Hard) that target finish bands.

## Non-Goals

- Avatar progression (earning skill points, assigning them, levelling). This is
  the next map, and the reason `RacingSkills` is threaded through every formula
  from day one even though the slice passes a fixed `BASELINE_SKILLS`.
- `aero` and `breakaway` traits — intended eventually, no formula behind them
  yet.
- Crashes, primes and sprint points, team tactics, racing real humans.
- Multiple tracks and track selection; GPX-imported real-world routes as race
  tracks.
- A bespoke race detail screen and a race-specific history card.
- An on-screen braking prompt. If the mode needs one to be playable, the physics
  has not landed.

## Rejected Alternatives

These were live decisions during charting. Recording them here because they were
chosen actively, not by default.

### Rubber-banded bot difficulty

Bots that slow down when they are ahead and speed up when behind, to keep the
race close. Rejected because it punishes the player's good effort and rewards
their bad one, and because it breaks the single-kernel principle — a
rubber-banded bot is fast for a reason `advanceVirtualSpeed` cannot explain.

Chosen instead: bots have their own FTP, skills, effort budget and crack
detector, identical to the player's machinery. Difficulty scales bot FTP off the
player's FTP and randomises the skill set around a difficulty-appropriate mean.

### Drafting rendered through cw writes to the trainer

Map decision 7 originally modulated `cw` on the trainer write so shelter was
felt in the legs. That survived until the research on [ #7 ](https://github.com/Scott-Andermann/wattsUp/issues/7), the measurement on
[ #6 ](https://github.com/Scott-Andermann/wattsUp/issues/6), the coast-down probe on [ #18 ](https://github.com/Scott-Andermann/wattsUp/issues/18), and the software-simulated draft
research on [ #22 ](https://github.com/Scott-Andermann/wattsUp/issues/22). The combined finding: `cw` is not honoured on this
KICKR, FTMS never says a server must compute drag from `cw`, there is no
capability bit for it, and essentially nobody varies it in practice.

Chosen instead: the **model** still modulates effective `cw` (`advanceVirtualSpeed`
gains a `cwKgPerM` parameter, defaulting to `SIM_CW_KG_PER_M`), so the single
physics kernel is preserved and every rider's speed is still explainable. The
**trainer write** pins raw `cw`/`crr` and feels shelter as a **speed-scaled grade
offset** Δg ∝ v², gated through a hybrid dead-band to avoid writing offsets
below the hardware perceptibility floor. When drafting ends (entering a braking
zone), the offset goes hard-zero so the brake grade is not adulterated.

### Pure-grade braking without a ceiling

A grade spike alone, trusting the trainer to produce the correct deceleration
without clamping. Rejected because measured trainer onset is 1.66 s to watts and
2.25 s to the legs, against a braking zone of roughly 1.25 s and a corner of
roughly 1.1 s at 40 km/h — the wall arrives after the zone ends and actuation
latency exceeds the corner's own duration.

Chosen instead: the **model** enforces a speed ceiling through the corner, so
deceleration begins when the rider is still pedalling and watts cannot buy speed
back inside the braking zone. The **grade spike** fires with a ~1.7 s lead term
against the upcoming corner so the wall is felt approximately as the model
decelerates, rather than as an unexpected lurch after the corner has passed.

### 10 Hz race clock

Ticking the race at 10 Hz with sub-stepped physics. Rejected because power data
arrives at 1 Hz and the control-point write floor on some trainers is ~1 s.
A 10 Hz clock would fire writes at a rate the trainer cannot honour, risk the
discard failure mode, and pretend to fidelity that does not exist in the
sensor.

Chosen instead: the race ticks at 1 Hz on the existing `useRideClock`, and
`raceReducer` sub-steps internally at `RACE_SUBSTEP_SEC = 0.1` so corner entry,
exit and draft gaps resolve to a tenth of a second. Trainer writes stay at the
1 s floor.

### Extending `courseReducer` rather than adding a third mode

A mutable "is race" flag on the course state. Rejected because a race adds
riders, laps, attacks, drafting and a finish condition that is not distance —
it adds so much state the reducer would be half-guarded branches.

Chosen instead: racing is its own mode with new pure modules in `game/`:
`raceReducer`, `cornering`, `drafting`, `botTactics`. It sits alongside
`rideReducer`, `courseReducer` and `freeRideReducer` as the repo already does
per mode. A `Track` is a new type in `tracks/`, not a `Course`. `advanceVirtualSpeed`
is the single physics kernel for player and bots alike.

### Attack as a physics benefit

Making an attack faster than its watts justify, so the attacking rider gets
a speed bonus. Rejected because a bonus is rubber-banding in a different hat.

Chosen instead: an attack is a **state**, not a bonus. The watts are the whole
of it. The `attacking` skill buys **bot reaction latency** — the pack chases just
as hard, it simply starts later.

## Architecture

Racing is a third ride mode. It reuses the existing physics, the trainer write
path, the 1 Hz clock, the effort budget, and the commit seam. It adds the pure
modules that make a race a race.

```
tracks/                    domain model — authoring, expansion, validation, 2-D geometry
  types.ts                 TrackElement, AuthoredTrack
  theBlock.ts              one hand-authored 4-corner crit lap, 1200.5 m
  geometry.ts              trackPolyline, pointAtDistance, gradeAtDistance, validateTrack, ...

game/                      pure ride logic — no React, no I/O, no nondeterminism
  raceReducer.ts           (state, action) => state, 1 Hz ticks, RACE_SUBSTEP_SEC internal
  cornering.ts             speed ceiling per corner per skill level
  drafting.ts              gap→shelter, effective cw, nearest-ahead detection
  botTactics.ts            per-bot state machine: sitting/covering/attacking/chasing/cracked
  attackDetection.ts       detect/end an attack, chase response
  racingSkills.ts          brake/corner/draft/attack traits linear 0–100, BASELINE_SKILLS
  raceFormat.ts            constants (laps, field size, sub-step, rolling start)
  raceCommit.ts            finished state → RideCommit + RaceResult
  types.ts                 RacingSkills, RaceResult

hooks/
  useRaceSession.ts        clock, sensor→reducer, commit-on-end, BLE write on boundary
  useRaceSetup.ts          difficulty persistence, seed generation, route-param assembly

services/ble/
  ftmsControl.ts           setSimulationParameters — already supports grade, crr, cw
  TrainerDevice.ts         simReconciler, writeProcedures — already built and tested

app/
  raceSetup.tsx            difficulty selector + Start behind useStartRideGate
  raceRide.tsx             HUD, map overlay, gap readouts

components/race/           presentation — the real screen (replaces prototype)
```

### Domain types

`tracks/types.ts` is canonical and already landed. `game/types.ts` holds
`RacingSkills` because nothing outside `game/` and `hooks/` reads it.

```ts
// game/racingSkills.ts
interface RacingSkills {
  braking: number;     // 0–100
  cornering: number;   // 0–100
  drafting: number;    // 0–100
  attacking: number;   // 0–100
}

const BASELINE_SKILLS: RacingSkills = { braking: 30, cornering: 30, drafting: 30, attacking: 30 };
```

```ts
// game/types.ts
interface RaceResult {
  courseId: string | null;
  finishPosition: number;
  fieldSize: number;
  lapTimesSec: number[];
  riders: {
    name: string;
    isPlayer: boolean;
    finishPosition: number;
    finishTimeSec: number | null;
    ftp: number;
    botState: string | null;
  }[];
}
```

`raceResult` stores all eight riders because replay is only valid against the
code that produced it. It stores `ftp`, not `RacingSkills`, which is what keeps
`RacingSkills` in `game/types.ts`.

### Physics

`advanceVirtualSpeed` gains one new parameter — `cwKgPerM` — defaulting to
`SIM_CW_KG_PER_M` so existing course rides are untouched:

```ts
advanceVirtualSpeed({
  watts, gradePct, massKg, speedMps, dt,
  cwKgPerM?: number  // defaults to SIM_CW_KG_PER_M
}): number
```

The model still computes drag as `0.5 × cw × v²`, so a drafting rider runs at a
lower effective `cw` and therefore a higher virtual speed. A rider outside the
draft always passes `SIM_CW_KG_PER_M`. Bots use the same function with the same
signature, so no rider is fast for a reason the model cannot explain.

### Braking model

A corner imposes a **speed ceiling** on the model: the fastest the rider can
enter that corner given their `braking` skill level. The ceiling is applied in
`raceReducer`'s tick handling — before advancing virtual speed, the model checks
whether the rider is entering a braking zone. If they are above the ceiling, the
excess speed is bled through a deceleration term applied over the braking zone.

The braking zone is determined in `cornering.ts`: for each corner, the distance
ahead at which the rider must start braking given their current speed and skill
level. The zone length is proportional to speed squared divided by deceleration
— a faster rider brakes sooner, a more skilled rider brakes later and harder.

The `cornering` skill anchors to real riders: level-0 braking starts at roughly
the rider who freewheels into every corner; level-100 at the rider who brakes
at the last possible instant and carries maximum speed through.

The grade spike fires against the *upcoming* corner, roughly 1.7 s ahead of the
rider's current position, and releases roughly 1.7 s after the corner exit. The
spike stays within 8–10% over baseline so it lands in the trainer's linear
region. `RACE_GRADE_SPIKE_MAX_PCT` is the cap.

When a brake is armed, the drafting grade offset is hard-zero, so the spike is
not adulterated. The release fires after the corner exit.

### Drafting model

Drafting is a gap→shelter function in `drafting.ts`:

| Parameter | Value |
|---|---|
| Maximum shelter fraction | `MAX_SHELTER = 0.4` (40% of wind resistance shed) |
| Full-shelter gap | ≤ 1 m |
| Zero-shelter gap | ≥ 10 m |
| Curve | Linear between 1 m and 10 m |
| Target | Nearest rider ahead only |
| Through corners | Always on (drafting is never turned off in the model) |

The shelter fraction `s` reduces effective `cw`: `cw_eff = SIM_CW_KG_PER_M × (1 − s × skillFactor)`,
where `skillFactor = 0.5 + 0.005 × draftingSkill` — a level-30 rider captures
65% of available shelter, a level-100 rider captures 100%.

On the trainer, shelter is felt as a speed-scaled grade offset `Δg_draft ∝ v²`,
because `cw` is not honoured on this hardware and a grade offset with a speed
squared term is the closest available approximation of aerodynamic drag
reduction. The offset passes through a hybrid dead-band so sub-percent steps are
not written to the trainer. When the braking spike is armed, the drafting offset
is hard-zero.

### Bot tactical state machine

Each bot has five states, a %FTP band, and two overlay behaviours:

| State | %FTP Band | Description |
|---|---|---|
| `sitting in` | 75–95% | In the pack, waiting |
| `covering` | 95–130% | Responding to an attack near them |
| `attacking` | 120–200% | Off the front, holding a gap or trying to open one |
| `chasing` | 100–160% | Chasing a rider ahead after the latency delay |
| `cracked` | 50–70% | Match ceiling latch — soft-pedalling to the finish |

Bots cannot attack while covering and cannot cover while attacking. One live
attack at a time across the field. A bot that exceeds its match ceiling cracks
and soft-pedals for the rest of the race, exactly as the player would.

**Exit kick:** when a bot exits `attacking` and returns to `sitting in`, it
spends 3 s at 110–130% FTP to maintain its position before settling. This
prevents an attacker from being swallowed instantly by the pack.

**Token pull:** once per race, a bot can pull the attack token from the current
attacker (the `covering → attacking` transition). A bot that has already pulled
its token cannot do so again. This makes the first attack vulnerable to
counters, and the late-race attack reserved for the bots who saved their token.

Attack detection (from `attackDetection.ts`): a rider is attacking when they
are ≥140% FTP for 3 s, ≤10 m of another rider, and the gap behind is opening.
They stop attacking when under 120% FTP for 2 s, caught within 3 m, or cracked.

### Attack and chase

When a rider latches an attack, the pack responds after a delay determined by
the attacker's `attacking` skill:
- Level 0: no delay — bots react immediately.
- Level 30 (baseline): roughly 1.5 s delay.
- Level 100: roughly 5 s delay, buying about 8.3 m at crit speed — just past
  the 10 m draft boundary.

Bot chase commitment is determined by a sticky two-roll system, resolved at
latency elapse:
1. **Chase roll:** `P = lerp(lerp(0.15, 0.95, matchFraction), 1.0, positionFraction²)`
   — a bot near the front with matches remaining nearly always chases; a bot at
   the back with no matches rarely does. The roll is seeded and sticky per
   attack, so a given bot-on-bot pair either commits or doesn't, consistently.
2. **Decline recovery:** a bot that declines re-rolls with a penalty at each
   subsequent attack, driven by finish gravity — the closer to the finish, the
   less likely a decline sticks.

A non-player attack triggers a 3 s HUD banner: **"Attack! Shut it down"**.

### Format and grid

| Constant | Value |
|---|---|
| Laps | 6 |
| Field size (`RACE_FIELD_SIZE`) | 8 (player + 7 bots) |
| Sub-step resolution (`RACE_SUBSTEP_SEC`) | 0.1 |
| Rolling start speed | 10 m/s (36 km/h) |
| Grid spacing | 2 m |

The grid staggers riders single-file to negative distances with an absolute
finish, so `pointAtDistance` with wrap-delivered distances orders the riders
correctly from tick 0. The player starts at slot 4. There is no lateral
dimension — spreading riders across the road is a drawing problem alone.

The race ends when the **player** crosses the finish line. Riders still out are
placed by distance with a null time. After the player finishes, bots continue to
the line at decaying effort (the staying-in-the-pack state machine won't let
them coast, but they won't sprint either) so the pack finishes behind.

### Difficulty scaling

Three difficulties, persisted as user preference:

| Difficulty | Win rate target (competent player) | Mean bot FTP | Field structure |
|---|---|---|---|
| Easy | 55–70% | 0.88 × player | 1 captain (+10% FTP, +2 matches) / 4 midfield / 2 weak (−10%, −1) |
| Standard | 25–35% | 0.98 × player | Same structure, higher mean |
| Hard | 8–15% | 1.08 × player | Same structure, higher mean |

Skills are randomised around `BASELINE_SKILLS` with wider spread at higher
difficulty. Match ceilings: Easy = 4, Standard = 6, Hard = 8. Attack rolls
target roughly 4–5 attacks per race, difficulty-independent.

A headless seeded harness in `game/__tests__/raceDifficulty-test.ts` asserts the
win-rate bands by running races at each difficulty under a competent-player
policy (a fixed watts profile, not a full AI). This is a slider check, not a
guarantee — the player's actual watts on race day are the variable the model
cannot control.

### Determinism

A race seed is generated at the impure edge (setup screen) and passed into
`initRaceState` as `{ seed, difficulty, playerFtp }`. The PRNG stream lives in
reducer state so every tick consumes from it. Same seed produces a
byte-identical race. `game/` stays pure, tests stay exact, and a bot that
misbehaves can be replayed.

### Persistence

`raceResult` is an optional field on the existing `StoredRideOutcome` document,
attached exactly as `courseResult` is. The commit flow mirrors `courseCommit`:
no new Firestore collection, no new write path. A race is one clause in the
generic `RideRow` — no home-screen card, no bespoke history view. The hub is the
one way in.

### Screen

`react-native-svg`, the whole lap fixed in view, with Reanimated gliding dots
between the 1 Hz position updates. Pure geometry functions in `tracks/` are
exportable and unit-tested exactly as `profileBlocks` is. `screenPointTable`
pre-projects the lap because a Reanimated worklet cannot call into `tracks/`.

Dots chase rather than catch — each tick aims one tick of travel ahead and
overruns the next tick by 200 ms, so the glide does not finish early and hitch
at every seam. Late ticks spend what is left; backgrounding snaps.

HUD:
- LAP X/6, POSITION X/8
- Watts, speed (km/h), grade (%), draft indicator (three chevrons filling with
  shelter fraction)
- Gap to rider ahead (seconds, stationary in the HUD, 1 m / 2-tick hysteresis)
- Gap to leader (seconds, no hysteresis, since a change of leader is the event)

Grade colouring warns about the 8% wall, so a plan view does not have to hide
its own gradient. No `PowerRing` — the ring is target-relative and a race has no
power target.

The race map uses an **adaptive approach**: when the pack is compact (nearly
all riders within a few meters), the view zooms in to make overlap readable.
When the race stretches out, the view widens to show the whole lap. The
transition is a gentle ease, not a snap. This resolves the arithmetic problem
from [#15](https://github.com/Scott-Andermann/wattsUp/issues/15) — at whole-lap scale, eight riders spanning 15 m of road are
about 17 pt, less than two dot diameters — without resorting to the rejected
×1/×2/×4 exaggeration toggle.

### BLE writes

Every trainer write during a race goes through `setSimulationParameters` (opcode
0x11), which carries the current desired grade (terrain + brake + draft) and the
pinned `crr`/`cw`. The sim reconciler writes until applied matches desired.

The brake grade spike and the drafting offset are **additive**: the grade sent
to the trainer at any tick is `terrain_grade + brake_spike + draft_offset`. The
brake spike is `max(0, gradeSpike)` — it never reduces grade, only raises it.
The draft offset is negative (always `≤ 0`, a relief). When the brake is armed,
the draft offset is hard-zero. The sum is capped at `RACE_MAX_TRAINER_GRADE_PCT`
to stay within the trainer's known linear region.

The floor is 1 s, because the sub-step fidelity lives inside the integrator.
Changes at the sub-step level (every 100 ms) are observed by the drafting model
but only the latest value at the 1 s boundary is written. The control-point
write path is already protected against the discard failure mode by the
reconciler: every write waits for an indication or 800 ms timeout, and an
unapplied snapshot is written again.

## Testing

Following the existing split between pure modules (unit-testable) and hooks
(integration-tested):

- **Pure modules** get direct unit tests:
  - `cornering.ts` — braking-zone length, speed ceiling per skill level,
    grade spike magnitude and timing
  - `drafting.ts` — gap→shelter curve, effective cw, nearest-ahead detection,
    skill factor, overlap (gap=0)
  - `botTactics.ts` — state transitions, %FTP bands, exit kick, token pull,
    crack→soft-pedal latch
  - `attackDetection.ts` — attack latch and release conditions, chase roll
    probability table
  - `racingSkills.ts` — linear interpolation, BASELINE_SKILLS values
  - `raceReducer.ts` — tick, sub-step, braking, drafting, ordering, finish
  - `raceFormat.ts` — constants, seed initialisation
  - `raceCommit.ts` — finished state → commit payload, rider ordering by
    distance for riders who haven't finished

- **`ftmsControl.ts`** and **`TrainerDevice.ts`** already have tests. Racing
  reuses their write path without change, so no new BLE tests.

- **`useRaceSession.ts`** gets the treatment `useCourseSession` has: frozen
  mass, position advancement, brake and draft writes at boundaries, commit
  and retry, disconnect/reconnect, rider ordering at finish.

- **`Difficulty` integration** gets a headless seeded harness in `game/` that
  runs races at each difficulty and asserts win-rate bands.

- **Screens** get the treatment `app/__tests__/justRide-test.tsx` has.

- **Determinism** and seed replay are tested in `raceReducer` — same seed
  produces byte-identical race state at every tick.

## Out of Scope

- Avatar progression (the next map).
- `aero` and `breakaway` traits.
- Crashes, primes, sprint points, team tactics, human opponents.
- Multiple tracks and track selection.
- GPX-imported real-world routes as race tracks.
- A bespoke race detail screen and history card.
- Whether a race feeds the existing PR machinery (effort sets, capacity bracket,
  course records). The conservative default from issue [#16](https://github.com/Scott-Andermann/wattsUp/issues/16) stands:
  `records: []`, `cracked: false`, as course rides do.

## Further Notes

The adaptive zoom approach replaces the prototype's honest-overlap default and
the ×1/×2/×4 exaggeration toggle (both rejected in the race screen prototype
[#15](https://github.com/Scott-Andermann/wattsUp/issues/15)). Honest overlap was accepted as the prototype default because the
question was whether it was readable; the answer, when riding it, was that a
compact pack is illegible at whole-lap scale. Adaptive zoom is the compromise
between honest positions and reader legibility — zoom in when the pack is
compact, zoom out when the race stretches, always reporting true positions.

The HUD gap figures and ahead/leader detection from the prototype's `gap.ts` are
pure, tested, and move into `game/` with their tests. The dot interpolation
logic from `glide.ts` moves into a worklet-capable module under `game/` so it
can be exercised by test and the real race screen equally.

The `tracks/geometry.ts` module (already landed) is sufficient. No changes are
needed to the track geometry for this slice — The Block is the only track, and
`pointAtDistance` with wrapping already handles the lap-into-lap positioning the
race needs. The 1-D grade profile from `gradeAtDistance` feeds the physics; the
2-D polyline feeds the map.

The `cwProbe` from issue [#18](https://github.com/Scott-Andermann/wattsUp/issues/18) and the perceptibility probe from [#24](https://github.com/Scott-Andermann/wattsUp/issues/24) are
outside the racing slice. The drafting model and the hybrid Δg trainer write
path are settled — if #24 says sub-percent steps are invisible the slice still
has model/HUD draft. The threshold for shipping is whether the draft *feels like
shelter*, not whether every rung is independently perceptible.

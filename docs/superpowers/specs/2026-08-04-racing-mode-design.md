# Racing Mode — Design

**Date:** 2026-08-04
**Status:** Approved, ready for planning
**Map:** [#5](https://github.com/Scott-Andermann/wattsUp/issues/5) — Racing mode, playable crit race vs. bots
**Closed tickets feeding this:** [#6](https://github.com/Scott-Andermann/wattsUp/issues/6) [#7](https://github.com/Scott-Andermann/wattsUp/issues/7) [#8](https://github.com/Scott-Andermann/wattsUp/issues/8) [#9](https://github.com/Scott-Andermann/wattsUp/issues/9) [#10](https://github.com/Scott-Andermann/wattsUp/issues/10) [#11](https://github.com/Scott-Andermann/wattsUp/issues/11) [#12](https://github.com/Scott-Andermann/wattsUp/issues/12) [#13](https://github.com/Scott-Andermann/wattsUp/issues/13) [#14](https://github.com/Scott-Andermann/wattsUp/issues/14) [#15](https://github.com/Scott-Andermann/wattsUp/issues/15) [#16](https://github.com/Scott-Andermann/wattsUp/issues/16) [#18](https://github.com/Scott-Andermann/wattsUp/issues/18) [#19](https://github.com/Scott-Andermann/wattsUp/issues/19) [#21](https://github.com/Scott-Andermann/wattsUp/issues/21) [#22](https://github.com/Scott-Andermann/wattsUp/issues/22) [#24](https://github.com/Scott-Andermann/wattsUp/issues/24)

---

## Summary

A fourth ride mode. Where a workout ride prescribes power over time, a course
ride prescribes terrain over distance, and a free ride prescribes nothing, a
**race** prescribes *other riders*: the player against seven bots over six laps
of a hand-authored 1.2 km criterium circuit, with automatic corner braking and
drafting actuated through the trainer.

The race is a vertical slice. Avatar progression — earning, assigning and
spending skill points — is deliberately out of scope and becomes its own map
once the racing feels right.

## The problem this slice exists to answer

No document can settle it:

> **Does slowing the rider with a grade spike into a corner, and sheltering
> them with a grade offset in the draft, actually feel good on a real trainer?**

Every progression decision is downstream of that answer, which is why the slice
ships before any of it, and why the build order in the plan reaches *a track, a
player, a pack and a trainer write* before it reaches a single line of bot
tactics.

The question has been narrowed, but not answered, by measurement. Four rides on
a Wahoo KICKR CORE ([#6](https://github.com/Scott-Andermann/wattsUp/issues/6),
[#18](https://github.com/Scott-Andermann/wattsUp/issues/18),
[#24](https://github.com/Scott-Andermann/wattsUp/issues/24)) established that:

- Grade actuation works but is **slow** — 1.66 s from write to watts, 2.25 s to
  the legs, and at crit speed a corner is over in ~1.1 s. A grade spike can
  never be a corner cue; it can only be a *braking-zone* cue, and it must be
  fired against the upcoming corner with a lead term.
- **`cw` is not honoured at all** on this trainer. Drafting cannot be rendered
  by modulating wind resistance, which was the original plan.
- A **grade offset** is the replacement actuator, and sub-percent steps of it
  are perceptible — 0.75 % clearly, 0.5 % at threshold — but never as an
  *event*: recognition is flat at ~3 s regardless of step size.

So the slice must be built defensively around actuation latency and jitter, and
the draft must be low-passed rather than rendered as a gap event.

## Goals

1. A rideable race on **The Block** — 6 laps, 8 riders, rolling start — reached
   as early in the build as the physics allows.
2. **Felt braking**: the model enforces a corner speed ceiling; the trainer
   write exists only so the wall is felt through the legs.
3. **Felt drafting**: the model reduces effective `cw`; the trainer write adds a
   speed-scaled negative grade offset.
4. **Bots that cannot cheat** — a bot is a rider with a different `RacingSkills`
   and a different FTP, riding the same physics kernel, billed by the same
   `updateBudget`, cracking when it overspends.
5. **Determinism** — one seed in, a byte-identical race out.
6. **Difficulty that is challenged-but-winnable** at three levels, achieved by
   moving bot FTP, skills and match ceilings — never by reacting to the player.

## Non-goals

Out of scope for the slice, and not to be smuggled in:

- **Avatar progression** — earning, assigning and spending skill points, the
  avatar itself, levelling. This is the next map, and the reason every racing
  formula takes a `RacingSkills` from day one.
- **`aero` and `breakaway` traits.** Intended eventually; no formula behind them
  yet, and a trait with no formula is a field that lies.
- Crashes, primes and sprint points, team tactics, racing real humans.
- Multiple tracks, track selection, GPX routes as race tracks.
- A bespoke race detail screen or a race-specific history card.
- **A lateral dimension.** The model has no road width. Riders are a 1-D string.
  Showing them abreast is a drawing problem and must never feed back into the
  physics.
- **A braking-zone indicator.** Re-opened by
  [#6](https://github.com/Scott-Andermann/wattsUp/issues/6), argued on
  [#15](https://github.com/Scott-Andermann/wattsUp/issues/15), and **parked** by
  the ridden verdict on
  [#10](https://github.com/Scott-Andermann/wattsUp/issues/10). Reopen only if
  latency reads as the game being broken once real physics is under it.
- **Feeding the PR machinery** — effort sets, capacity bracket, course records.
  `records: []` and `cracked: false` are the conservative default, not a settled
  answer.
- Deleting `probe/` ([#27](https://github.com/Scott-Andermann/wattsUp/issues/27)).

---

## Architecture

Racing is a fourth reducer, not an extension of `courseReducer`. It sits beside
`rideReducer`, `courseReducer` and `freeRideReducer`, exactly as the repo
already does per mode.

```
tracks/                     authored domain — the lap itself
  types.ts                  TrackElement, AuthoredTrack               (landed)
  geometry.ts               trackPolyline, validateTrack, pointAt…    (landed)
  theBlock.ts               THE_BLOCK                                 (landed)
  derive.ts                 deriveTrack(authored) -> Track            NEW

game/                       ride logic — pure, no React, no I/O, no clock
  racingSkills.ts           the whole trait -> physics boundary       NEW
  raceFormat.ts             laps, field size, grid, difficulty ladder NEW
  lapPosition.ts            wrapped position lookup                   NEW
  cornering.ts              speed ceiling, braking zone, spike sched. NEW
  drafting.ts               gap curve, shelter, model cw, wire dg     NEW
  botTactics.ts             state machine, attack detect, chase roll  NEW
  raceReducer.ts            the race itself, sub-stepped              NEW
  raceCommit.ts             buildRaceCommit                           NEW
  coursePhysics.ts          advanceVirtualSpeed gains cwKgPerM        MODIFY

hooks/
  useRaceSession.ts         1 Hz clock -> reducer -> trainer writes   NEW

app/
  race.tsx                  setup: track, difficulty, seed, Start     NEW
  raceRide.tsx              the race screen                           NEW
  (tabs)/rideHub.tsx        fourth RideCard                           MODIFY

components/race/            promoted from components/race/prototype/
```

**Logic goes down, effects go out, React stays thin.** `game/` never sees a
clock, a random source or a BLE handle: time arrives as `dtSec`, randomness as a
seeded `mulberry32` cursor carried in reducer state, and the trainer write is a
*desired* `SimulationParameters` value the hook hands to `services/`.

### The single physics kernel

`advanceVirtualSpeed` is the one integrator, for the player and every bot alike,
so no rider is ever fast for a reason the model cannot explain. It gains one
parameter:

```ts
advanceVirtualSpeed({ watts, gradePct, massKg, speedMps, dt, cwKgPerM? })
```

defaulting to `SIM_CW_KG_PER_M`, so course rides are untouched.

[#21](https://github.com/Scott-Andermann/wattsUp/issues/21) already corrected
the drag term to `F = ½ · cw · v²` per FE-C Data Page 50 (landed on main as
`8dad485`). Every draft figure in this spec is computed under that convention;
do not re-derive them against `F = cw · v²`.

### Type placement

Following `CLAUDE.md`'s rule and `courses/` exactly.

| Type | Home | Why |
|---|---|---|
| `TrackElement`, `AuthoredTrack` | `tracks/types.ts` | the authoring format is nobody else's business |
| `Track`, `TrackCorner` | `utilities/types.ts` | the map screen reads them, as with `Course` |
| `RaceState`, `RaceAction`, `RaceRider` | `utilities/types.ts` | the HUD reads them, as with `CourseRideState` |
| `RaceResult`, `RaceRiderResult`, `RaceDifficulty` | `utilities/types.ts` | `services/` persists them |
| `RacingSkills` | `utilities/types.ts` | see below |
| `BotState`, tactical internals | `game/types.ts` | nothing outside `game/` reads them |

**`RacingSkills` placement resolves a conflict between two tickets.**
[#8](https://github.com/Scott-Andermann/wattsUp/issues/8) put it in
`utilities/types.ts`; [#16](https://github.com/Scott-Andermann/wattsUp/issues/16)'s
type-placement table put it in `game/types.ts` on the grounds that nothing
outside `game/` reads it. #16's own table falsifies that: it places `RaceRider`
in `utilities/types.ts`, and `RaceRider` carries per-bot skills, so
`utilities/types.ts` would have to import from `game/` — inverting the layering.
**#8's placement stands.** #16's load-bearing decision — that `RaceResult` stores
`ftp` and never `RacingSkills` — survives unchanged and is what keeps the
persisted type free of ride-time detail.

---

## Decisions

### 1. The track is authored as ordered elements

`straight(m, pct)` and `corner(r, turnDeg, pct)`, from which the 1-D grade
profile, the corner table and the 2-D polyline are all *derived*. Same
authored → derived idiom as `AuthoredCourse` → `expandCourse`.

- **Corner radius is the physical primitive**, not a hand-tuned severity number.
  Radius alone sorts The Block's corners into two hard brakes, one that bites
  only at pack speed, and one that is free.
- **`turnDeg` is signed** — positive right, negative left — so the "turns sum to
  ±360°" closure check falls out of the data.
- **Grade is constant per element.** A grade change is a new element. Corner
  grades sit at whatever the terrain is, so T1 is entered on a −5 % → 0 % step
  and T4 on a +8 % → 0 % step. The braking spike is written *on top of* that
  baseline, never instead of it.
- **A lap that does not close is a validation error.** Three checks, three
  tolerances: polyline end within 1 m, turn sum ±360° ± 0.5°, net rise within
  0.1 m. No tolerance-and-warn and emphatically no auto-close — the polyline is
  drawing, the 1-D distances are what the physics rides, and auto-closing would
  make the map lie about the distances by an amount nobody can see.
- **Laps wrap, they do not expand.** One lap of geometry;
  `distance mod lapDistanceM` gives position and `floor` gives the lap number. A
  deliberate departure from `expandCourse`, because bots on different laps need
  shared geometry and a 6× expansion would have to be un-expanded for every
  gap calculation.

`tracks/geometry.ts` (polyline, validation, `pointAtDistance`,
`gradeAtDistance`, `fitTrack`, `projectPoint`, `screenPointTable`) landed in
[#25](https://github.com/Scott-Andermann/wattsUp/pull/25). `tracks/derive.ts`
and the `Track` / `TrackCorner` types do not exist yet and are this slice's work.

```ts
interface TrackCorner {
  index: number;           // 1-based — "T1"
  entryDistanceM: number;  // where braking must be finished
  exitDistanceM: number;
  radiusM: number;
  turnDeg: number;         // signed
  arcLengthM: number;      // how long the speed ceiling holds
  gradePct: number;
}
```

### 2. The lap — "The Block"

1200.5 m, four 90° right turns, 12.0 m of climbing per lap, closing at 0.000 m
with a zero net rise. Six laps is 7.20 km. It is authored, validated and landed
in `tracks/theBlock.ts`.

Cross the line and fall away at −5 % for 150 m straight into T1, the tightest
corner on the lap at 8 m radius — the hardest braking on the circuit, ten
seconds after the finish. Then 286 m of flat back straight to T2 (r 18 m), a
gentle drop through the T3 sweeper (r 40 m), then the far side goes up: **150 m
at 8 %** with 30 m of crest to scrub speed before T4 (r 12 m), then 135 m to the
line.

Two geometry constraints are live rather than settled:

- **T4 gets 30 m of braking room**, and that is the only braking room it gets.
  Lengthening element 10 breaks lap closure and forces the whole side of the
  circuit to re-solve. [#10](https://github.com/Scott-Andermann/wattsUp/issues/10)
  chose to leave it, on the assumption that the post-wall approach speed is well
  under pack speed, so `v · MIN_BRAKE_ZONE_SEC` still fits. **Revisit if ridden
  approaches turn out faster.**
- **There is no baked braking threshold.** #9's ~18 m figure came from a
  placeholder µg ceiling and is retired. A corner is free **iff
  `v_target ≥ v_approach`** — emergent, not authored. At baseline skills and
  40 km/h that lands near 26 m radius, which is authoring guidance only.

### 3. Skills — `RacingSkills`

Four traits, integer levels 0–100, clamped. `BASELINE_SKILLS` is **30** across
the board: a green club racer, leaving 70 levels of runway for the progression
map and 30 below it for weak bots. The player rides `BASELINE_SKILLS` for the
whole slice.

One pure module, `game/racingSkills.ts`, owns the entire trait → physics
boundary. Downstream modules take a `RacingSkills` and call these functions;
none of them re-derive what a trait means.

| Trait | Function | Endpoint at 0 | Endpoint at 100 | At baseline 30 |
|---|---|---|---|---|
| `cornering` | `lateralGrip(s)` | 3.4 m/s² (~0.35 g) | 7.8 m/s² (~0.80 g) | 4.72 m/s² |
| `braking` | `maxDecel(s)` | 2.0 m/s² | 4.5 m/s² (pitch-over limited) | 2.75 m/s² |
| `drafting` | `shelterCapture(s)` | 0.55 | 1.00 | 0.685 |
| `attacking` | `reactionLatency(s)` | 1.0 s | 6.0 s | 2.5 s |

**Four rules, in priority order:**

1. Levels are integers 0–100, clamped. Every formula normalises internally
   through one `traitFraction()` helper. No call site divides by 100.
2. **Endpoints are anchored to real riders, never reverse-engineered from
   baseline.** If a baseline value feels wrong, the *endpoints* were wrong — do
   not move the baseline to compensate.
3. Linear between endpoints. All nonlinearity belongs to the future
   points → level curve, which `game/` never sees.
4. **Strictly independent.** One trait, one quantity, no cross-terms. The
   interaction is already emergent: a better braker arrives at the apex at
   target speed, a better cornerer has a higher target speed, exit speed
   compounds — with zero coupling in the formulas.

Two consequences worth stating because later decisions lean on them:

- A level-100 `attacking` bot buys ~8.3 m of road at a 5 km/h differential; a
  level-30 one buys ~3.5 m. Shelter dies at 10 m. **So a maxed attacker just
  escapes the draft on skill alone and a baseline one cannot.** That was not
  designed — it fell out of independently anchored endpoints — and it makes both
  #11's curve and #8's endpoints load-bearing against each other rather than
  free.
- A baseline braking zone from 45 km/h is ~16 m, about **1.25 s**. Real crit
  braking zones genuinely are that short. The model is right and the actuator is
  the constraint. **Do not inflate the deceleration to buy write headroom.**

### 4. Braking — a model-enforced ceiling, with the wall written so it is felt

This is the decision the whole slice is built to test, and it survives the
measurement only because of how it is factored: **the model enforces the speed
ceiling; the trainer write exists only so the wall is felt.** If the write is
late, jittery or lost, the race is still correct — it just feels worse.

**Model.**

```
v_target = √( lateralGrip(cornering) · radiusM )

zoneM    = max( (v² − v_target²) / (2 · maxDecel(braking)),
                v · MIN_BRAKE_ZONE_SEC )
```

- Scrub at full `maxDecel`, reaching `v_target` early if the time floor
  stretched the zone, then **hold** `v_target` through the leftover approach and
  the **full arc**.
- Model release is a **sharp drop at `exitDistanceM`**.
- Watts cannot buy speed back inside the zone, so pedalling through a corner is
  wasted energy and "stop pedalling, then sprint out" is the correct line.
- **Pedalling in the zone costs the ceiling and the burn, and nothing else.** No
  spin-out penalty and no finish-time penalty for the slice.
- Braking is **automatic**; skill sets how well it is done.

`MIN_BRAKE_ZONE_SEC ≈ 3.0` is the actuator's accommodation, and it inflates the
*model ceiling* when the time floor binds — it does **not** inflate the
deceleration. That distinction is #8's rule 2 held intact: the physics is not
bent to suit the hardware, the ceiling simply starts earlier so there is a
window to write into.

**Actuator.**

- Spike: `BRAKE_GRADE_OFFSET_PCT ≈ 9`, **additive** on the authored grade — hill
  and brake sum. 8–10 % keeps the write inside the linear region; hardware
  maxima cluster at 16–25 % and clamping is silent and unreportable.
- Two separate leads, because the risks are asymmetric:
  - `BRAKE_WRITE_LEAD_SEC ≈ 1.7` — spike at `t_zone_entry − lead`.
  - `BRAKE_RELEASE_LEAD_SEC ≈ 2.5` — release at `t_exit − lead`, more aggressive
    than onset. **Under-feel at the end beats a stuck wall into the sprint.**
- The model holds the ceiling until exit even when the write is already down.

**Release jitter is the single most likely thing to make the mode feel broken.**
Onset spread is 1.1 s (±6 m of track at crit speed); release spread is 2.9 s. A
late release leaves the wall standing into the exit sprint and punishes exactly
the line this design rewards. The 2.5 s release lead is a defensive guess
against that band, and it is the first constant to move after the first ride.

**Live risks, recorded rather than solved:** a 9 % spike stacked on the 8 % wall
can clamp if a zone ever starts on the climb; the release lead is a guess against
a 2.9 s jitter band; T4's crest adequacy rests on an unridden speed assumption.

### 5. Drafting — model shelter as `cw`, felt shelter as grade

Decision 7's **model** half survives. Its **trainer-write** half is dead: `cw` is
not honoured on this KICKR, measured by coast-down with control proven live
(open-vs-draft band-time ratio 0.97 against a design expectation of ~0.65, bin
ratio 1.00 ± 0.04 from 40 → 20 km/h). **Do not resurrect drafted-`cw` writes on
this hardware.**

**Model** — owns gaps, the HUD, bot behaviour and virtual speed:

```
available = shelterAtGap(gapM)          // 0 .. MAX_SHELTER, linear
capture   = shelterCapture(drafting)    // 0.55 .. 1.00
cw_eff    = SIM_CW_KG_PER_M · (1 − available · capture)
```

| Constant | Value |
|---|---|
| `MAX_SHELTER` | 0.4 — top of the real single-wheel band |
| `DRAFT_FULL_GAP_M` | 1 — plateau at or below |
| `DRAFT_ZERO_GAP_M` | 10 — zero at or beyond; load-bearing for #13 |
| Shape | linear between them |

- **Nearest rider ahead only.** No pack accumulation.
- **Always on through corners** — there are no lateral lines to justify gating.
- **Overlap:** `gapM = max(0, wrappedDelta)`; riders may cross; ≤ 1 m including
  overlap gets the full plateau.
- The HUD shows effective shelter `(available · capture) / MAX_SHELTER` on 0…1 —
  three chevrons, no number.

**Wire** — owns feel only:

```
Δg_model = − shelter · 50 · SIM_CW_KG_PER_M · v² / (m · g)     // percent
Δg_wire  = clamp( κ · Δg_model, −DRAFT_MAX_OFFSET_PCT, 0 )

grade_written = terrain + spike + Δg_wire
```

with raw `cw` and `crr` **pinned** on the wire.

`Δg ∝ v²` is what keeps climbs aero-like: on the 8 % wall the draft is a small
trim, because real aero saving genuinely vanishes there. A fixed offset would
hand the rider free watts up a hill.

**The finding that forces a gain constant.** Physics-faithful draft has almost
no dynamic range at crit speed. Measured against the 0.75 % clearly-perceptible
rung:

| Speed | Δg at 35 % shelter | vs 0.75 % |
|---|---|---|
| 20 km/h | 0.24 % | invisible |
| 30 km/h | 0.53 % | below threshold |
| 35 km/h | 0.73 % | at threshold |
| 40 km/h | 0.95 % | ~1.3× |
| 45 km/h | 1.20 % | ~1.6× |

Even at maximum shelter the term only clears 0.75 % above ~33 km/h, and at crit
speed the *entire* shelter range is about one perceptible step wide — half
shelter at 40 km/h is ~0.47 %, under threshold. The rider can distinguish full
shelter from none, above ~35 km/h, and nothing else.

So a **draft gain κ applies to the written term only**:

- **κ ≈ 1.5–2.0** to start. At κ = 2 the term clears the dead-band from ~20 km/h
  up, so the hybrid writes across the speed range a race actually uses.
- **`DRAFT_MAX_OFFSET_PCT = 2.0`.** At κ = 2 and full shelter the raw term
  reaches 2.74 % by 45 km/h; the clamp binds above ~42 km/h and keeps draft at
  ≤ ¼ of the corner spike, so additive composition on one grade field stays
  spike-dominated.
- **κ is wire-only.** The model half stays at κ = 1, or the single kernel breaks
  and the gap the rider is shown stops matching the speed advantage they get.

The trade, stated plainly: at κ > 1 the legs feel more relief than the model
grants in speed. The rider gets the race outcome physics says they get, with the
sensation of a stronger tow. A deliberate arcade choice, safe because κ touches
only the resistance write and never positions or gaps. The failure mode to watch
is draft feeling *too* cheap relative to the gap being held — which is why the
recommendation is 1.5–2.0 and not 4.

**Composition with the brake.**

- **`Δg_wire = 0` for the entire armed brake window.** The model and the HUD stay
  sheltered; only the write zeroes. The spike has priority on the one grade field.
- **Dead-band 0.5 %, quantised to 0.25 %.** Write `Δg_wire` only when it moves
  ≥ 0.5 % from the last written value. This supersedes the 0.2–0.3 % placeholder
  in `software-simulated-draft.md`, which sits below the bottom of the measured
  ladder and would spend write budget on changes the rider provably cannot
  resolve.
- **Draft Δg is low-passed and hysteretic and must never render a discrete gap
  event.** Recognition of a sub-percent step is flat at ~3 s regardless of
  magnitude — it registers as the load having changed, seconds later, not as
  something happening. The ~1.7 s lead machinery belongs to the spike alone.

**κ is a runtime value, not a `const`.** Three preconditions before race one, or
the first sessions are not comparable to each other:

1. κ is settable in **Settings → Devices, `__DEV__` only**. Not user-facing —
   a user-facing draft gain is a difficulty setting in disguise.
2. **κ is recorded in the ride commit.** `buildRaceCommit` builds from reducer
   state, so κ has to live in reducer state.
3. Ride κ = 1 / 1.5 / 2.0 with **κ = 1 as the control**. Expect the control to
   feel like no trainer-side draft at all below ~35 km/h. That is the finding,
   not a bug.

Judge it on *"can you tell when you lose the wheel without looking at the
HUD?"*, preset per race and ranked afterwards. The standing warning from the
probe that produced these numbers: **a dial the rider can see is a dial the
rider will rationalise.**

### 6. Race format, the grid, and the result

Constants live in **`game/raceFormat.ts`, not `defaultRaceConfig`** — the setup
screen has to render "6 laps · 8 riders" before a reducer exists for that race,
and a screen importing `raceReducer` to read a lap count is the wrong dependency.

```ts
export const RACE_LAPS = 6;
export const RACE_FIELD_SIZE = 8;           // player + 7 bots; bot count derived
export const RACE_SUBSTEP_SEC = 0.1;
export const ROLLING_START_SPEED_MPS = 10;  // 36 km/h
export const START_GRID_SPACING_M = 2;
export const PLAYER_GRID_SLOT = 4;          // 1-based, mid-pack
```

**Field size is primary; bot count is derived** as `RACE_FIELD_SIZE − 1`. Field
size is what the result reports and what the rider is told — "3rd of 8".

**The rolling start.** Slot *i* (1-based) starts at
`−(i − 1) × START_GRID_SPACING_M`, every rider at `ROLLING_START_SPEED_MPS`, the
player at slot 4. The finish is **absolute** — home at
`RACE_LAPS × lapDistanceM` — so the grid is a real 14 m handicap, exactly as a
real grid is. The 14 m string keeps every rider inside the draft envelope of the
one ahead, so **drafting is live from tick 0** rather than degenerate. That is
the substantive reason to stagger at all.

`ROLLING_START_SPEED_MPS = 10` sits deliberately above T1's ceiling. The line is
at the top of the −5 % drop, 150 m from the tightest corner on the lap — which
is also the most braking room anywhere on The Block, five times T4's 30 m. The
first ten seconds of every race teach braking with the widest margin the track
has. The constant is low-stakes either way: any start speed is scrubbed to T1's
ceiling within 150 m.

**The race ends when the *player* crosses.** Bots already home carry a finish
time; those behind get `finishTimeSec: null` and a position ordered by distance
covered. Simulating stragglers to the line would mean running `botTactics` in a
race with no player left to react to. **No DNF** — nobody is eliminated, and
everyone is placed.

```ts
interface RaceRiderResult {
  riderId: string;
  name: string;
  isPlayer: boolean;
  position: number;                 // 1-based
  finishTimeSec: number | null;     // null if still on the road
  ftp: number;
  cracked: boolean;
}

interface RaceResult {
  trackId: string;
  laps: number;
  fieldSize: number;
  difficulty: RaceDifficulty;
  seed: number;
  draftGainKappa: number;           // per #24 — or sessions are incomparable
  finishPosition: number;
  finishTimeSec: number | null;
  lapTimesSec: number[];            // the player's
  riders: RaceRiderResult[];
}
```

**All eight rows are stored**, not re-derived from the seed. Determinism makes
replay valid only against the code that produced it, and the first tuning commit
to `botTactics` would make every stored race unreadable. Tuning commits are
guaranteed.

**No `RacingSkills` in the result, and that is load-bearing.** Storing `ftp`
instead costs nothing — FTP is the number that makes a result readable a month
later ("you beat a 280 W field") — and skills are never shown to the rider.

### 7. Bots — a rider with different numbers

A bot has an FTP, a `RacingSkills` and its own effort budget. A tactical state
machine emits a target %FTP; `updateBudget` bills it; a bot that overspends
**cracks** and drifts back exactly as the player does. **Bots cannot cheat** — a
bot that covered three attacks has genuinely paid for them.

**States:** `sitting in` · `covering` · `attacking` · `chasing` · `cracked`.
There is no `corner exit` state.

**Overlays**, which are not states:

| Overlay | Behaviour |
|---|---|
| Exit kick | At model release after a corner: +25–35 pp on the current target for ~4 s, capped ~150 %. Skipped if cracked or already in the attacking band. Does **not** enter `attacking` — but the detector may promote a kick that opens a gap. |
| Token pull | On the front in `sitting in` with no live attack: ~105 % FTP for ~10 s, then a soft-pedal handoff at ~85 % so the next rider comes through. Still `sitting in`. Cracked or low-matches bots skip it. |

**Targets, as %FTP of the bot's own FTP.** Traits do **not** scale these — that
would double-count a trait the physics already reads.

| State | Target |
|---|---|
| `sitting in` | 85–95, gap controller to nearest ahead; ~90 on the front and not pulling |
| `covering` | 105–115 |
| `attacking` | 140–160 |
| `chasing` | 125–140 |
| `cracked` | 65 flat, no controller |

**Everyday transitions**, no attack live: `sitting in` → `covering` when the gap
ahead exceeds **6 m**; back at **3 m** (hysteresis). Bots do not special-case the
player — nearest-ahead and front-of-race only.

**Attacks.** One live attack for the slice.

- **Detection**, all of these continuously for **3.0 s**: power ≥ **140 %** of
  the rider's own FTP; nearest other rider ≤ **10 m**; gap to the nearest rider
  *behind* opening.
- **End**, any of: power < **120 %** FTP for **2.0 s**; caught at ≤ **3 m**; the
  attacker cracks. **No timeout** — an open gap stays a live attack.
- **Latency** is `reactionLatency(attacker.attacking)`, **uniform** across all
  responders for that attack, not re-rolled per bot. It is a property of the
  attacker's trait applied to the pack, which is what makes bot-attacks-player
  and player-attacks-bots symmetric without a second constant.
- **Entry is asymmetric, response is not.** A bot *chooses* to attack (gates plus
  a seeded roll); the detector then marks it live for the field. Player attacks
  are detect-only. The shared machinery is the live-attack slot, the latency and
  the chase.
- **Attack-crack** clears the live attack immediately and snaps to the cracked
  soft-pedal with no blend. The `cracked` dot is the story; no physics shove.

**Pack response at latency elapse.** Hard skips, no roll: already ahead of the
attacker, or cracked. Otherwise one **sticky seeded roll**:

```
m    = clamp(remainingMatches / matchCeiling, 0, 1)
p    = lapsCompleted / RACE_LAPS
base = lerp(0.15, 0.95, m)
P(chase) = lerp(base, 1.0, p²)
```

Chase-weighted by default; an empty tank early rarely goes; finish gravity pulls
almost everyone with matches. **There is no "player too strong" term** — this is
budget × finish gravity and nothing else.

This **re-opens [#12](https://github.com/Scott-Andermann/wattsUp/issues/12)'s
"no decline rolls"** clause explicitly, per the map's rule that a contradiction
must be declared rather than drift.

**Cracking.** Latches when `toMatches(burnedJ)` crosses the bot's match ceiling,
and stays latched for the whole race — no mid-race recovery. A cracked bot skips
kicks, covers, chases, attacks and pulls, and soft-pedals low enough to lose the
draft within one or two laps on The Block, which is what makes it legible. The
player's shortfall `crackDetector` stays player-only: bots hit their emitted
target by construction, so there is nothing to detect.

**Legibility.** Geometry plus the existing dot flags (`attacking`, `cracked`)
only. A tactic that does not change gaps or flags did not happen.

### 8. Difficulty — challenged, but able to win

Three levels, remembered as the last-chosen preference on the setup screen and
changeable every race. The dial moves **means and ceilings**, never the %FTP
bands, and never anything that reads the player's current state.

**The contract**, judged under a competent-player policy (hold the draft, cover
when gated, spend toward but not through a match budget):

| Level | P(win) | Typical finish |
|---|---|---|
| Easy | ~55–70 % | 1st often; rarely off the podium |
| Standard | 25–35 % | median 2nd–3rd |
| Hard | ~8–15 % | wins are special; podium still reachable |

**The levers:**

| Level | Mean bot FTP | Skill mean ± spread | Mean match ceiling |
|---|---|---|---|
| Easy | 0.88 × player | 18 ± 8 | 4 |
| Standard | 0.98 × | 30 ± 10 | 6 |
| Hard | 1.08 × | 50 ± 12 | 8 |

One shared skill mean per level; independent per-trait draws; clamped 0–100. The
0–100 scale is asymmetric on purpose — 0–30 exists to build weak fields, 30–100
is the progression runway — so Easy pulls below `BASELINE_SKILLS` and Hard lands
at 50, halfway to specialist without making the player's fixed baseline
uncompetitive on skill alone.

**As player FTP rises the field scales with it.** Soft days are the Easy setting,
not a frozen absolute bot FTP.

**The field ladder**, same shape at every level. Stratify on FTP and match
ceiling; skills stay at the shared mean ± spread. Roles are assigned in seed
order for stable replay.

| Role | Count | FTP vs mean | Match ceiling vs mean |
|---|---|---|---|
| Captain | 1 | +10 % | +2 |
| Midfield | 4 | 0 % (±2 % seed jitter) | 0 (±0–1 jitter) |
| Weak | 2 | −10 % | −1 |

A uniform pack is a time trial. The captain is someone to mark.

**Attack rate** is one late-biased curve for *all* difficulties, gates unchanged:

```
P(attack) = lerp(0.008, 0.055, p²)   per eligible 1 Hz tick, p = lapsDone / RACE_LAPS
```

targeting **~4–5 attacks per race**. Endpoints are sim-tuning fodder; the locked
intent is the count and the late bias. Difficulty changes only how long match
ceilings keep bots eligible — **it does not heat the roll.**

**Dropped riders get no relief.** No catch-up, no field sit-up, no early end. No
DNF stands, and loneliness is the punishment. Any relief would be rubber-banding.

**A headless seeded harness ships in this slice** — a pure `game/` script or test
that runs many seeds per difficulty under a scripted competent-player policy and
asserts the finish histograms land in the bands above. Without it, "challenged
but able to win" is an opinion.

### 9. The clock, sub-stepping, and determinism

The race ticks at **1 Hz** on the existing `useRideClock`, and `raceReducer`
**sub-steps internally** at `RACE_SUBSTEP_SEC = 0.1` so corner entry, exit and
draft gaps resolve to a tenth of a second. Fidelity goes where it lives — inside
the integrator — without pretending there is 10 Hz power data. Watts are held
constant across the sub-steps of a tick.

**PRNG.** `mulberry32`, cursor carried in race state, seeded from the setup
screen. Consumed at **init** and **once per 1 Hz tactical phase**, after the
sub-steps. **Sub-steps are sterile** — physics only. Changing `RACE_SUBSTEP_SEC`
must not change the roll stream, and a test should pin that.

**The seed is minted in the setup screen** at the moment Start is pressed and
travels as a route param beside `trackId` and `difficulty`, into `initRaceState`,
and out into `raceResult.seed`. The impure edge is the screen — the same place
`rideId` and `endedAtMs` already come from — and `game/` never sees a source of
randomness, only a number. Replay is then a route push with three params. No
replay UI ships; the affordance exists because determinism is worth nothing if
the seed is not recoverable.

### 10. The screen

`react-native-svg`, **the whole lap fixed in view**, with pure exported geometry
functions unit-tested exactly as `profileBlocks` is, and Reanimated gliding dots
between the 1 Hz updates. `components/race/prototype/` and `app/raceProto.tsx`
are `__DEV__` scaffolding merged in
[#25](https://github.com/Scott-Andermann/wattsUp/pull/25); this slice promotes
them to real components fed by `raceReducer` and deletes the canned feed.

Settled by riding the prototype:

- **The stroke is coloured by grade** — climb, descent, flat, corner — which is
  how a plan view shows a gradient it would otherwise hide. It does warn you
  about the 8 % wall before you reach it.
- **`screenPointTable` pre-projects the lap**, because a Reanimated worklet
  cannot call into `tracks/`. The worklet interpolates between two entries. This
  is what keeps `tracks/` free of Reanimated.
- **Dots chase rather than catch.** Aim one tick of travel ahead and overrun the
  replacing tick by 200 ms, so the glide is always mid-flight; otherwise it
  finishes early and hitches at every seam. Linear easing. A late tick has its
  lateness subtracted, with a 250 ms floor. Backgrounding or a deliberate jump
  **snaps**, because Reanimated does not run backgrounded and animating the
  catch-up would slide a dot across a third of a lap. Costs a constant ~0.2 s of
  lag, about 2 m at crit speed.
- **Dots carry state:** attacking gets a bright halo ring, cracked drops to 45 %
  opacity. Player is r6.5 with a contrasting stroke, drawn last so a pack never
  buries them; bots are r5.
- **Both gaps are stationary in the HUD**, in seconds at the player's own speed —
  drawn in the SVG they travelled with the player's dot and were unreadable
  exactly when the pack was interesting. Gap to the **rider ahead** is the wheel
  to reach for and the reason to get in the draft; gap to the **leader** is the
  race. Smoothed with a 2 s EMA framed in time; the rider-ahead figure gets 1 m /
  2-tick hysteresis so two riders trading wheels does not flip the label; the
  leader gets none, because a change of leader is the event.
- **HUD:** `LAP n/6` top left, `P n/8` top right with the two gaps beneath, and a
  bottom bar of watts, km/h, grade and a three-chevron draft indicator.
- **One banner:** when a live attack latches and the attacker is **not** the
  player, show *"Attack! Shut it down"* for ~3 s, no button. Re-shown only on a
  new latch. This is the sole exception to "no new HUD chrome".
- **Overlapping riders read as a single dot, and that is accepted.** Pack size is
  not legible. Map improvements are their own future workflow — this slice does
  not attempt a fix.
- **No braking prompt, and no braking-zone indicator.** See non-goals.

### 11. Persistence

`buildRaceCommit` mirrors `buildCourseCommit` line for line. `raceResult?:
RaceResult` is added as an **optional** field on `RideCommit` and
`StoredRideOutcome`, so course rides are untouched for the same reason
`courseResult` was additive.

`freeRide: true`, `cracked: false`, `records: []`,
`workoutSignature: raceSignature(trackId)` with `RACE_SIGNATURE_PREFIX = "race:"`,
`workoutName` the track's name, and `countsAsCompletedRide` past the same 300 s
floor.

`cracked: false` for `buildCourseCommit`'s reason: the shortfall detector
measures against an interval's target and a race has none. A race is **not** a
course and does not reuse `CourseResult` — its splits are laps, not authored
segments.

**There is no course history card to reuse.** `app/(tabs)/history.tsx` renders
one generic `RideRow` for every ride. The change is one clause in `RideRow`:
where `raceResult` is present, the secondary line reads `3rd of 8` rather than
`Completed`.

### 12. The way in

**Ride hub card → `/race` → `/raceRide`.** A fourth real `RideCard` on the hub
(replacing the `__DEV__` "Race (prototype)" card), then a setup screen mirroring
`/course/[id]`: track name, 6 laps, 8 riders, a three-level difficulty selector,
and a Start that passes through `useStartRideGate`.

**No home-screen card.** `rideHub.tsx` documents itself as "the one way into
every ride type"; home's existing buttons already duplicate it, and a fourth
deepens exactly the duplication the Ride-tab rework was retiring.

---

## Rejected alternatives

These were live decisions, not strawmen. Each is recorded with what killed it.

### A burn discount, or any physics bonus, on attacks

**Rejected.** An attack is a *state*, not a bonus — the watts are the whole of
it. The `attacking` trait buys **bot reaction latency** and nothing else: the
pack chases just as hard, it simply starts later.

The version that had to be rejected explicitly was making bots chase *less hard*
against a skilled attacker. That is rubber-banding in a different hat: it makes
the player's skill change the bots' physiology rather than their information.
Latency is honest — a slower-reacting pack is still a pack riding its own
numbers.

Related and also rejected: scaling a bot's target %FTP by its traits. `cornering`
already shapes the sprint out of a corner by setting the target speed, so a
tactical cross-term would double-count it and make "what does +10 cornering buy?"
unanswerable.

### Rubber-banded difficulty

**Rejected in every form it was proposed**, and the ban is enforced at four
separate seams because it is the easiest thing to reintroduce by accident:

- Bot FTP scales off **player FTP at race start**, not off the player's position
  during the race.
- The %FTP bands per state are **fixed**, not difficulty-scaled — scaling them
  would be rubber-banding through the back door.
- The chase-decline roll is **budget × finish gravity only**. There is no "player
  too strong" term, and adding one would be the same mistake.
- A dropped rider gets **no mechanical relief**: no catch-up, no field sit-up, no
  early end. Loneliness is the punishment.

What replaces it is a stratified field, a match ceiling and an FTP multiplier —
all set before the flag drops, all recorded in the result, all falsifiable by the
headless harness.

### Pure-grade braking, with no model-side speed ceiling

**Rejected, and the measurement is what makes the rejection unarguable.** The
tempting design is to write a big grade and let the trainer's resistance be the
brake — no ceiling in the model, no divergence between felt and modelled speed.

It cannot work on this hardware. Grade onset is 1.66 s to watts and 2.25 s to
the legs, while at 40 km/h an 8 m-radius corner is 12.6 m of arc — about **1.1 s
of riding**. Actuation latency exceeds the duration of the corner itself. A
write-only brake would arrive after the corner was over, every corner, every lap.

Separating the two is what saves the decision: the model enforces the ceiling and
is always correct; the write exists only so the wall is felt, and is allowed to
be late. That factoring is also what makes the lead terms legitimate rather than
a hack — they are compensating an actuator, not steering the physics.

### A 10 Hz race clock

**Rejected.** Corner entry, exit and draft gaps genuinely need better than 1 s
resolution, and the obvious fix is to tick faster. But the trainer broadcasts
Indoor Bike Data at ~1 Hz, so a 10 Hz clock would be interpolating the same watts
ten times and *pretending* to a fidelity the sensor does not have — while
multiplying React re-renders by ten for a screen whose dots are already glided by
Reanimated.

Sub-stepping puts the fidelity where it belongs: inside the integrator, at
`RACE_SUBSTEP_SEC = 0.1`, with watts held constant across the sub-steps of a
tick. The reducer sees the truth about its input and still resolves a corner to a
tenth of a second.

The related trap — writing to the trainer at 10 Hz — is separately dead: Tacx
documents 4 Hz as a ceiling, and an overlapping control-point write is
**discarded rather than queued**, with the *newer* command being the one lost.

### Extending `courseReducer` rather than adding a fourth mode

**Rejected.** A race is superficially a course ride: distance, grade, virtual
speed, simulation mode. The temptation is a `riders` field and some conditionals.

It fails on the shape of the state, not on volume. `courseReducer` models **one**
rider against **expanded** segments and reports splits against authored
segments. A race models **eight** riders against a **wrapped** lap, needs
sub-stepping, needs a seeded PRNG cursor in state, and reports laps. Every one of
those is a change to the state's shape, not an addition to it — and each would
have to be guarded in the course path so course rides kept working.

The repo already answers this: one reducer per mode, `rideReducer`,
`courseReducer`, `freeRideReducer`. What *is* shared is shared properly — the
physics kernel `advanceVirtualSpeed`, the budget fold `updateBudget`, the clock
`useRideClock`, and the whole BLE write-safety layer. Sharing a function is
cheap; sharing a state shape is not.

Also rejected as part of the same question: making `Track` a kind of `Course`.
`courses/` carries GPX import, a catalog and a grade-cap policy that tracks do
not share, and a track's corner table has no analogue in a course.

### Drafting by modulating `cw` on the wire

**Rejected by measurement**, having been the plan of record. `cw` is not honoured
on the KICKR CORE: coast-down with grade control proven live gives an
open-vs-draft band-time ratio of 0.97 where the design wanted ~0.65, and a
speed-bin ratio of 1.00 ± 0.04 from 40 to 20 km/h.

Worth recording *why* this was believed for so long, because it will come back:
FTMS §4.16.2.18 requires a server to use the parameters sent but never requires
it to compute a drag term from `cw`, and there is **no capability bit and no
characteristic** reporting whether it does. A trainer that silently ignores `cw`
is indistinguishable at runtime from one that honours it. Compounding it, nobody
varies it in practice — Zwift pins `cw` at 0.51 and moves only grade, and
GoldenCheetah has shipped `cw = 0` for years through a scaling bug nobody
reported.

**One trainer, one measurement.** The working assumption is: do not rebuild this
on hope. If a second unit is ever measured and honours `cw`, that is a fresh
decision, not a resumption.

### A perceptual floor on the draft write

**Rejected.** The alternative to κ was writing at least 0.75 % whenever any
shelter exists, which makes draft feelable at every speed. It reintroduces the
fixed-offset trap exactly: 0.75 % at 20 km/h is ~38 W against ~12 W of real aero
saving, so the rider gets free watts up a hill. κ preserves the v² shape, so on
an 8 % ramp the draft is still a small trim. Reconsider only if κ alone tests
badly.

### Raising `MAX_SHELTER` above the 30–40 % aero band to buy feel

**Rejected.** It silently corrupts the model half — the gap curve, bot behaviour
and virtual speed all read it — so race outcomes would move in order to buy a
sensation. κ is confined to the write and falsifies nothing downstream.

### A spin-out penalty, or a finish-time penalty, for pedalling in the braking zone

**Rejected for the slice.** The ceiling already makes those watts wasted and
`updateBudget` already bills them as burn.

The finish-time version is rejected on principle rather than on cost: a mechanic
the rider cannot perceive in the moment has not landed, and a penalty revealed at
the results screen is that failure in its purest form — on-screen position during
the race would be lying, and it adds a second accounting system alongside the
ceiling. If a real cost is ever needed, the version to build is an **immediate
speed penalty** — exceeding a watts threshold inside the zone drops the ceiling
further, so the rider exits slower — because it is legible at the corner exit and
reuses the ceiling that already exists.

### Auto-closing a track that does not close

**Rejected.** The polyline is drawing; the 1-D distances are what the physics
rides. Auto-closing makes the map lie about the distances the rider is actually
riding, silently, by an amount nobody can see. The counter-argument — that
hand-closing a lap is too hard — did not survive contact: The Block closes at
0.000 m by construction.

### Expanding six laps of geometry

**Rejected.** A 24-row corner table, six overlapping copies of the same drawing,
and every bot-vs-bot gap calculation having to un-expand them again, because bots
on different laps need shared geometry. Wrapping is one modulo.

### Everyone on the start line

**Rejected**, along with its more sophisticated cousin. Eight riders at one point
leaves drafting, position and the map dots undefined for the opening seconds and
decides ties on float noise. The cousin — staggering for drafting while equalising
distance-to-go — makes two riders level on the road not level in the race, so the
HUD gap, the dots and the standings disagree with each other. The 1-D stagger
with an absolute finish is a real grid, and a real grid is a real handicap.

### Simulating stragglers to the line after the player finishes

**Rejected.** It would mean running `botTactics` in a race with no player left to
react to — a tactical state machine with an undefined input — for three cosmetic
numbers. `finishTimeSec: null` and a position by distance covered is honest.

### A `corner exit` bot state

**Rejected** in favour of an overlay. Corner exit is a modifier on whatever the
bot was already doing, not a mode it enters; as a state it would need transitions
back into all four others and would fight the attack machinery for control.

### Gap tolerance as the `drafting` trait

**Rejected.** It is the more physically honest story — air does not check your
licence — but it does nothing when the rider is already glued to a wheel, which
is where a crit rider spends most of the race. That makes the trait inert exactly
when it should be legible, and it couples the trait's value to the shape of the
gap curve, so neither could be tuned without the other. "Both at once" was
rejected because the trait's effect becomes a product of two curves and nobody
could say which constant to move after the first ride.

### Anchoring the skill curves on the baseline

**Rejected**, and it is rule 2 of the trait module. Requiring level 30 to feel
like a competent racer while keeping level 100 physically real forces
`lerp(A, 8.5, 0.3) = 6.5`, so `A = 5.64` and the entire sub-baseline range is
0.86 m/s² wide — easy bots would corner nearly as well as the player, and
difficulty would be left scaling on FTP alone. Anchoring on measured rider
extremes instead puts level 30 at 0.48 g on its own, which *is* a green racer.

### An adaptive-zoom or exaggerated race map

**Rejected for this slice.** The prototype carried a `__DEV__` ×1/×2/×4
exaggeration control purely to confirm that the honest version really is the
unreadable one — it is scaffolding for a question, not a shipped feature, and it
is deleted with the rest of the prototype. Overlapping riders reading as one dot
is **accepted as unresolved**; pack size is not legible and the slice does not
try to fix it. Map legibility is its own future workflow, and inventing a zoom
policy here would be building a feature no ticket asked for while the destination
question is still open.

---

## Where a ticket overruled the map

The map's charting decisions were taken before any measurement. Where a closed
ticket disagrees, **the ticket wins**. Each of these is a real correction, not a
clarification.

| Map decision | Overruled by | What changed |
|---|---|---|
| **2** — modules include `game/raceTrack` | [#9](https://github.com/Scott-Andermann/wattsUp/issues/9) | Track authoring, derivation, validation and geometry live in a new top-level `tracks/`, per CLAUDE.md's split of domain models from rules. `game/` keeps only `lapPosition`, the wrapped `courseTracker` analogue — renamed because `courseTracker.trackPosition` already uses "track" as a verb. |
| **4** — the spike is the brake | [#6](https://github.com/Scott-Andermann/wattsUp/issues/6), [#10](https://github.com/Scott-Andermann/wattsUp/issues/10) | Actuation latency (2.25 s to the legs) exceeds a corner's duration (~1.1 s). The decision survives only because it separates ceiling from write. Both spike and release now need lead terms, and `MIN_BRAKE_ZONE_SEC` inflates the model ceiling so there is a window to write into. |
| **7** — drafting modulates `cw`, model *and* wire | [#18](https://github.com/Scott-Andermann/wattsUp/issues/18), [#22](https://github.com/Scott-Andermann/wattsUp/issues/22), [#11](https://github.com/Scott-Andermann/wattsUp/issues/11), [#24](https://github.com/Scott-Andermann/wattsUp/issues/24) | The wire half is dead — `cw` is not honoured. The model half stands. Felt draft is a speed-scaled grade offset with a gain κ, a 0.5 % dead-band and a 2.0 % clamp, zeroed while the brake is armed. |
| **9** — trainer writes stay at the 1 s floor | [#19](https://github.com/Scott-Andermann/wattsUp/issues/19) | The 1 s floor is **gone**, landed in [#26](https://github.com/Scott-Andermann/wattsUp/pull/26). Writes are indication-gated with an 800 ms timeout and simulation converges desired → applied on full parameter equality, so a brake release cannot be silently discarded. Racing inherits this; **no new BLE write-safety work is in scope.** |
| **11** — no on-screen braking prompt | [#6](https://github.com/Scott-Andermann/wattsUp/issues/6) → [#15](https://github.com/Scott-Andermann/wattsUp/issues/15) → [#10](https://github.com/Scott-Andermann/wattsUp/issues/10) | Re-opened by the latency measurement, argued as terrain-not-instruction, then **parked** by the ridden verdict. Net effect: decision 11 stands as written. If an indicator is ever built it draws the *model ceiling window*, tracks the model rather than the felt wall, and must first settle whether it shows the physical braking distance or the scheduling lead — two lengths that are close at crit speed and diverge below it. |
| **12** — reuse the course history card | [#16](https://github.com/Scott-Andermann/wattsUp/issues/16) | There is no course history card. `history.tsx` renders one generic `RideRow`; `CourseSummary` is a post-ride screen. The change is one clause in `RideRow`. |
| **12 (bots)** — "no decline rolls" | [#13](https://github.com/Scott-Andermann/wattsUp/issues/13) | Re-opened deliberately. One sticky seeded chase roll at latency elapse, on budget × finish gravity. Not rubber-banding: no term reads the player. |
| **#9** — a ~18 m braking threshold | [#10](https://github.com/Scott-Andermann/wattsUp/issues/10) | Retired. That figure came from a placeholder µg ceiling. A free corner is **emergent** — free iff `v_target ≥ v_approach`. The ~26 m figure at baseline and 40 km/h is authoring guidance, not a constant. |
| **#16** — placeholder difficulty mapping | [#14](https://github.com/Scott-Andermann/wattsUp/issues/14) | Overwritten by the FTP multipliers, skill means and match ceilings in §8. `raceResult.difficulty` was recorded from day one so early races stay interpretable. |
| **#22** — draft dead-band 0.2–0.3 % | [#24](https://github.com/Scott-Andermann/wattsUp/issues/24) | Raised to **0.5 %**, quantised to 0.25 %. The placeholder sat below the bottom of the measured ladder — it would spend write budget on changes the rider provably cannot resolve. |
| **#8** vs **#16** — `RacingSkills` placement | resolved here | `utilities/types.ts`, because `RaceRider` lives there and carries skills. See §Type placement. |

One further correction, to the map's own framing: decision 2 calls racing "a
third ride mode" and #16 calls it "the fifth". Neither is right —
`rideReducer`, `courseReducer` and `freeRideReducer` already exist, so racing is
the **fourth reducer and the fourth ride-hub card**. Nothing downstream depends
on the number; it is corrected here so the plan's file list is not read against
the wrong count.

---

## Open questions and live risks

Recorded rather than solved. None blocks the plan.

**Risks that could make the mode feel broken:**

1. **Release jitter.** A 2.9 s spread on grade release; a late one leaves the
   wall standing into the exit sprint. `BRAKE_RELEASE_LEAD_SEC = 2.5` is a
   defensive guess and is the first constant to move after the first ride.
2. **Grade clamping.** A 9 % spike on the 8 % wall is 17 %, at the bottom of the
   16–25 % hardware-maximum band. Clamping is silent and unreportable. Only T4's
   zone can start on the wall, and only if the crest proves too short.
3. **T4's 30 m crest.** Adequacy rests on the untested assumption that the
   post-wall approach is well under pack speed. If it is not, the fix breaks lap
   closure and re-solves that whole side of the circuit.
4. **κ untuned.** Sized arithmetically, never ridden. Three races at κ = 1 / 1.5
   / 2.0 with κ = 1 as the control, preset and ranked afterwards.
5. **Everything is one trainer and one rider.** One belt-driven KICKR CORE, one
   person's perception session. The *ordering* of the perceptibility results is
   robust; the threshold values are not. None of it transfers to a motor-braked
   unit.
6. **Hardware write safety is Jest-green, not ride-proven.** #19's indication
   timing on real KICKR/Tacx firmware is still unverified. Ride a raise → release
   and a mid-sim reconnect when convenient; do not treat a green suite as
   write-safety proof.

**Questions the slice defers:**

- **Is `attacking` worth a trait at reaction-latency-only?** Parked. Kept for the
  slice on the strength of the threshold-vs-draft story — it moves a rider from
  "cannot escape unaided" to "just escapes", which is a real threshold rather
  than a smooth nudge — but only if that threshold is perceptible from a screen
  of moving dots. Revisit after a real race.
- **Bot personality beyond numbers** — an opportunist, a diesel, a wheelsucker.
  Map fog.
- **Whether a race feeds effort sets, the capacity bracket and course records.**
  A race is a hard ride and probably should, but the interaction with bot-driven
  pacing is unclear. `records: []` and `cracked: false` are the conservative
  default, not a settled answer.
- **The tuning pass after the first real ride.** Which constants move is
  unknowable until the trainer has been ridden. Expect a ticket.
- **Whether the model's virtual speed or the trainer's Indoor Bike Data speed
  drives the v² draft term.** Open on #22. The slice uses the model's virtual
  speed, because it is the same number the gap and the HUD are computed from and
  the single kernel is what keeps them consistent.

**One documentation gap to close.**
`docs/research/draft-grade-perceptibility.md` — the source for every number in
§5's dead-band, κ and perceptibility discussion — lives only on branch
`claude/draft-scaling-factor-a1f0cc` and is **not on `main`**. It must land
before or with the drafting task, or this spec cites a document that does not
exist.

---

## Constants

Every tuning number is exported and asserted, per `game/CLAUDE.md`. Nothing here
is inlined at a call site.

**`game/racingSkills.ts`**

| Constant | Value |
|---|---|
| `SKILL_LEVEL_MIN` / `SKILL_LEVEL_MAX` | 0 / 100 |
| `BASELINE_SKILLS` | `{ braking: 30, cornering: 30, drafting: 30, attacking: 30 }` |
| `CORNER_GRIP_AT_ZERO_MPS2` / `_AT_ONE_MPS2` | 3.4 / 7.8 |
| `BRAKE_DECEL_AT_ZERO_MPS2` / `_AT_ONE_MPS2` | 2.0 / 4.5 |
| `SHELTER_CAPTURE_AT_ZERO` / `_AT_ONE` | 0.55 / 1.00 |
| `REACTION_LATENCY_AT_ZERO_SEC` / `_AT_ONE_SEC` | 1.0 / 6.0 |

**`game/raceFormat.ts`**

| Constant | Value |
|---|---|
| `RACE_LAPS` | 6 |
| `RACE_FIELD_SIZE` | 8 |
| `RACE_SUBSTEP_SEC` | 0.1 |
| `ROLLING_START_SPEED_MPS` | 10 |
| `START_GRID_SPACING_M` | 2 |
| `PLAYER_GRID_SLOT` | 4 |
| `RACE_SIGNATURE_PREFIX` | `"race:"` |
| difficulty FTP multipliers | 0.88 / 0.98 / 1.08 |
| difficulty skill mean ± spread | 18±8 / 30±10 / 50±12 |
| difficulty match ceilings | 4 / 6 / 8 |
| ladder | captain ×1 (+10 % FTP, +2 ceiling) · midfield ×4 · weak ×2 (−10 %, −1) |
| `ATTACK_ROLL_MIN` / `_MAX` | 0.008 / 0.055 |

**`game/cornering.ts`**

| Constant | Value |
|---|---|
| `MIN_BRAKE_ZONE_SEC` | 3.0 |
| `BRAKE_GRADE_OFFSET_PCT` | 9 |
| `BRAKE_WRITE_LEAD_SEC` | 1.7 |
| `BRAKE_RELEASE_LEAD_SEC` | 2.5 |

**`game/drafting.ts`**

| Constant | Value |
|---|---|
| `MAX_SHELTER` | 0.4 |
| `DRAFT_FULL_GAP_M` | 1 |
| `DRAFT_ZERO_GAP_M` | 10 |
| `DRAFT_DEAD_BAND_PCT` | 0.5 |
| `DRAFT_QUANTUM_PCT` | 0.25 |
| `DRAFT_MAX_OFFSET_PCT` | 2.0 |
| `DEFAULT_DRAFT_GAIN_KAPPA` | 1.5 |

**`game/botTactics.ts`**

| Constant | Value |
|---|---|
| target bands, %FTP | sit 85–95 · cover 105–115 · attack 140–160 · chase 125–140 · cracked 65 |
| `COVER_GAP_M` / `SETTLE_GAP_M` | 6 / 3 |
| exit kick | +25–35 pp, ~4 s, cap 150 % |
| token pull | 105 % for ~10 s, handoff 85 % |
| `ATTACK_DETECT_PCT_FTP` / `_SEC` / `_PROXIMITY_M` | 140 / 3.0 / 10 |
| `ATTACK_END_PCT_FTP` / `_SEC` | 120 / 2.0 |
| `ATTACK_CAUGHT_GAP_M` | 3 |
| chase roll | `lerp(lerp(0.15, 0.95, m), 1.0, p²)` |

---

## Glossary additions

Each lands in the same commit as the code its citation resolves against, or
`scripts/__tests__/glossary-test.ts` fails.

| Term | Citation |
|---|---|
| **race** | `game/raceReducer.ts#initRaceState` |
| **field** | `game/raceFormat.ts#RACE_FIELD_SIZE` |
| **rolling start** | `game/raceFormat.ts#ROLLING_START_SPEED_MPS` |
| **grid slot** | `game/raceFormat.ts#PLAYER_GRID_SLOT` |
| **bot** | `game/botTactics.ts` |
| **racing skill** / **trait** | `game/racingSkills.ts#BASELINE_SKILLS` |
| **shelter** | `game/drafting.ts#MAX_SHELTER` |
| **draft gain** (κ) | `game/drafting.ts#DEFAULT_DRAFT_GAIN_KAPPA` |
| **braking zone** | `game/cornering.ts#MIN_BRAKE_ZONE_SEC` |
| **attack** | `game/botTactics.ts#ATTACK_DETECT_PCT_FTP` |

`track`, `element` and `corner` are already in the glossary from
[#25](https://github.com/Scott-Andermann/wattsUp/pull/25). **lap** still needs
adding, and `track` must continue to disambiguate against
`courseTracker.trackPosition`'s verb sense.

---

## References

- Research: `docs/research/ftms-simulation-mode.md` (spec behaviour, write
  rates), `docs/research/ftms-trainer-response.md` (measured latency, coast-down),
  `docs/research/software-simulated-draft.md` (the grade-offset technique),
  `docs/research/draft-grade-perceptibility.md` (**not yet on main** — dead-band,
  κ sizing).
- Prior spec: `docs/superpowers/specs/2026-08-02-control-point-write-safety-design.md`.
- Landed: [#25](https://github.com/Scott-Andermann/wattsUp/pull/25) (`tracks/`,
  race prototype screen), [#26](https://github.com/Scott-Andermann/wattsUp/pull/26)
  (control-point write safety).

# Race speed gates — design

**Date:** 2026-08-04
**Status:** approved, prototype
**Replaces:** the cornering slice of `2026-08-04-racing-mode-design.md` (§ speed ceiling,
braking zone, spike scheduling)

## Problem

Racing today models a corner as a **speed ceiling**: `speedCeilingMps` clamps the rider's
virtual speed to `sqrt(lateralGrip · r)` through a braking zone, and the 9% resistance spike
is only a *cue* fired alongside it. The rider cannot ride into or out of the clamp — the
model brakes for them whether or not they back off. Slowing down is something that happens
to the rider, not something they do.

A speed gate inverts that. Nothing clamps speed. The trainer ramps to a wall, and the rider
has to actually shed speed to a stated number before the wall comes off. Braking becomes an
input.

## Goals

- The rider must genuinely reduce speed to a per-corner target; resistance is the mechanism,
  not a cue alongside one.
- Bots are subject to the same gates through the same code path.
- An alert sound at the start of the ramp and a confirmation sound on release, both landing
  when the rider's legs feel the corresponding resistance change.
- The mechanic is legible enough to learn — the target and current speed are on screen while
  a gate is held.

## Non-goals

- Tuning gate numbers to a specific race feel. The values here are a starting point.
- A gate at every corner. Two live gates per lap is the target; see The Block below.
- Keeping `cornering` and `braking` as live traits. They go dead; see Consequences.
- Rendering gates on the race map.
- A feature flag. This is a prototype on a branch; the branch is the flag.
- Any change to commit, recording, or outcome shape.

## Vocabulary

- **speed gate** — a per-corner speed a rider must reach before the resistance wall releases.
- **wall** — the fixed 14% grade written while a gate is held, with draft cancelled.
- **arm point** — the distance before corner entry at which the wall lands on the legs.
- **lead** — `leadM`, the authored distance from the arm point to corner entry.
- **held** — the gate is armed and the target speed has not yet been reached.
- **free gate** — a gate the rider is already under on arrival, or whose projected hold is
  too short to render. No wall, no sounds.

## Authoring

The corner variant of `TrackElement` gains two fields. Radius keeps owning geometry and
drawing; it no longer determines speed.

```ts
{ kind: "corner"; r: number; turnDeg: number; pct: number; gateKph: number; leadM: number }
```

`deriveTrack` converts these onto `TrackCorner` as `gateSpeedMps` (kph ÷ 3.6, done once at
derive time so the physics never divides by 3.6) and `gateLeadM`.

### The Block

Gate speeds cannot be seeded from what the old ceiling produced. The ceiling was also
*shaping* approach speeds; with it gone, a solo rider at 250 W free-runs the lap at 39–50 kph,
and every physically-derived target except T1's sits above the speed the rider actually
arrives at. Two of the four gates would never bite.

The numbers below are tuned against a full-lap forward simulation of the model in this spec
— constant watts, no draft, `massKg = 93`, 0.1 s steps — so each gate holds for a useful
window at race power:

**Two gates fire per lap, not four.** Four braking-and-reacceleration cycles per 1200 m lap
is punishing to the point of being unrideable; two is a race. So only T1 and T2 are tuned to
bite. T3 and T4 keep the physically-derived speeds the old ceiling used and are free at every
realistic power — they stay authored so they can be tightened later without a code change.

| Corner | radius | gate | lead | arms at | hold at 250 W | hold at 400 W |
|---|---|---|---|---|---|---|
| T1 | 8 m | 18 kph | 95 m | 55.0 m, on the −5% | 5.6 s / 45 m | 8.0 s / 68 m |
| T2 | 18 m | 24 kph | 55 m | 393.6 m, back straight | 2.9 s / 24 m | 4.6 s / 41 m |
| T3 | 40 m | 48 kph | 25 m | 698.8 m, the flat | free | free |
| T4 | 12 m | 27 kph | 30 m | 1016.7 m, the crest | free | free |

Lap time lands at ~145 s at 250 W and ~121 s at 400 W, so a six-lap race is 12–15 minutes.

Three properties this set has, which a retune must preserve:

- **Every arm point clears the previous corner's exit**, so a gate never arms inside another
  corner. T4's is the tight one — its lead is exactly the 30 m crest.
- **T3 and T4 never wall.** T3's 48 kph sits above the ~43 kph a rider actually arrives at,
  and the 8% climb dumps the rider onto T4's crest at ~22 kph, under its 27 kph gate. Both
  arm free — no wall, no tones. This is the intended shape, not a gap to close.
- **At ~550 W both live gates overrun their lead**, and the wall carries into the corner and
  past it. That is the designed punishment for attacking into a braking zone, not a tuning
  failure.

T1 and T2 imply 2.5–3.1 m/s² of lateral acceleration, under the 4.72 m/s² the old ceiling
used at baseline; T3 and T4, being unchanged, still sit at ~4.4–4.7. So the two live gates are
game objects and the two free ones are physics leftovers. That is the trade taken when the
target became authored rather than derived, and it is why the free pair is worth keeping
authored rather than deleted.

`leadM` is the real tuning knob — see Risks.

## `game/speedGates.ts`

Pure. New module. One gate at a time per rider, carried on `RaceRider`:

```ts
gate: { cornerIndex: number; held: boolean } | null
```

Constants:

| Name | Value | Why |
|---|---|---|
| `GATE_WALL_GRADE_PCT` | 14 | The wall. **Absolute override**, not additive on terrain. |
| `GATE_ONSET_LATENCY_SEC` | 2.25 | Measured KICKR CORE: write → felt resistance. |
| `GATE_RELEASE_LATENCY_SEC` | 2.9 | Measured release spread. |
| `GATE_MIN_HOLD_SEC` | 1.0 | Below this a gate cannot be rendered; treat as free. |

State machine, evaluated per rider per substep against the position and speed already
reached:

- **Arm** — the next corner's entry is within `gateLeadM`. If speed is already at or under
  `gateSpeedMps`, or the projected hold is under `GATE_MIN_HOLD_SEC`, arm with `held: false`.
  Otherwise `held: true`.
- **Clear** — `held` and `speedMps <= gateSpeedMps` → `held: false`.
- **Disarm** — `!held` and past `exitDistanceM` → `null`.

A held gate blocks the next corner from arming, so "the wall persists past the corner until
met" falls out of the ordering rather than needing its own rule. A free gate still occupies
the slot, which is what stops the same corner re-arming on the way through.

The wall is absolute rather than additive because a gate authored on a descent must still be
a wall. Moot on The Block today — all four corners sit at 0% — and load-bearing the moment
one does not.

### `secondsToGate`

```ts
secondsToGate(watts, speedMps, gateSpeedMps, massKg): number
```

Holds `watts` constant and steps `advanceVirtualSpeed` forward at 0.1 s, at
`GATE_WALL_GRADE_PCT` with `cw = SIM_CW_KG_PER_M` (undrafted), until speed reaches the gate.
Reuses the real integrator, so the estimate and the truth are the same function.

Holding watts constant is not because watts barely matter — they matter more than first
assumed (see Risks). It is sound because the projection is re-evaluated every tick and only
has to be right over the last `GATE_RELEASE_LATENCY_SEC` of the hold. Measured at T1: from
the speed where the 250 W projection reads 2.9 s, a rider who slams to 450 W actually clears
at 4.2 s, and one who drops to 100 W clears at 2.3 s. So the misalignment band is about
−0.6 s to +1.3 s, and the +1.3 s end requires deliberately fighting the wall.

## Reducer

`speedCeilingMps` is gone. Nothing clamps speed. Per rider per substep:

```
wall     = gate?.held
gradePct = wall ? GATE_WALL_GRADE_PCT : gradeFor(track, distanceM)
cw       = wall ? SIM_CW_KG_PER_M : draftedCwKgPerM(gapM, skills)
```

That is the entire bot story — no new tactical state, no soft-pedal rule. Bots keep riding
their tactical watts and slow because the wall dominates. A bot that attacks into a corner
carries the wall out the other side, exactly as the player does.

## The model is defined at the legs; the write leads it

The player's speed is virtual — derived from measured watts and grade — so the model's grade
must track the grade the rider's legs actually feel, not the grade last written. Everything
below follows from that.

**Onset.** The arm point is where the wall lands on the legs. The write goes out
`GATE_ONSET_LATENCY_SEC` of travel earlier, and the alert tone plays with the write. The tone
therefore warns: the rider hears it, and ~2.25 s later the wall arrives. The model wall starts
at the arm point, so model and legs agree.

**Release.** Each tick while held, `secondsToGate` projects the clear. When it falls below
`GATE_RELEASE_LATENCY_SEC` the release write is sent, latched to fire once per gate. The
model holds until speed actually reaches the gate. The confirmation tone plays there — which
is also when the legs feel the release. Tone, felt release and model clear coincide.

This restores the ceiling-versus-write separation the previous design established, with the
model relocated from "what the ride is clamped to" to "what the legs feel".

Bots have no actuator and so use the arm point and the true clear directly, with no latency
terms. Player and bot *models* are therefore identical; latency touches only the write.

### Where each piece lives

The reducer owns gate state for every rider and knows nothing about latency. The write-side
leads are the player's alone and live in `useRaceSession`, backed by two pure helpers in
`speedGates.ts`:

| Piece | Owner |
|---|---|
| `gate` on each rider — arm, hold, clear, disarm | reducer, per substep |
| `wallWritePending(corner, distanceM, speedMps)` — is the arm point within `speedMps · GATE_ONSET_LATENCY_SEC` | pure, called by the hook |
| `secondsToGate(...)` | pure, called by the hook |
| release latch — fired once per gate, reset on disarm | `useRef` in the hook |

"Wall write active" is therefore `wallWritePending || gate.held`, minus the latch. That
single boolean drives the trainer write, the alert tone and the HUD cue; the model clear
drives the confirmation tone.

## Wire

`composeRaceGradePct` reads the player's gate off reducer state rather than recomputing it,
so model and trainer cannot disagree:

```ts
if (wallWriteActive) return { gradePct: GATE_WALL_GRADE_PCT, draftPct: 0 };
```

`crr` and `cw` are unchanged and still pinned. Shelter reported to the HUD is zero while the
wall is written.

## Audio

`hooks/useGateAudio.ts`, driven by the write-side edges above:

| Edge | Sound |
|---|---|
| wall write goes out | `assets/sounds/gate-arm.wav` |
| model clears the gate | `assets/sounds/gate-clear.wav` |

`expo-audio`, one `useAudioPlayer` per asset, `seekTo(0)` then `play()` so repeats on the
same lap are not swallowed. `setAudioModeAsync({ playsInSilentMode: true })` once at ride
start — a rider on a trainer will have the phone muted.

Free gates never enter `held`, so they are silent by construction.

Requires `npx expo install expo-audio` and a native rebuild. Silent placeholder WAVs are
committed so the bundle builds before the real assets land.

## HUD

`components/race/GateCue.tsx`, rendered while the wall write is active — so it appears with
the alert tone, ahead of the wall itself, and clears with the confirmation tone. Shows the
gate speed and the current speed, both in kph, using `HUD` / `HUD_MONO` constants. Nothing on
screen otherwise. The race map is untouched.

## Deletions

- `game/cornering.ts` and `game/__tests__/cornering-test.ts`
- `lateralGrip`, `maxDecel` and their four endpoint constants in `game/racingSkills.ts`, and
  the corresponding cases in `racingSkills-test.ts`
- the `speedCeilingMps` / `brakeArmed` call sites in `game/raceReducer.ts` and
  `hooks/useRaceSession.ts`, and the `BRAKE_GRADE_OFFSET_PCT` assertions in
  `hooks/__tests__/useRaceSession.test.ts`

## Consequences

**`cornering` and `braking` become dead traits.** Both are still generated per bot in
`generateField` and still live on `RacingSkills`, but nothing reads them. `shelterCapture`
(`drafting`) and `reactionLatency` (`attacking`) are the only live traits after this change.
They are kept rather than removed because reverting the prototype should not also have to
rebuild field generation. This is worth revisiting if gates stay: either give the traits a
role in the gate model, or drop them from the type.

**Corner radius no longer affects speed.** It drives the polyline and the arc length only.
Geometry and gate speed can now drift apart without anything complaining.

## Risks

**Watts inside the zone matter more than a back-of-envelope suggests.** Simulated at T1:
shedding to the gate takes 4.2 s / 31 m at 150 W but 8.0 s / 67 m at 400 W — the hold gets
~90% longer across the realistic band. Soft-pedalling under the wall is therefore a real
skill, not a formality, which is better for the mechanic than the flat wall first assumed.
It also means **`leadM` decides whether a gate is passable at the top of the watt range**,
and a lead that is too short is unrecoverable rather than merely expensive. The leads above
are sized against 400 W with margin; at ~550 W they are deliberately not enough.

**A surge after the release write has latched buys up to ~3 s of early relief.** The model
clears late while the legs are already free. Bounded and small, and the only way to cheat a
gate. Left alone for the prototype rather than adding re-arm flapping.

**`GATE_RELEASE_LATENCY_SEC = 2.9` errs towards early relief.** It is the measured spread, so
it aligns exactly, but any overestimate means the wall comes off before the gate is truly
met and the gate gets marginally cheaper. The previous design deliberately used 2.5 to
under-feel. Start at 2.9; drop it if gates feel soft.

## Rejected alternatives

**Skill-scaled gate speeds.** Keeping `cornerTargetSpeedMps(skills, r)` would have kept
`cornering` alive, but the player's skills are fixed at `BASELINE_SKILLS`, so the player's
gate would never change — the trait would only ever advantage bots. Authored numbers are
also directly tunable, which is what a prototype needs.

**Force-releasing the wall at corner exit.** Bounds the cost of blowing a gate, but a rider
who ignores the gate then pays almost nothing and the gate becomes advisory. Holding until
met makes the mechanic self-punishing without a penalty rule.

**Bots soft-pedalling into gates.** A tactical rule that cuts bot watts when a gate arms
would make races look more like real racing, but it makes bots strictly better at gates than
the player and adds a state to `botTactics`. Pure symmetry is both simpler and fairer.

**Delaying the confirmation tone instead of leading the release write.** Aligns the tone with
the legs without any projection, but the model has already cleared by then, so the rider is
told "clear" ~3 s after they were free to accelerate — a systematic penalty at every corner.

**Keeping a model speed clamp as a backstop.** Would guarantee corner speeds are physically
plausible, but the whole point is that the rider does the braking. A clamp underneath the
wall makes the wall decorative again.

## Testing

| File | Covers |
|---|---|
| `game/__tests__/speedGates-test.ts` | arm / hold / clear / disarm ordering; free gate on arrival; sub-`GATE_MIN_HOLD_SEC` gate is free; a held gate blocks the next from arming; `secondsToGate` agrees with a forward run of `advanceVirtualSpeed` |
| `game/__tests__/raceReducer-test.ts` | a rider under the wall decelerates and clears; a rider at attack watts still clears but later; nothing clamps speed anywhere |
| `hooks/__tests__/useRaceSession.test.ts` | composed grade is 14 absolute while the wall is written, draft zeroed; terrain plus draft otherwise |
| `hooks/__tests__/useGateAudio.test.ts` | alert on the write edge, confirm on the model clear, silence for a free gate, both replay on the next lap |

Factories from `game/testing/helpers.ts` throughout.

## Glossary additions

- **speed gate** — a per-corner speed a rider must reach before the resistance wall releases.
  `game/speedGates.ts#GATE_WALL_GRADE_PCT`
- **gate lead** — authored distance from the arm point to corner entry; the knob that decides
  whether a gate is passable. `tracks/types.ts#TrackElement`

Removed: **braking zone** (`game/cornering.ts#MIN_BRAKE_ZONE_SEC`).

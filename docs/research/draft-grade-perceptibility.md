# Draft-grade perceptibility (KICKR CORE)

Research for [issue #24](https://github.com/Scott-Andermann/wattsUp/issues/24). Complements
[`software-simulated-draft.md`](./software-simulated-draft.md) and
[`ftms-trainer-response.md`](./ftms-trainer-response.md).

Confidence labels match the sibling docs.

## Status

**Ridden 2026-08-03**, KICKR CORE, blocked ladder from `probe/protocol.ts`
(`DEFAULT_PROBE_CONFIG`: Δ = 0.5 / 0.75 / 1.0 %, two on/off pairs per direction per rung,
8 s holds, one sham per block, `cw`/`crr` pinned, flat baseline). One rider, one session.
Protocol and analysis rationale in
[`2026-08-02-cw-coast-down-probe-design.md`](../superpowers/specs/2026-08-02-cw-coast-down-probe-design.md)
— the same harness, retargeted.

## Summary — practical implications

1. **0.75 % is the lowest clearly perceptible grade step at ~40 km/h; 0.5 % sits at
   threshold.** 16/16 trials at ≥0.75 % were rated felt or maybe with zero "nothing";
   0.5 % split 3 felt / 3 maybe / 2 nothing (**Measured**). Absent the sham gate the rig
   would have recommended **0.75 %**.

2. **Set the hybrid dead-band at ~0.5 %, not the 0.2–0.3 % previously guessed in
   [`software-simulated-draft.md`](./software-simulated-draft.md) §2.** A 0.2–0.3 % write
   is below the bottom of the measured ladder — it spends grade-channel traffic and 4 Hz
   budget on a change the rider provably cannot resolve.

3. **The sham result does not void the ladder — the sham design is what failed.** 2/3 false
   positives fires the rig's `rate > 0.5` gate, but n=3 at a 12.5 % sham rate cannot
   discriminate, and the ladder's own internal ordering contradicts a guessing rider
   (below). Read the dead-band from the ladder; treat `recommendedDeadBandPct: null` as a
   rig artefact.

4. **Felt-tap latency is ~2.6–4.0 s with no gradient by step size** (**Measured**), against
   ~1.66 s write→watts / ~2.25 s write→legs (**Measured**, `ftms-trainer-response.md`).
   Small grade steps are recognised as *ambient load*, not as *events*. Draft Δg must be a
   slow-moving background term — low-passed, hysteretic — never a gap-tick-driven signal.

5. **Pure physics does not have the dynamic range to make draft feel like anything.** Full
   shelter at 40 km/h is ~0.95 % — barely over one just-noticeable step, so at κ=1 the whole
   shelter range from open road to wheel-sucking spans **~1.3 JND**, and below ~35 km/h it is
   entirely sub-threshold (**Calculated**). Physics-faithful draft is a binary present/absent
   sensation in a narrow corner of the state space and nothing at all elsewhere.

6. **Therefore: introduce a draft scaling factor κ on the wire term only.** See
   [Draft scaling factor](#draft-scaling-factor) — one tunable gain, κ=1 recovers pure
   physics, model/gap/HUD stay at κ=1 so decision 2's single kernel is untouched.

7. **κ is settled by racing, under blind conditions, on a falsifiable question.** Runtime
   value and recorded per ride, or the races are not comparable; κ=1 as control; judged on
   "can you tell when you lose the wheel without looking at the HUD?" See
   [Tuning κ in the first races](#tuning-κ-in-the-first-races). The sham result in this probe
   is the standing warning — a dial the rider can see is a dial the rider will rationalise.

---

## Raw result

Summary as pasted from the device (`probe/trace.ts` formatting):

```
Sham false-positive rate voids subjective ladder; dead-band not recommended.
Sham: 2/3 false positives (67%) — voids subjective ladder

−0.5%:  on felt=1 maybe=1 nothing=0 | off felt=0 maybe=1 nothing=1 | median felt on=2631ms off=—
+0.5%:  on felt=1 maybe=1 nothing=0 | off felt=1 maybe=0 nothing=1 | median felt on=2880ms off=3831ms
−0.75%: on felt=2 maybe=0 nothing=0 | off felt=2 maybe=0 nothing=0 | median felt on=3998.5ms off=3348.5ms
+0.75%: on felt=2 maybe=0 nothing=0 | off felt=1 maybe=1 nothing=0 | median felt on=3740ms off=3648ms
−1%:    on felt=2 maybe=0 nothing=0 | off felt=1 maybe=1 nothing=0 | median felt on=2839ms off=3248ms
+1%:    on felt=2 maybe=0 nothing=0 | off felt=2 maybe=0 nothing=0 | median felt on=3072.5ms off=2865ms

Lost writes: none
```

**Lost writes: none** — the control-point round trip held for every write in the session, so
the trace is complete and the numbers are not partial (**Measured**). This also re-confirms
the write-safety work from [#26](https://github.com/Scott-Andermann/wattsUp/pull/26) under a
24-write ladder.

The paste does not carry rider mass or the actual held speed. Watt equivalents below therefore
use the sibling doc's assumption — m = 93 kg (85 + `BIKE_MASS_KG`), `SIM_CW_KG_PER_M` = 0.4,
target ~40 km/h — and are **Calculated**, not measured.

---

## Reading the ladder

Collapsed by rung, both directions and both legs:

| Rung | felt | maybe | nothing | n | Verdict |
|---|---|---|---|---|---|
| 0.5 % | 3 | 3 | 2 | 8 | **At threshold** — coin-flip |
| 0.75 % | 7 | 1 | 0 | 8 | **Clear** |
| 1.0 % | 7 | 1 | 0 | 8 | **Clear** |

On-legs only (stepping onto ±Δg — the case the design actually cares about):

| Rung | − direction | + direction |
|---|---|---|
| 0.5 % | felt 1 / maybe 1 | felt 1 / maybe 1 |
| 0.75 % | felt 2 | felt 2 |
| 1.0 % | felt 2 | felt 2 |

Three things make this credible despite n=2 per cell:

- **It is monotone.** 50 % → 100 % → 100 %, with no inversion. A textbook psychometric shape.
- **It is symmetric.** The + and − directions agree at every rung. Relief (draft entry) and
  load (draft exit) are equally detectable, which is what the hybrid write needs — draft is a
  bidirectional term, and an asymmetry would have forced separate thresholds.
- **Every "nothing" rating in the entire session is at the bottom rung.** Both of them, both on
  off-legs. A rider pressing indiscriminately would scatter "nothing" across rungs or never use
  it. That the only two land at 0.5 % is internal evidence of discrimination.

**Answer: 0.75 % clear, 0.5 % at threshold** (**Measured**, single rider, single session).

## Reading the sham

The rig voided the ladder on `2/3 false positives`. That verdict should not be accepted:

- **n = 3.** The 95 % interval on 2/3 runs roughly 12–98 %. `voidsSubjective: rate > 0.5`
  (`probe/analysis.ts:153`) is a hard gate on a statistic with no discriminating power at this
  sample size. One trial the other way and it does not fire.
- **Sham rate was 12.5 %** — 3 shams against 24 real steps, each sham always the *last* trial
  of its block, immediately after eight consecutive real changes on an 8 s metronome. The
  optimal rider strategy under that base rate is to press. This measures expectancy bias, not
  credulity.
- **Carryover is plausible.** Holds are 8 s; measured actuation is ~1.66 s to watts / ~2.25 s
  to legs, and felt-tap medians here run 2.6–4.0 s. A sham window opening on the tail of a
  ±1 % off-leg return can carry a genuine residual percept.
- **Speed drift is a real confound, not an illusion.** The rider holds ~40 km/h by feel in a
  fixed gear. In simulation mode resistance scales with v², so self-induced speed change *is* a
  felt resistance change. A sham window is not a no-change window on the rider's side.

The sham was well-formed in one respect worth keeping: it writes a `cw` change (0.40 → 0.26)
rather than a repeated payload, so it is a real, differing 0x11 write that should produce no
resistance change — valid precisely *because* `cw` is dead on this unit (**Measured**, #18).
That premise held; the ladder's own consistency says so. What failed was rate and placement.

**Conclusion: the sham gate is uninformative here, and `recommendedDeadBandPct: null` is a rig
artefact.** The ladder stands on its own ordering.

## Reading the latency

Felt-tap medians, write → FELT IT:

| Rung | on-leg | off-leg |
|---|---|---|
| 0.5 % | 2.63 / 2.88 s | — / 3.83 s |
| 0.75 % | 4.00 / 3.74 s | 3.35 / 3.65 s |
| 1.0 % | 2.84 / 3.07 s | 3.25 / 2.87 s |

Two observations:

- **No gradient by magnitude.** A 1.0 % step is not recognised faster than a 0.5 % one; the
  slowest cell is 0.75 %. Within this noise, recognition time is flat at ~3 s across the whole
  range the draft term can occupy.
- **~1–1.8 s of human time sits on top of actuation.** Actuation is ~2.25 s to legs
  (**Measured**); medians here are ~2.6–4.0 s. These are upper bounds — the tap is the
  instrument and Indoor Bike Data arrives at ~1 Hz.

**Design consequence (answers Settle item 3): no.** Small grade steps are *not* usable on the
~1.7 s corner-spike timescale. The spike works because it is 8–10 % — an unmistakable event.
A sub-percent draft step is not resolved as an event at all; it is felt as the load having
changed, several seconds later. Draft Δg must therefore be low-passed and hysteretic, and must
never try to render a discrete gap event. It is a background term.

---

## Draft scaling factor

### The problem the measurement exposes

Sizing draft from
\(\Delta g\% = f\cdot 50\cdot c_w\cdot v^2/(m g)\) (**Calculated**, `software-simulated-draft.md`)
against the measured 0.75 % clear rung:

| Speed | Δg at 35 % shelter, κ=1 | vs 0.75 % clear rung |
|---|---|---|
| 20 km/h | 0.24 % | **invisible** |
| 30 km/h | 0.53 % | below threshold |
| 35 km/h | 0.73 % | at threshold |
| 40 km/h | 0.95 % | ~1.3 × clear rung |
| 45 km/h | 1.20 % | ~1.6 × clear rung |

Even at maximum shelter (40 % aero) the term only clears 0.75 % above **~33 km/h**
(**Calculated**). Below that, physics-faithful draft is unfeelable at any gap.

Worse, at crit speed the *whole* shelter range is about one perceptible step wide. Half-shelter
at 40 km/h is ~0.47 % — under threshold. So at κ=1 the rider cannot distinguish sitting third
wheel from sitting in the gutter; they can only distinguish full shelter from none, and only
above ~35 km/h. **Pure physics gives a binary, not a gradient.**

| | Full shelter at 40 km/h | JND steps across the shelter range |
|---|---|---|
| κ = 1 | 0.95 % | ~1.3 |
| κ = 2 | 1.89 % | ~2.5 |

### The recommendation

Apply a tuned gain to the **written** draft term only:

```
Δg_draft_model = −s · f_max · 50 · c_w · v² / (m g)      // physics — owns gap, HUD, bots, virtual speed
Δg_draft_wire  = clamp(κ · Δg_draft_model, −Δg_max, 0)   // feel — what the legs get
```

- **κ ≈ 1.5–2.0** as the starting value, ridden and retuned. κ = 1 is exactly today's pure
  physics, so this is a strict generalisation and is falsifiable by a later ride.
- **Δg_max ≈ 2.0 %.** At κ=2 and 40 % shelter the raw term reaches 2.74 % by 45 km/h; the clamp
  binds above ~42 km/h and keeps the draft term at **≤ ¼ of the 8–10 % corner spike**
  (**Calculated**), so additive composition on the one grade field stays spike-dominated —
  the safety argument from `software-simulated-draft.md` §4 survives the gain.
- **Dead-band ~0.5 %** on the written value, per the ladder. At κ=2 the term clears that band
  from ~20 km/h up, so the hybrid actually writes across the speed range a race uses rather
  than only at crit pace.

### Why a scalar gain and not something cleverer

- **It preserves the v² shape.** Decision 5 rejected a *fixed* offset because one tuned at crit
  is absurd on a ramp. κ scales the curve, it does not flatten it: on an 8 % climb the draft
  term is still a small trim, matching aero genuinely vanishing. The objection decision 5 raised
  stays answered.
- **It is one number.** No new curve, no new config surface, no per-speed table. Simplicity rule.
- **κ = 1 is the null hypothesis.** The tuning is visible and reversible rather than smeared
  into the physics constants.

**Rejected: a perceptual floor** (write at least 0.75 % whenever any shelter exists). It would
make draft feelable at all speeds, but it reintroduces decision 5's fixed-offset trap exactly —
0.75 % at 20 km/h is ~38 W against ~12 W of real aero saving, i.e. a climb where sitting in
feels like a different mountain. Reconsider only if κ alone tests badly.

**Rejected: raising `f_max` above the 30–40 % aero band instead of adding κ.** That silently
corrupts the model half — gap curve, bot behaviour and virtual speed all read `f_max` (#11), so
the race outcome would move to buy feel. Keeping the gain wire-only is the whole point.

### The trade this accepts, stated plainly

At κ > 1 the legs feel more relief than the model grants in speed. A rider sitting in gets the
race outcome physics says they get, but the sensation of a stronger tow. That is a deliberate
arcade choice and should be recorded as one: κ affects only the resistance write, never
positions or gaps, so nothing downstream of the single kernel is falsified. The failure mode to
watch on the tuning ride is draft feeling *too* cheap relative to the gap being held — which is
why the recommendation is 1.5–2.0 and not 4.

---

## Answers to Settle

1. **Are ~0.5 / 0.75 / 1.0 % steps perceptible at ~40 km/h while pedalling?**
   0.75 % and 1.0 % yes, unambiguously and in both directions (16/16 felt-or-maybe, zero
   "nothing"). 0.5 % is at threshold — detected about half the time (**Measured**).

2. **Recommended hybrid dead-band?**
   **0.5 % grade**, ≈ 50 W at 40 km/h on the 93 kg model (**Calculated**). Write Δg_draft only
   when it moves ≥ 0.5 % from the last written value; quantise to 0.25 %. This supersedes the
   0.2–0.3 % placeholder in `software-simulated-draft.md` §2, which is below the bottom of the
   measured ladder.

3. **Is onset usable on the ~1.7 s spike timescale, or mush?**
   **Not usable as an event.** ~3 s to recognition with no dependence on step size. Not mush —
   the change is reliably felt — but it lands as a change in ambient load, seconds late. Draft
   Δg is a low-passed background term; the ~1.7 s lead machinery belongs to the spike alone.

4. **Non-goals.** Held: no `cw` retest, no second trainer, no draft write path implemented here.

## Tuning κ in the first races

κ is sized here, not measured. It is settled by riding, and the ride that settles it is a feel
comparison against a bot — **not** a re-run of this ladder. The threshold is already good enough
to size the dead-band, and κ makes the exact figure non-critical, so sharpening 0.5 % vs 0.75 %
buys little.

Three things must be true before the first tuning race, or the sessions are not comparable to
each other and the exercise evaporates:

1. **κ is a runtime value, not a `const`.** Settings → Devices alongside the simulated trainer,
   `__DEV__` only. Deliberately **not** a user-facing slider — a shipped κ control is a
   difficulty setting in disguise, and nothing in #22 or #11 asks for one.

2. **κ is recorded in the ride commit.** `buildRideCommit` builds from reducer state, so κ has
   to live in that state to reach the record. One number. Without it, race *n* and race *n+1*
   are unrelated data points and no comparison is possible after the fact — which is the whole
   reason to tune across races rather than within one.

3. **Ride κ = 1 / 1.5 / 2.0, with κ = 1 as the control.** Without a control the middle value
   wins by default. Expect the control to feel like **no trainer-side draft at all** across much
   of the race: at κ = 1 the term only clears the 0.5 % dead-band above ~35 km/h at 35 % shelter
   (**Calculated**, table above). That is the finding, not a bug — record it as the baseline
   rather than debugging it.

### Blind, and on a falsifiable question

The sham result in this very probe is what an 8 s expectancy metronome does to a motivated
rider: 2/3 false positives from someone who was, by the ladder's own ordering, discriminating
correctly. That rider is the same person who will be turning the κ knob, in a race, while
knowing which way it points. **A dial you can see is a dial you will rationalise.**

- **Preset κ per race; do not adjust mid-ride.** Rank the races afterward.
- **Judge on "can you tell when you lose the wheel without looking at the HUD?"** — not on "does
  it feel like a draft", which has no answer. Detectability and gradation are exactly what κ
  buys, and that question has a yes/no.
- **Expect ~3 s of lag in the answer** (**Measured**, latency table above). Losing the wheel
  will not register as an event; it registers as the load having changed, seconds late. Judging
  κ on immediacy would be judging it on something the actuator cannot deliver at any gain.

## Follow-ons

- **If the ladder is ever re-run**, fix the sham: ~30 % sham rate, shams interleaved at random
  rather than always block-terminal, ≥12 s holds so actuation settles, and replace the
  `rate > 0.5` gate in `probe/analysis.ts` with a hit-rate-vs-false-alarm comparison per rung.
  A hard void gate on n=3 discards a good ladder.
- **Virtual speed vs Indoor Bike Data speed** for the v² term when the two diverge — still open
  from #22, and κ does not resolve it.
- **Second rider.** Every number here is one person's session. The *ordering* is robust; the
  threshold value is not.

## Sources

- This ride — `probe/protocol.ts`, `probe/analysis.ts`, summary pasted above (**Measured**).
- [`software-simulated-draft.md`](./software-simulated-draft.md) — Δg sizing, hybrid packaging,
  decisions 2 / 5 / 7 context ([#22](https://github.com/Scott-Andermann/wattsUp/issues/22)).
- [`ftms-trainer-response.md`](./ftms-trainer-response.md) — grade latency ~1.66 s / ~2.25 s,
  spike strength, `cw` not honoured ([#18](https://github.com/Scott-Andermann/wattsUp/issues/18)).
- [`game/coursePhysics.ts`](../../game/coursePhysics.ts) — `SIM_CW_KG_PER_M`, `SIM_CRR`,
  `BIKE_MASS_KG`, `advanceVirtualSpeed`.
- [Issue #24](https://github.com/Scott-Andermann/wattsUp/issues/24) — question and Settle list.
- [Issue #11](https://github.com/Scott-Andermann/wattsUp/issues/11) — owns the shelter fraction
  the model half reads; κ deliberately does not touch it.

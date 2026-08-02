# FTMS trainer response — measured

The empirical half of [issue #6](https://github.com/Scott-Andermann/wattsUp/issues/6).
[`ftms-simulation-mode.md`](./ftms-simulation-mode.md) (issue #7) says what is *specified*;
this file says what a real trainer in this room actually did.

**Status: measured on one trainer (KICKR CORE).** The grade half of #6 is answered and is worse
than decision 4 assumed. The `cw` half is also answered: **`cw` is not honoured** — settled by
the coast-down ride for [#18](https://github.com/Scott-Andermann/wattsUp/issues/18) on
2026-08-02. Decision 7 (drafting by `cw` modulation) does not survive on this hardware.

## Method

`probe/protocol.ts`, roughly seven minutes, in this order:

| Phase | What it does | What it answers |
|---|---|---|
| `warmup` | 90 s at 1 % | gets the rider to a speed where the drag term is not negligible |
| `gradeLatency` | 6 × (8 % for 8 s → 1 % for 8 s), rider taps on each change | onset latency, release latency, consistency |
| `gradeSpike` | 3 × (settle 20 s → 14 % for 8 s), rider taps and rates | is the brake decisive or mushy |
| `cwProbe` | grade pinned at 2 %, `cw` alternating 0.40 / 0.26 every 12 s | is `cw` honoured at all |
| `alternation` | 6 × (14 % / 1 % at 3 s) | does rapid spike-release lag, queue or drop |
| `writeRate` | 12 writes each at 1000 / 500 / 250 / 125 / 60 ms | minimum safe interval between sim writes |

Grade tops out at 14 % deliberately. Research §4 notes trainers cluster at a 16–25 % rendered
maximum and that clamping is silent, so a spike designed to be "as big as possible" would make
the result trainer-dependent in a way the trace could not detect.

Every write carries a payload different from the one before it, so a dropped write cannot hide
behind duplicate suppression. Writes are issued on schedule and *not* awaited before the next
is scheduled — at the fast rungs, overlapping a procedure is the thing under test.

## Results

Fill one block per trainer. Research §"What generalises" is explicit that none of this
generalises between trainers or even firmware versions, so a single block is not an answer to
the ticket — run at least one belt/eddy-current direct-drive and one motor-braked unit.

### Trainer: Wahoo KICKR CORE — _(firmware not recorded, rider mass in trace)_

Date: 2026-08-02 · Trace: on-device only; summary transcribed to this file

| Measurement | Value | Note |
|---|---|---|
| Grade onset, write → felt | **2248 ms** median, 1399–2682, n=9 | includes rider reaction time |
| Grade release, write → felt | **2256 ms** median, 548–3433, n=6 | no asymmetry in the median; spread is 2.6× onset's |
| Grade onset, write → watts | **1659 ms** median, 686–1781, n=7 | 2 of 9 steps produced no sustained deviation inside 6 s |
| Spike decisive / mushy / nothing | mushy, decisive, decisive | rider pedalled through all three |
| Speed at spike | 23.7 / 25.4 / 24.5 km/h | well under crit speed — see caveat below |
| Speed shed in 6 s | 12.3 / 15.8 / 12.6 km/h | ~24 km/h down to ~10 |
| Peak deceleration | 3.43 / 4.14 / 4.09 km/h/s | 0.95–1.15 m/s² |
| `cw` 0.40 → 0.26, Δ watts (pedalled, #6) | **−38.3 W** | void — rider drift; superseded by coast-down |
| Cadence match across the `cw` halves | 78 → 78 rpm | gate passed; still void (see below) |
| `cw` honoured? | **no** — see coast-down section | coast-down on same trainer, same day |
| First rung with rejected writes | **none** — clean at 1000/500/250/125/60 ms | 12 writes per rung |
| Round trip at the slowest rung | 159.5 ms median / 354 ms max (1000 ms rung) | fastest rung was *quicker*: 101 / 220 ms |
| Lost writes (no ack, no error) | **none** | across the whole ride, including alternation |

Alternation: 6 spikes, 0 rejected, 0 lost, power response 1209.5 ms median (728–1691, n=2).

## What the numbers decided

### Grade actuation is far slower than decision 4 assumed — braking must become predictive

[#8](https://github.com/Scott-Andermann/wattsUp/issues/8) sized the baseline braking zone at
~1.25 s. Measured onset is **1.66 s to watts and 2.25 s to the legs**. The brake lands after
the braking zone has already ended.

Worse for cornering specifically: at 40 km/h a 90° turn of the 8 m radius `The Block` uses is
12.6 m of arc, about **1.1 s** of riding. *Actuation latency exceeds the duration of the corner
itself.* A grade spike can never be a corner cue on this hardware.

This does not kill decision 4, because of how decision 4 was written: the model enforces the
speed ceiling and the write exists only so the wall is *felt*. That separation is what saves
it. What must change is timing — **both the spike and the release need a lead term of roughly
1.7 s**, issued against the known upcoming corner rather than against the rider's current
position. The spike goes out before the rider reaches the braking point; the release goes out
before the apex.

The residual risk is jitter, not lag. Onset varies over a 1.1 s band (write → watts), which at
11 m/s is **±6 m of track** against the ~18 m braking threshold
[#9](https://github.com/Scott-Andermann/wattsUp/issues/9) found. That is a third of the zone.
Release is worse: a 2.9 s spread means a late release can leave the wall standing well into the
exit sprint, punishing exactly the "stop pedalling, then sprint out" line decision 4 wants to
reward. **Release jitter is the single most likely thing to make the mode feel broken.**

The second mitigation is an **on-screen braking-zone indicator**, which re-opens decision 11's
"deliberately no on-screen braking prompt". The re-open is warranted because decision 11 assumed
a faithful actuator: what it rejected was a *prompt* instructing the rider to brake, and that
rejection still holds under decision 4's automatic braking. What latency creates is a different
need — for ~1.7 s the model is slowing the rider while the legs feel nothing, and then a wall
arrives after the model has released. An indicator reconciles the felt world with the modelled
one, and gives the rider the anticipation that makes a lead-term spike read as correct rather
than arbitrary. Design notes: draw the zone as **terrain on the lap map** rather than as an
instruction, since it is derived from track geometry and the rider's `braking` skill; track the
**model**, not the felt wall, so it lights before the resistance arrives; and keep it
**toggleable through the slice**, or decision 11's real question — whether the physics is good
enough on its own — can no longer be answered.

### The brake is strong enough, and extrapolates to crit speed

Peak deceleration of 0.95–1.15 m/s² *while pedalling*, taking the rider from ~24 km/h to ~10
in six seconds, is not mush. Two of three repeats were rated decisive.

The figures are consistent with a plain retarding-power model — at 14 % the gravity term is
`m·g·0.14·v` and the drag term `0.5·cw·v³`, and deceleration is
`(P_retard − P_rider)/(m·v)` — which reproduces the measured ~1.1 m/s² at 24 km/h. Because the
model checks out, it extrapolates: at 40 km/h the same spike is worth roughly **1.4 m/s²**, so
shedding 10 km/h into a corner takes about 1.9 s, covering **~19 m** as the rider slows. That
sits right on #9's 18 m threshold. Marginal, not hopeless — but it is an extrapolation, and
rider mass was not
recorded alongside the summary, so treat it as a sizing estimate and not a measurement.

### The first `cw` attempt was void — the coast-down resolved it

The pedalled `cwProbe` at ~23 km/h measured Δ −38.3 W where an honoured `cw` predicts ~+18 W.
Rider output drifted 180 → 219 W across the halves, so **effort drift was more than double the
effect.** That ride did not answer decision 7. Encoding on our side is fine
(`cw * 100` into a uint8); the measurement method was wrong.

The coast-down protocol for #18 removed the rider. Same trainer, same day. Answer below.

### Write safety is a clean result, with one caveat about what was proven

No write was rejected and none was lost, at every rung from 1000 ms down to 60 ms, including
the rapid spike/release alternation. Round trips ran 101–167 ms median, 354 ms worst.

The caveat: research §5 notes we use **write-with-response, which serialises at the ATT layer**.
The 60 ms rung completed with a 101 ms median round trip — slower than its own interval — so
those writes were queued by our own stack and handed to the trainer one at a time. The honest
claim is therefore *"no command was lost or rejected when offered at up to 16 Hz"*, **not**
*"the trainer tolerates overlapping control-point procedures"*. The `Procedure Already In
Progress` path [#19](https://github.com/Scott-Andermann/wattsUp/issues/19) is built around was
never exercised, because our own transport prevented it.

For racing this is still the answer that matters: **the 1 s floor in
`SIM_WRITE_MIN_INTERVAL_MS` is far more conservative than it needs to be**, and a 4 Hz
enter/leave pair is comfortably inside what this trainer answered cleanly. #19's retry
machinery is not contradicted — one clean ride is not evidence that a release can never be
lost, and a lost release is unrecoverable by design.

## Coast-down: `cw` is not honoured

Date: 2026-08-02 · Trainer: Wahoo KICKR CORE · Rider mass: 85 kg · Trace:
`probe-2026-08-02T18-36-48-137Z.jsonl` · Protocol: `probe/` coast-down (#18)

Six coasts, counterbalanced open / draft / control / control / draft / open. Common band
28.1 → 7.3 km/h (grade spin-ups only peaked ~28 km/h). Lost writes: none.

| Signal | Value | Reading |
|---|---|---|
| Grade control band time | ~10 s vs ~20 s open | **live** — trainer renders sim resistance while freewheeling |
| Control bin decel @ 25 km/h | 2.54 vs 1.09 km/h/s open | confirms control |
| Open vs draft band time | 20.3 s vs 21.0 s (ratio 0.97) | **no `cw` split** — design wanted ~0.65 |
| Open vs draft bin decel 40→20 | ratio 1.00 ± 0.04 at every bin | **no `cw` split** |
| Printed full-coast decay ratio | 1.443 (threshold 1.15) | **artefact** — 1/v fit over near-zero speeds + within-session drift |
| Decay fit clipped to 40→20 km/h | ratio ≈ 1.03 | effect disappears in the cw-sensitive band |
| Fit residual | 0.04–0.11 s/m | **flywheel-derived** speed (model-derived would be ~1e-6) |
| Pedalled fallback Δ watts | −30 W, speed 40.6 → 45.6 | wrong sign; speed unmatched — ignore |

**Verdict: `cw` is NOT HONOURED on this device.** The control leg proves the freewheel path is
live, so a flat open-vs-draft result is a negative answer about `cw` specifically, not a void
measurement. The printed HONOURED line from the probe summary must not be transcribed as the
finding — the stopwatch and bin signals the design called unmissable both say open ≈ draft.

**Decision 7 is dead on this hardware.** Drafting cannot be rendered by modulating the `cw`
field the trainer ignores. Shelter remains a model-only quantity unless the app invents another
actuator (speed differential, negative grade, or similar) — that research is a follow-on ticket.

## What is still open

- **A second trainer.** Everything above is one KICKR CORE — a belt-driven unit. Research
  "What generalises" is explicit that none of it transfers to a motor-braked trainer. Treat
  "not honoured" as the working assumption until a second unit is measured; do not rebuild
  decision 7 on hope.
- **Software-simulated draft** — how to make shelter *felt* without `cw`
  ([#22](https://github.com/Scott-Andermann/wattsUp/issues/22)).
- **Firmware version** was not carried into the coast-down summary; rider mass (85 kg) is in
  the raw trace.

# Refocusing the FTMS probe on `cw` — coast-down

Design for [issue #18](https://github.com/Scott-Andermann/wattsUp/issues/18): does the trainer
honour `cw` at all? Supersedes the `cwProbe` phase built for
[#6](https://github.com/Scott-Andermann/wattsUp/issues/6), which was ridden on 2026-08-02 and
came back **void** — see `docs/research/ftms-trainer-response.md`.

## Problem

Decision 7 of the racing map — drafting rendered by modulating `cw` — rests on the trainer
computing a drag term from the `cw` field. FTMS exposes no capability bit for it, so a trainer
that ignores `cw` is indistinguishable at runtime from one that honours it. It has to be
measured on hardware.

The first attempt measured the wrong thing well. `cwProbe` pinned grade at 2 %, alternated `cw`
0.40 / 0.26 every 12 s, and compared mean watts at matched cadence. At the 23 km/h the ride
actually reached, an honoured `cw` is worth roughly 18 W. The rider's own output drifted from
180 W to 219 W across the two halves — **a confound at least as large as the entire effect, and
more than double it under the figures the research doc records.** The measured delta came out at
−38 W, the wrong sign entirely. The cadence gate (78 vs 78 rpm)
passed, because matched cadence pins the operating point only if the gear is fixed, and even
then it does not pin torque.

Riding the same phase faster would raise the signal to ~96 W but leaves the confound in place.
The design fault is deeper than the speed: **it measures a modest effect through a rider.**

## Goals

- Determine whether the trainer's rendered resistance responds to `cw` at all, by a method
  whose signal is large compared with every confound in it.
- Distinguish a genuine "`cw` ignored" from "the measurement method does not work on this
  trainer" — on the bike, during the ride, not afterwards.
- Quantify how the effect scales from crit speed down to climbing speed, since drag is cubic
  and shelter may effectively vanish on a ramp even if `cw` is fully honoured.
- Establish whether the trainer's reported speed is flywheel-derived or model-derived.
- Make raw traces retrievable off the device, so findings stay re-interpretable.

## Non-goals

- Re-measuring the grade half of #6. Onset latency, spike deceleration, rapid alternation and
  the write-rate floor are answered and recorded; that code is deleted here.
- A second trainer. The rig runs against whatever is paired. If only the KICKR CORE is
  reachable, the research doc says so.
- Fixing the drag-convention disagreement found while writing this spec — filed as
  [#21](https://github.com/Scott-Andermann/wattsUp/issues/21). It does not affect this
  measurement, which is built on ratios.
- Any change to `game/`, `services/` or the ride pipeline. `probe/` stays throwaway.

## Approach: remove the rider

Spin the flywheel to ~40 km/h, stop pedalling, and compare the speed-decay curve at `cw` 0.40
against `cw` 0.26. A coasting flywheel has no effort drift, no gear, no torque, and no rider.

The separation is not subtle. For a pure drag decay, `m·v·dv/dt = −k·v³`, which integrates to
`1/v = 1/v₀ + k·t/m`. Taking an effective mass of ~80 kg and coasting 40 → 25 km/h:

| `cw` | time through the band |
|---|---|
| 0.40 | ~11 s |
| 0.26 | ~17 s |

That is six seconds of separation, visible on a stopwatch. (Both figures double if the FTMS
field carries the ½ρ factor — the open question in #21. It does not matter here: everything
below is built on the *ratio* between legs, which is convention-independent.)

### The trap, and the control leg

If the trainer sheds resistance while freewheeling, the two curves come out identical — which
is exactly what "`cw` is ignored" also looks like. A null result would be ambiguous, and the
ambiguity would only surface during analysis, after the rider has left the bike.

So the protocol carries a third condition: **coast at grade 6 %, `cw` 0.40**. At 40 km/h the
gravity term is worth roughly 500 W of retarding power — comparable to or larger than the whole
drag term, whichever convention in #21 turns out to be right. Unmissable either way.

| Grade leg bends the curve? | `cw` leg bends the curve? | Reading |
|---|---|---|
| yes | yes | `cw` is **HONOURED** |
| yes | no | `cw` is **NOT HONOURED** — specifically and only `cw` |
| no | no | **VOID** — the trainer freewheels resistance-free; fall through to the pedalled phase |

The grade leg's absolute magnitude depends on the mass the trainer assumes internally, which
FTMS gives us no way to set or read. That is fine: it is a control, not a measurement.

## Protocol

Four phases, roughly ten minutes.

| Phase | Params written | Cue | Window |
|---|---|---|---|
| `warmup` | grade 0, `cw` 0.40 | spin up, nothing measured | 90 s |
| `coastDown` A | grade 0, **`cw` 0.40** | spin to 40 km/h → **STOP PEDALLING** | 25 s + 40 s |
| `coastDown` B | grade 0, **`cw` 0.26** | " | 25 s + 40 s |
| `coastDown` C | **grade 6 %**, `cw` 0.40 | " | 25 s + 20 s |
| `pedalledCw` | grade 0, `cw` alternating | hold 40 km/h by **speed**, tap FELT IT | 4 × 25 s |
| `release` | grade 0, `cw` 0.40 | spin down | — |

Coast legs run in order **A B C C B A**. Alternating ABABAB aliases against any monotone trend
— flywheel and brake temperature rising through the session, rider fatigue on the spin-ups — so
a linear drift would land entirely on the A-vs-B difference. ABBA-style counterbalancing
cancels it. The pedalled phase uses **A B B A** for the same reason; the void run used ABAB.

Coast windows are sized per condition: the `cw` 0.26 leg is the slowest decay and needs 40 s,
while the grade leg is done in under 10 s.

`ProbeStep.params` becomes nullable so a cue-only step ("STOP PEDALLING") can fire without
issuing a redundant control-point write. The existing rule that every written payload differs
from the one before it still holds, and matters for the same reason: a suppressed write is
indistinguishable from a dropped one in the trace.

### The pedalled fallback

If the coasts come back VOID, the rider is already warm and on the bike. `pedalledCw` holds
~40 km/h by *speed target* — not cadence, which is what failed last time — while `cw`
alternates. At that speed an honoured `cw` is worth ~96 W (or ~192 W, per #21) against the
~39 W of drift that voided the previous run.

This is honestly the weaker instrument and is labelled as such in the report. Holding 40 km/h
at `cw` 0.40 costs roughly 300 W; four 25 s reps at that intensity is a hard effort and the
rider will fade. ABBA ordering cancels a linear fade. It cannot cancel a rider who blows up.
It also carries the one thing the coasts cannot answer: **is the step perceptible**, which is
what the FELT IT taps record.

## Analysis

Pure, over the event list, as now.

**Coast detection is from the trace, not the schedule.** A coast is a contiguous run of samples
inside a `coastDown` leg with cadence 0 and speed monotonically falling. The rider does not
have to stop pedalling on cue with any precision, and a leg where they reached only 34 km/h
still contributes — it just contributes a shorter band.

Three figures, all derived from the same coasts:

- **Band-crossing time.** Seconds to fall through one speed band, per coast. The band is chosen
  adaptively across *all* coasts including the control, so every condition is compared over an
  identical speed range: its ceiling is the lowest peak speed any coast reached, its floor the
  highest trough any coast reached, and it is reported alongside the times. One weak spin-up
  narrows the band rather than voiding the run. This is the headline comparison, and the one a
  human can sanity-check against a stopwatch.
- **Mean deceleration per speed bin** — 40 / 35 / 30 / 25 / 20 km/h, per condition. This
  answers #18's crit-speed-versus-climbing-speed bullet from a single ride: a coast sweeps the
  whole speed range on its way down. It is also where the design finding lands, independent of
  the trainer — how much shelter is left by the time the rider is on a ramp.
- **Fitted decay constant, and its ratio between legs.** Fitting `1/v = 1/v₀ + k·t/m` gives
  `k/m` per coast. The ratio `(k/m)_A / (k/m)_B` should come out at `0.40 / 0.26 = 1.54` if the
  trainer computes drag from the `cw` we sent. **This ratio needs no knowledge of the effective
  mass**, which FTMS never lets us set or read — that is why it is the strongest statistic in
  the report.

The fit residual carries the fourth question for free. A model-derived speed readout decays as
a smooth analytic curve with near-zero residual; a flywheel-derived one carries mechanical and
quantisation noise. The report states the residual and the verdict is left to a human, because
one ride cannot settle it and a rig that overclaims is worse than one that reports.

Verdict: **HONOURED / NOT HONOURED / VOID**, decided by the table above.

## What is deleted

The `gradeLatency`, `gradeSpike`, `alternation` and `writeRate` phases, and with them
`SpikeRating`, the rating UI, and the latency, spike, alternation and write-rate analysis. Their
numbers are recorded in `docs/research/ftms-trainer-response.md` and #6 is closed.

This is not tidying. The coast-down needs an unfatigued rider who can hit 40 km/h six times;
seven minutes of grade work in front of it would confound the measurement it exists for.

## Trace export

Traces are already written to `Paths.document/ftms-probe/probe-<iso>.jsonl` and have never been
readable off the device. #18 asks that raw payloads stay re-interpretable, so:

- A **Share** button on the finished screen, sharing the JSONL file by `file://` URL.
- A **past traces** list on the idle screen, reading that directory, each shareable.

`Share` from `react-native` is already imported by the probe screen. It takes a file URL on iOS,
so this needs no new dependency and no native rebuild — which matters for a rig meant to be
deleted. The `UIFileSharingEnabled` route in `app.json` is rejected: it is a native rebuild and
it exposes the whole document directory to get one file out.

The past-traces list has a payoff beyond convenience: **it recovers the 2026-08-02 KICKR trace
still sitting on the device.** Speed is carried at 0.01 km/h resolution in the raw samples and
only the printed summary rounded it to whole units, so that trace may settle the
flywheel-versus-model question without another ride.

## Files

| File | Change |
|---|---|
| `probe/types.ts` | new phase ids, `params` nullable, coast result types, `SpikeRating` gone |
| `probe/protocol.ts` | new config and builder — warmup, counterbalanced coasts, pedalled fallback |
| `probe/analysis.ts` | coast detection, band timing, per-bin deceleration, decay fit and ratio |
| `probe/trace.ts` | report rewritten around the verdict table |
| `probe/ProbeSession.ts` | cue-only steps, ratings removed |
| `probe/useProbeSession.ts` | list past traces, share a trace file |
| `app/dev/ftmsProbe.tsx` | coast cues, past-trace list, rating buttons removed |
| `probe/README.md` | rewritten for #18 |

`protocol.ts`, `analysis.ts` and `trace.ts` are tested; `ProbeSession.ts` and
`useProbeSession.ts` are not, being BLE I/O against hardware that cannot be usefully faked. As
before: **a green test run does not mean the rig works. Only a ride does.**

## Rejected alternatives

- **Ride the existing `cwProbe` faster.** Raises the signal to ~96 W but leaves the rider in the
  loop. The void run's confound was 39 W of drift and would not have shrunk.
- **Cadence gate with a tighter tolerance.** The gate passed at 78 vs 78 rpm on a run that was
  void. Matched cadence does not pin torque; tightening it would have changed nothing.
- **`cw` 0.40 → 0.00 for a maximum-magnitude step.** A bigger signal, but 0.00 is the value
  GoldenCheetah ships through a scaling bug, so it is the one value most likely to be
  special-cased in firmware. 0.26 is what the racing design would actually write.
- **Wind speed as the actuator instead of `cw`.** Finer resolution, and a second lever if `cw`
  fails — but it is equally unverifiable and composes differently (a speed offset rather than a
  proportion). It is not what decision 7 proposes. Out of scope until `cw` has an answer.
- **`UIFileSharingEnabled` for trace export.** Native rebuild, exposes the whole document
  directory, and the share sheet needs neither.

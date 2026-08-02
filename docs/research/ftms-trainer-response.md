# FTMS trainer response — measured

The empirical half of [issue #6](https://github.com/Scott-Andermann/wattsUp/issues/6).
[`ftms-simulation-mode.md`](./ftms-simulation-mode.md) (issue #7) says what is *specified*;
this file says what a real trainer in this room actually did.

**Status: measured once, on one trainer.** A KICKR CORE has been ridden. The grade half of the
ticket is answered and the answer is worse than decision 4 assumed. The `cw` half is **not**
answered — the ride was too slow to carry a signal, so the drafting question stays open on
[#18](https://github.com/Scott-Andermann/wattsUp/issues/18) rather than resolving negative.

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
| `cw` 0.40 → 0.26, Δ watts | **−38.3 W** | wrong sign; expected ≈ +18 W at this speed |
| Cadence match across the `cw` halves | 78 → 78 rpm | gate passed, but see "why this is void" |
| `cw` honoured? | **undetermined** — not "no" | rider power drift exceeded the effect by 2× |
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

### The `cw` result is void, and the reason is the ride, not the trainer

**This is not a negative answer to decision 7.** The measured Δ was −38.3 W where an honoured
`cw` predicts **+18 W**, and the sign is backwards — less drag apparently costing *more* power.

The cause is that the probe was ridden at 23 km/h. Drag power goes as `0.5·cw·v³`, so a
0.40 → 0.26 step is worth ~18 W there against ~96 W at 40 km/h. The rider's own output moved
180 → 219 W between the two halves, so **effort drift was more than double the effect being
measured.** The cadence gate (78 vs 78 rpm, inside the 3 rpm tolerance) passed, but matched
cadence only pins the operating point if the gear is also fixed — and even with the gear held,
it does not pin *torque*. `probe/README.md` predicted this failure mode verbatim: "a null
result here means 'ride it faster' before it means '`cw` is ignored'."

Two things are worth keeping from the attempt:

- **`cw` is encoded correctly on our side.** `setSimulationParameters` writes `cw * 100` into a
  uint8, which is exactly the FTMS resolution — so this is not a repeat of the GoldenCheetah
  scaling bug that [#18](https://github.com/Scott-Andermann/wattsUp/issues/18) warns about.
- **Reported speed rose 23 → 24 km/h at a fixed gear and unchanged cadence.** If the KICKR's
  reported speed were flywheel-derived that is impossible, which would mean it is *model*-derived
  — one of #18's four bullets, and directly relevant to whether felt and modelled draft diverge.
  The summary rounds to whole units and cannot settle it; the raw trace can.

Even a fully honoured `cw` carries a design finding the arithmetic already gives us: shelter is
~18 W at 23 km/h and ~96 W at 40. **Drafting all but vanishes on the ramp** regardless of what
the trainer does, which is #18's speed-scaling objection confirmed without needing hardware.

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

## What is still open

- **The `cw` question itself** — [#18](https://github.com/Scott-Andermann/wattsUp/issues/18),
  unchanged. Re-run at crit speed, and prefer a protocol that removes the rider: spin the
  flywheel to ~40 km/h, stop pedalling, and compare the coast-down rate at `cw` 0.40 against
  0.26. At that speed the two differ by ~96 W of retarding power, which is enormous against a
  passive decay curve and carries no effort drift at all.
- **A second trainer.** Everything above is one KICKR CORE — a belt-driven unit. Research
  "What generalises" is explicit that none of it transfers to a motor-braked trainer.
- **Firmware version and rider mass** were not carried into the summary. Both are in the raw
  trace on the device; getting them off needs the `UIFileSharingEnabled` change
  `probe/README.md` describes.
- **Whether reported speed is flywheel-derived or model-derived** on the KICKR, per above.

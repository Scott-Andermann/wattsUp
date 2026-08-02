# `probe/` — throwaway `cw` coast-down harness

Exists to answer [issue #18](https://github.com/Scott-Andermann/wattsUp/issues/18): does a real
trainer compute a drag term from the `cw` we send? Decision 7 of the racing map — drafting by
`cw` modulation — does not survive a negative answer.

Supersedes the `cwProbe` phase built for [#6](https://github.com/Scott-Andermann/wattsUp/issues/6),
which was ridden on 2026-08-02 and came back **void**: an ~18 W effect measured against a rider
whose own output drifted 39 W across the comparison. See
`docs/research/ftms-trainer-response.md`, and the design in
`docs/superpowers/specs/2026-08-02-cw-coast-down-probe-design.md`.

**This is scaffolding, not a layer.** Delete `probe/`, `app/dev/ftmsProbe.tsx` and the
`__DEV__` link in `app/(tabs)/settings.tsx` once the numbers are recorded.

## The measurement

Spin the flywheel to 40 km/h, stop pedalling, and compare the decay curve at `cw` 0.40 against
`cw` 0.26. A coasting flywheel has no effort drift, no gear and no torque — the confound that
voided the first attempt is not present at all. The two legs separate by several seconds
through a 40 → 25 km/h band.

A third condition coasts at **grade 6 %** as a positive control. Without it a flat result is
unreadable: a trainer that sheds resistance while freewheeling produces exactly the curve a
trainer that ignores `cw` produces.

| Control leg bit? | `cw` legs differ? | Verdict |
|---|---|---|
| yes | yes | `cw` is HONOURED |
| yes | no | `cw` is NOT HONOURED |
| no | — | VOID — believe the pedalled fallback, not this |

Legs run **open, draft, control, control, draft, open**. Flywheel temperature rises and the
rider tires through the session; alternating ABABAB would land all of that drift on the
open-versus-draft difference, which is the measurement.

## Why it sits outside the layer table

`CLAUDE.md` would put the pure protocol under `game/`, the BLE driver under `services/` and the
hook under `hooks/`. Spread that way it stops being deletable, and a measurement rig that
outlives its measurement is worse than no rig.

It also deliberately does **not** go through `TrainerDevice` or `SensorRegistry`. Those pin `cw`
to `SIM_CW_KG_PER_M` and swallow the control-point round trip — the two things being measured.
`ProbeSession` opens its own GATT connection and writes opcode `0x11` itself.

## Riding it

Requires a real trainer. Bluetooth LE does not exist on the iOS Simulator, and the simulated
trainer is the wrong instrument — it would tell you about our own code, which is not the
question.

1. Pair the trainer in Settings → Devices at least once, so `loadLastDevice` has an id.
2. Settings → **FTMS cw probe** (`__DEV__` only).
3. Enter rider mass. It is recorded, not written — FTMS simulation mode has no mass field — but
   the trace is not comparable between riders without it.
4. Start, and ride about ten minutes.
5. **Hold one gear for the whole run.** Changing gear changes the flywheel speed the trainer is
   working against and makes the spin-ups incomparable.
6. On each spin-up, get to **40 km/h** and hold it. The band is derived from the slowest coast,
   so one weak spin-up narrows the comparison for every other leg.
7. When the screen inverts and says **STOP PEDALLING**, stop completely and sit still. Do not
   backpedal, do not soft-pedal, do not touch the brakes. The analyser finds the coast by
   looking for zero cadence and zero power, so a single pedal stroke truncates it.
8. In the pedalled phase at the end, hold **40 km/h by speed, not by cadence**, and tap FELT IT
   if you notice the resistance change.
9. Share the summary onto the issue, and share the raw trace off the device too.

`SensorRegistry` is disconnected on start — a trainer accepts one central at a time.

## Reading the output

- **Decay ratio against commanded ratio** is the load-bearing figure. Fitting `1/v = 1/v₀ +
  (k/m)·t` gives the retarding coefficient per unit effective mass, and the ratio between two
  legs cancels the mass — which matters because FTMS carries no mass field and the trainer never
  reports the one it assumes. A commanded 0.40/0.26 is 1.54; rolling resistance and bearing
  friction are shared by both legs and pull the measured ratio toward 1.
- **VOID is not a negative answer.** It means the coast-down could not read this trainer.
  Decision 7 must not be resolved on it.
- **Fit residual** says whether the reported speed is model-derived or flywheel-derived. An
  analytic decay fits with a residual near zero; a real flywheel carries mechanical noise.
- **Deceleration by speed bin** is where the design finding lives, independent of the trainer.
  Drag is cubic, so shelter that is worth having at crit speed may be worth nothing on a ramp.
- **The pedalled fallback is the weaker instrument** and is labelled so in the output. The rider
  is back in the loop. It exists for the VOID case, and it carries the one question a coasting
  flywheel cannot answer — whether the step is *perceptible*.

## What is tested and what is not

| File | Tested |
|---|---|
| `protocol.ts` | yes — phase order, counterbalancing, coast windows, no back-to-back duplicate payloads |
| `analysis.ts` | yes — coast detection, band timing, decay fit, verdict, bins, over synthetic traces |
| `trace.ts` | yes — JSONL round trip, torn-tail recovery, summary formatting |
| `ProbeSession.ts` | **no** — it is BLE I/O against hardware that cannot be faked usefully |
| `useProbeSession.ts` | **no** — thin glue over the above |

Do not report a probe change as working off a green test run. The rig is only proven by a ride.

## Known gaps

- **One trainer.** Everything measured so far is a belt-driven KICKR CORE. The research doc is
  explicit that none of it transfers to a motor-braked unit. Run a second if one is reachable
  and say so in the results if not.
- **The drag convention** — [#21](https://github.com/Scott-Andermann/wattsUp/issues/21). Our own
  `advanceVirtualSpeed` and the research docs disagree by a factor of two on absolute drag watts.
  It does not affect this measurement, which is built on ratios, but it does affect any draft
  curve tuned off the result.

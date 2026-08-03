# Draft-scale grade perceptibility probe

Design for [issue #24](https://github.com/Scott-Andermann/wattsUp/issues/24): how small a
grade step is perceptible while pedalling at crit speed on this hardware? That number sets the
hybrid draft dead-band in
[`docs/research/software-simulated-draft.md`](../../research/software-simulated-draft.md).

**Adapt the existing `probe/` harness — do not build a new probe from scratch.** Keep the GATT
connection, opcode `0x11` writes, Indoor Bike Data logging, JSONL trace, and FELT IT path.
Replace the scripted protocol, phases, rating model, analysis, and summary.

## Problem

[#22](https://github.com/Scott-Andermann/wattsUp/issues/22) sized felt draft as a speed-scaled
grade offset on the KICKR CORE (~0.8–1.1 % / ~80–110 W at 40 km/h for 30–40 % aero shelter;
Δg ∝ v²). Watts say that is large; **whether the trainer / rider can feel sub-percent grade
steps is unmeasured**, and that floor sets the hybrid packaging (model always; write only above
threshold).

Without a measured floor the dead-band is a guess — too high and draft never reaches the legs;
too low and draft chatter fights the predictive brake’s ≤4 Hz budget.

## Goals

- Measure whether ~0.5 %, ~0.75 %, and ~1.0 % grade steps are perceptible at ~40 km/h while
  pedalling, in **both** directions (+Δg harder / −Δg draft-enter relief), on flat baseline.
- Recommend a hybrid dead-band (grade % and/or watts) for the slice.
- Judge whether onset of these small steps is usable on the same ~1.7 s grade-actuation
  timescale as the corner spike, or smeared into mush.
- Keep total ride time about **10–12 minutes**.

## Non-goals

- Re-testing `cw`, wind, Wahoo `0x45`, `crr`, or a second trainer.
- Implementing hybrid draft in app / `game/` / `services/` code.
- Building a second probe harness from scratch.
- Re-running #6 latency / spike / alternation / write-rate or #18 coast-down. Those answers
  already live in `docs/research/ftms-trainer-response.md`.

## Approach: blocked ladder

Replace the whole #6 protocol with a short **ascending ladder** of Δg blocks. Expectation bias
inside a block is accepted; mitigate with direction alternation and blind shams between blocks.
Rejected: full interleaving (harder to ride for one session) and an adaptive staircase (overkill
for three pre-named rungs).

Pinned for every write: app sim defaults for `cw` / `crr`; **baseline grade 0 %**. Rider holds
~40 km/h by feel (speed on screen).

### Rider ask

Every on-step and return-to-baseline:

1. Tap **FELT IT** the instant resistance changes (write → tap latency).
2. Rate **`felt` / `maybe` / `nothing`**.

Sham steps use the same UX so they stay blind.

### Sham mechanism

Catch trials change the control-point **payload** without changing grade: write `cw` **0.40 →
0.26** (or the reverse of the previous sham) at grade **0 %**. This trainer ignores `cw`
(**Measured**, #18), so resistance should not change; the payload still differs from the prior
write. Analysis tags shams from the protocol; the UI does not label them. If sham ratings of
`felt` or `maybe` exceed half the sham trials, treat the subjective ladder as **void** and
report that explicitly (watts/latency may still inform).

## Protocol

| Phase | Params | Cue / ask | Window |
|---|---|---|---|
| `warmup` | grade 0, baseline `cw` | spin up to race pace; nothing measured | ~90 s |
| `gradeStep` block 0.5 % | baseline ↔ ±0.5 % | FELT IT + rate on each write | 2× `+` and 2× `−` on/off pairs; ~8 s holds; directions alternate |
| `sham` | grade 0, `cw` 0.26 (or flip) | same ask UX | **1** trial |
| `gradeStep` block 0.75 % | baseline ↔ ±0.75 % | " | same shape |
| `sham` | grade 0, `cw` flip | " | **1** trial |
| `gradeStep` block 1.0 % | baseline ↔ ±1.0 % | " | same shape |
| `sham` | grade 0, `cw` flip | " | **1** trial after the last block |
| `release` | grade 0, baseline `cw` | spin down | — |

**Three** sham trials total (after the 0.5 %, 0.75 %, and 1.0 % blocks). Hold duration
**8 s** per write; **2** `+Δg` on/off pairs and **2** `−Δg` on/off pairs per block (**8**
writes / asks per block: four steps away from baseline and four returns). Constants live in
`ProbeConfig` so a re-ride can tighten without redesign.

Rough total **~6–8 minutes** including warmup (well under the 10–12 minute ceiling).

Every written payload differs from the one before it — same rule as today: a suppressed
byte-identical write is indistinguishable from a dropped one in the trace.

## Analysis

Pure, over the event list.

Per **(Δg, direction)** cell:

- Counts of `felt` / `maybe` / `nothing`.
- Median write → FELT IT among steps rated `felt` (and separately for `maybe` if useful).
- Optional power-response bound (write → first sustained watts move), floored by ~1 Hz samples.

Across the ride:

- **Sham false-positive rate** (rated `felt` or `maybe` on sham writes).
- **Recommended dead-band** — one line: just above the lowest **clear** rung, or an explicit
  “even 0.5 % is clear” / “nothing clear at 1.0 %” statement.
- **Onset usability** — mush if felt taps cluster well after ~1.7 s, or if a rung that watts
  say should matter is dominated by `maybe`/`nothing`.
- Note if **+ and − disagree** enough to want asymmetric bands.

### Judgment sketch

- A rung is **clear** when `felt` dominates that cell and sham FP is low.
- Dead-band sits just above the lowest clear rung (actuator-side; gap curve stays with #11).
- Do not claim a psychophysics threshold from one rider / one trainer — report what this ride
  supports for the hybrid slice on this KICKR CORE.

## What is deleted from the current probe script

The `gradeLatency`, `gradeSpike`, `cwProbe`, `alternation`, and `writeRate` phases, and the
#6 `SpikeRating` (`decisive` / `mushy` / `nothing`) report shape. Their numbers are already
recorded; leaving them in front of a threshold ride would fatigue the rider and fight the
10–12 minute budget.

Keep: connection, tracing, FELT IT attribution, and the existing **Share summary**
(`Share.share({ message })`) on the finished screen. Raw JSONL file export / past-trace browser
are **out of scope** for #24 (summary paste is enough to close the ticket; traces still land
under the app documents path as today).

## Deliverable

- On-device summary pasteable onto #24.
- New research file `docs/research/draft-grade-perceptibility.md` answering the settle bullets;
  confidence labels match sibling research docs (**Measured**, etc.). Link it from
  `software-simulated-draft.md`’s open perceptibility bullet once filled in.
- Close #24 once the ride is recorded.

**A green Jest run does not mean the rig works. Only a ride does.**

## Files

| File | Change |
|---|---|
| `probe/types.ts` | phases → `warmup` / `gradeStep` / `sham` / `release`; rating → `felt`/`maybe`/`nothing`; report types for ladder cells |
| `probe/protocol.ts` | blocked-ladder builder + defaults sized for ~10–12 min |
| `probe/analysis.ts` | per-(Δg, direction) ratings + latencies; sham FP; dead-band recommendation helpers |
| `probe/trace.ts` | summary rewritten around the ladder + sham + recommended band |
| `probe/ProbeSession.ts` | rate() takes the new rating union; sham steps unchanged at I/O layer |
| `probe/useProbeSession.ts` | thin glue for new rate values |
| `app/dev/ftmsProbe.tsx` | cues + three rating buttons; drop spike-era UI |
| `probe/README.md` | rewritten for #24 |
| `probe/__tests__/*` | protocol shape, sham payload ≠ prior, analysis over synthetic traces |

`protocol.ts`, `analysis.ts`, and `trace.ts` stay tested. `ProbeSession.ts` / hook stay
untested BLE I/O.

## Rejected alternatives

- **New probe directory / route.** Violates #24’s explicit reuse of `probe/`.
- **Interleaved / shuffled Δg.** Less expectation bias; worse single-session rideability and
  noisier read for three fixed rungs.
- **Adaptive staircase.** Efficient for an unknown threshold; #24 already named 0.5 / 0.75 / 1.0.
- **Positive steps only.** Misses draft-enter (−Δg), which is what the hybrid write actually does.
- **Baseline 1 %.** Safer for keeping written grade ≥ 0; less faithful to flat/crit draft enter.
  Negative grades are in-scope — this trainer already honours signed grade.
- **Rate-only or tap-only.** #24 needs both perceptibility and onset timescale.
- **No shams.** Leaves “felt” uncalibrated against expectation.
- **Implementing hybrid draft in this ticket.** Measurement only.

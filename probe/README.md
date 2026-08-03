# `probe/` — throwaway draft-grade perceptibility harness

Exists to answer [issue #24](https://github.com/Scott-Andermann/wattsUp/issues/24): how small a
grade step is perceptible at crit speed on this hardware? That number sets the hybrid draft
dead-band in [`docs/research/software-simulated-draft.md`](../docs/research/software-simulated-draft.md).

**This is scaffolding, not a layer.** Delete `probe/`, `app/dev/ftmsProbe.tsx` and the
`__DEV__` link in `app/(tabs)/settings.tsx` once the numbers are recorded in
`docs/research/draft-grade-perceptibility.md`.

## Why it sits outside the layer table

`CLAUDE.md` would put the pure protocol under `game/`, the BLE driver under `services/` and the
hook under `hooks/`. Spread that way it stops being deletable, and a measurement rig that
outlives its measurement is worse than no rig. Everything self-contained in one directory plus
one route is the whole point.

It also deliberately does **not** go through `TrainerDevice` or `SensorRegistry`. Those pin
`cw` to `SIM_CW_KG_PER_M` and swallow the control-point round trip — the two things being
measured. `ProbeSession` opens its own GATT connection and writes opcode `0x11` itself.

## Running it

Requires a real trainer. Bluetooth LE does not exist on the iOS Simulator, and the simulated
trainer is the wrong instrument — it would tell you about our own code, which is not the
question.

1. Pair the trainer in Settings → Devices at least once, so `loadLastDevice` has an id.
2. Settings → **FTMS response probe** (`__DEV__` only).
3. Enter rider mass. It is recorded, not written — FTMS simulation mode has no mass field —
   but a trainer's effective maximum grade depends on it, so the trace is not comparable
   without it.
4. Start, and ride the roughly six to eight minutes it asks for. Hold ~40 km/h by feel — speed
   is on screen.
5. Tap **FELT IT** the instant resistance changes. That tap is the finest instrument in the
   rig — Indoor Bike Data arrives at ~1 Hz, so the objective power-response figure can only
   ever bound the true latency from above.
6. Rate each step **felt** / **maybe** / **nothing**. Some steps are shams; the UI does not
   label them — treat every step the same.
7. At the end, share the summary onto the issue. The raw JSONL stays in the app's document
   directory; the path is shown on screen.

`SensorRegistry` is disconnected on start — a trainer accepts one central at a time.

Getting the raw trace off the device needs `UIFileSharingEnabled` and
`LSSupportsOpeningDocumentsInPlace` in the iOS `Info.plist`, which is an `app.json` change and
a native rebuild. Not done here; the summary carries the answer.

## Protocol shape

A **blocked ladder** of grade steps: 0.5 %, 0.75 %, and 1.0 %, each with two on/off pairs in
both directions (+ harder / − draft-enter relief). One sham trial follows each block — same
FELT IT + rate UX, but the trainer should not change resistance. Analysis tags shams from the
protocol; the rider does not know which step is which.

Every written payload differs from the one before it — a suppressed byte-identical write is
indistinguishable from a dropped one in the trace.

## What is tested and what is not

| File | Tested |
|---|---|
| `protocol.ts` | yes — phase order, ladder shape, sham payload ≠ prior, duration |
| `analysis.ts` | yes — per-cell ratings, sham false-positive rate, dead-band recommendation |
| `trace.ts` | yes — JSONL round trip, torn-tail recovery, summary formatting |
| `ProbeSession.ts` | **no** — it is BLE I/O against hardware that cannot be faked usefully |
| `useProbeSession.ts` | **no** — thin glue over the above |

**Do not report a probe change as working off a green test run. The rig is only proven by a
ride.**

## Reading the output

- **Per-cell ratings** — counts of felt / maybe / nothing on the on-leg (step onto ±Δg) and
  off-leg (return to baseline), separately for + and − directions.
- **Median felt latency** — write → FELT IT among steps rated felt, reported per cell.
- **Sham false-positive rate** — rated felt or maybe on sham writes. If this exceeds half the
  sham trials, the subjective ladder is **void** and the summary says so.
- **Recommended dead-band** — one line: just above the lowest clear rung, or an explicit
  "even 0.5 % is clear" / "nothing clear at 1.0 %" statement.
- **Lost writes** — neither acknowledged nor rejected — mean the trace is incomplete; ride again
  rather than believing partial numbers.

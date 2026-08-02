# `probe/` — throwaway FTMS response harness

Exists to answer [issue #6](https://github.com/Scott-Andermann/wattsUp/issues/6): does a real
trainer honour a grade spike and a `cw` change fast enough for the racing design? Decisions 4
and 7 of the racing map both rest on the answer.

**This is scaffolding, not a layer.** Delete `probe/`, `app/dev/ftmsProbe.tsx` and the
`__DEV__` link in `app/(tabs)/settings.tsx` once the numbers are recorded in
`docs/research/ftms-trainer-response.md`.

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
4. Start, and ride the roughly seven minutes it asks for. Hold race pace: the drag term goes
   with the cube of speed, so a slow ride cannot answer the `cw` question either way.
5. Tap **FELT IT** the instant resistance changes. That tap is the finest instrument in the
   rig — Indoor Bike Data arrives at ~1 Hz, so the objective power-response figure can only
   ever bound the true latency from above.
6. Rate each brake test *decisive* / *mushy* / *nothing*.
7. At the end, share the summary onto the issue. The raw JSONL stays in the app's document
   directory; the path is shown on screen.

`SensorRegistry` is disconnected on start — a trainer accepts one central at a time.

Getting the raw trace off the device needs `UIFileSharingEnabled` and
`LSSupportsOpeningDocumentsInPlace` in the iOS `Info.plist`, which is an `app.json` change and
a native rebuild. Not done here; the summary carries the answer.

## What is tested and what is not

| File | Tested |
|---|---|
| `protocol.ts` | yes — phase order, alternation, rung spacing, no back-to-back duplicate payloads |
| `analysis.ts` | yes — every figure, over synthetic traces |
| `trace.ts` | yes — JSONL round trip, torn-tail recovery, summary formatting |
| `ProbeSession.ts` | **no** — it is BLE I/O against hardware that cannot be faked usefully |
| `useProbeSession.ts` | **no** — thin glue over the above |

Do not report a probe change as working off a green test run. The rig is only proven by a ride.

## Reading the output

- **Grade onset (write → felt)** and **release (write → felt)** are reported apart on purpose.
  Adding brake torque and shedding flywheel energy are different jobs and an asymmetry is
  expected.
- **`cw` HONOURED / NOT HONOURED** is a watts comparison at pinned grade. If the two cadence
  means differ by more than 3 rpm the summary says so and the comparison is void — ride it
  again rather than believing it.
- **Write rate**: the rung where `rejected` first goes non-zero is the practical floor. FTMS
  §4.16.4 says a rejected write is discarded, not queued, so an error there means a brake or
  a *release* silently never landed.
- **Lost writes** — neither acknowledged nor rejected — are the worst outcome and mean the
  racing mode needs an explicit retry, not just a rate cap.

# `services/ble/` — FTMS trainer

Bluetooth LE against the Bluetooth SIG **Fitness Machine Service** (FTMS) via
`react-native-ble-plx`. `TrainerDevice` implements the trainer interface; `SensorRegistry`
one layer up owns connection lifecycle and sample fan-out.

## What you cannot verify locally

**Bluetooth LE does not exist on the iOS Simulator.** This layer is verified by unit test plus
a real trainer, and nothing in between. Consequences:

- Payload builders (`ftmsControl.ts`) and the parser (`ftmsParse.ts`) are pure byte functions
  and must be exhaustively unit-tested — they are the only part that can be proven.
- Connection, notification and write behaviour cannot be tested here. Use the simulated
  trainer (`services/sensors/MockTrainerDevice.ts`) to exercise everything *above* the device
  layer; it deliberately does not simulate scanning or pairing.
- State a change is unverified when it is. Do not report BLE work as working off a green
  unit-test run.

## GATT surface

All UUIDs in `uuids.ts`, 16-bit SIG values expanded to 128-bit. Never inline one.

| Characteristic | Use |
|---|---|
| Indoor Bike Data `0x2AD2` | notify — watts, cadence, speed. Parsed by `parseIndoorBikeData` |
| Fitness Machine Control Point `0x2AD9` | write — every command; indicate — the result of each |
| Fitness Machine Status `0x2ADA` | notify — machine-initiated state changes |
| Fitness Machine Feature `0x2ACC` | read — capability flags |

Indoor Bike Data is a flags-driven variable-layout packet: field presence depends on the
leading flags word, and offsets shift accordingly. Never index a field at a fixed offset. Add
a parser test for any flag combination you touch.

## Control point

Opcodes are in `FTMS_OP`. `requestControl` (0x00) must land before any target write, and
`stopControl` (0x01) releases on teardown. Payloads are little-endian; build them with the
helpers and encode with `controlPayloadBase64` — `ble-plx` writes base64, not bytes.

Two mutually exclusive control modes:

- **ERG** — `setTargetPower` (0x05), sint16 watts. The trainer holds that wattage regardless of
  cadence. Used by power workouts.
- **Simulation grade** — `setSimulationParameters` (0x11), gradient plus `SIM_CRR` and
  `SIM_CW_KG_PER_M` from `game/coursePhysics.ts`. Resistance follows the terrain. Used by
  course rides.

FTMS simulation mode carries no rider-mass field, so the trainer applies grade against its own
assumed mass. Rider weight therefore changes how fast a climb is covered, never how hard it
feels — that is why `game/coursePhysics.ts` computes virtual speed itself rather than trusting
reported speed. This is inherent to the protocol; do not try to correct for it here.

### One procedure at a time

A control-point command is a **procedure**, and it ends on the indication carrying its result
(§4.16.4) — not on the ATT write response. A write offered while a procedure is open is
*discarded*, not queued (§4.16.3), so the newer command is the one that is lost. That is how a
brake release goes missing while the app believes it cleared.

So every opcode — `requestControl`, `setTargetPower`, reset, `0x11` — goes through
`TrainerDevice.runProcedure`, which writes only when `controlPointProcedure` says the gate is
idle and resolves on the indication or after `CONTROL_POINT_INDICATION_TIMEOUT_MS` (800 ms).
Timeout means *not applied*. The 800 ms is armed before the ATT write, not after it, so a
write response that never comes back cannot wedge the gate or the queue behind it; a write
that fails after its procedure ended is discarded rather than charged to the next one.
Subscribing to the control point is also what configures its CCCD for indications, so the
monitor is started in `connect` before anything writes.

### Simulation is reconciled, not fired

Callers do not command a grade; they publish the `SimulationParameters` the trainer *should* be
holding, via `setSimGrade` (grade plus the shared constants) or `setDesiredSim` (full struct).
`simReconciler` holds desired / applied / in-flight, and `TrainerDevice` writes until applied
matches desired. Consequences worth keeping:

- Failure or timeout leaves the snapshot unapplied and it is written again, so a release cannot
  be silently dropped while the link is up. `onSimError` reports the interim complaint;
  `currentSimGradePct` reports `applied`, never the wish.
- Values the ride passed through are coalesced, never replayed: desired changing mid-write means
  the *latest* desired is written next.
- There is no wall-clock write floor. Rate is bounded by the procedure round trip, and an
  unchanged desired writes nothing — a reassert follows immediately once the failed procedure
  settles. A trainer that refuses `0x11` forever is therefore rewritten at round-trip rate.
- Disconnect clears applied and keeps desired, so a reconnect converges to current terrain.
  `setDesiredSim` records desired *before* it checks the link, so a snapshot published while
  the trainer is down still rejects but is not lost.
- The Promise from `setDesiredSim` resolves when that snapshot is applied and rejects with
  `SupersededError` when a newer one replaces it. Fire-and-forget callers must swallow that.

The gate, the reconciler and the indication parser are pure and unit-tested. The timing they
assume — real indication latency, Tacx firmware floors — is **not** verified by CI.

## Boundaries

Keep physics and ride rules out of this directory. The two simulation constants are imported
*from* `game/coursePhysics.ts` so the trainer and the position model cannot disagree — the
dependency points that way deliberately, and must not be reversed.

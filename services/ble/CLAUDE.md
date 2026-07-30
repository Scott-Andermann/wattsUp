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
| Fitness Machine Control Point `0x2AD9` | write — every command |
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

## Boundaries

Keep physics and ride rules out of this directory. The two simulation constants are imported
*from* `game/coursePhysics.ts` so the trainer and the position model cannot disagree — the
dependency points that way deliberately, and must not be reversed.

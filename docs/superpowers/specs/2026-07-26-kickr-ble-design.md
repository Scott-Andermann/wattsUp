# wattsUp — Kickr BLE / FTMS (Design)

**Date:** 2026-07-26  
**Status:** Approved  
**Scope:** Wahoo Kickr (FTMS) connect, live power/cadence, manual ERG on/off. HR deferred but architected.

## Goal

Connect a Wahoo Kickr over Bluetooth LE, show live watts on the ride screen, auto-reconnect to the last trainer, and optionally drive the Kickr with a **manual** ERG target. Heart-rate straps are out of v1 but the sensor layer must accept a `heartRate` role later without a rewrite.

## Non-Goals (v1)

- No HR strap BLE implementation
- No interval-/landmark-driven ERG targets (manual target only)
- No sim-level / grade mode
- No multi-trainer, firmware updates, or forever-background scanning
- Web: BLE unsupported (show platform message; do not crash)

## Decisions

| Topic | Choice |
|---|---|
| Protocol | FTMS (`0x1826`) for Indoor Bike Data + Control Point |
| Library | `react-native-ble-plx` + Expo config plugin |
| Telemetry | Power + cadence when present |
| ERG | Rider toggle; default **off**; manual target watts |
| Connection UI | Settings (full scan/pair/forget) + Ride chrome (status/reconnect/ERG) |
| Auto-connect | Persist last trainer; reconnect on app/ride entry; Forget clears; manual disconnect does not |
| Feed seam | `bleFeed(onTick) => stop` with `{ watts, cadence?, hr?, dt }` |
| Leave Ride | Release ERG control; keep GATT connection unless user disconnected |

## Architecture

```
UI (Settings Devices + Ride chrome)
        │
        ▼
SensorRegistry / useTrainer     ← roles: trainer | heartRate(later)
  - scan, connect, disconnect, forget, autoConnect
  - persist last device (AsyncStorage)
        │
        ▼
TrainerDevice (FTMS 0x1826)
  - Indoor Bike Data → watts, cadence
  - Control Point → requestControl / setTargetPower / reset
        │
        ▼
bleFeed: (onTick) => stop
        │
        ▼
ride.tsx watts gauge
```

### Modules

- `services/ble/` — BleManager, UUIDs, FTMS parse/control, TrainerDevice, bleFeed
- `services/sensors/` — types, persistence, SensorRegistry
- `hooks/useTrainer.ts` — UI-facing API
- `components/devices/` — DevicesPanel, RideTrainerChrome

## Connection UX

**Settings → Devices:** scan FTMS trainers, connect/disconnect, forget, connection state, Bluetooth/permission errors. Disabled “Heart Rate — Coming soon” row.

**Ride:** compact status, reconnect/disconnect, ERG toggle + target stepper (±5 / ±25). Auto-connect on enter.

**Auto-connect:** persist `{ role: "trainer", deviceId, name }` on success. On foreground / Ride mount, attempt reconnect with timeout and one retry burst. Manual disconnect keeps last device; Forget clears it.

**Permissions:** iOS Bluetooth usage string via plugin; Android scan/connect (+ fine location as required by stack).

## ERG control

- Default off on ride start / fresh install
- ERG on → request FTMS control → `setTargetPower(targetWatts)`
- Target change while on → rewrite target
- ERG off / leave Ride → best-effort reset/stop control; keep reading Indoor Bike Data
- Clamp target (0–1000 W) unless device reports a supported range
- Fail closed on control reject (toggle returns/stays off with short error)

## Data flow

Tick shape (aligned with gamification seam):

```ts
{ watts: number; cadence?: number; hr?: number; dt: number }
```

`ride.tsx` replaces mock watts with latest tick. HR gauge stays mock. Gauge target sublabel uses manual ERG target when ERG is on.

## Errors

- Bluetooth off → clear messaging, no infinite spin
- Permission denied → explain + system Settings
- Connect timeout / asleep Kickr → fail + retry; keep last device
- Drop mid-ride → disconnected; one reconnect burst; pause ERG writes until reconnected
- FTMS control rejected → ERG fails off
- Web → “Devices available on iOS/Android”

## Testing

- Unit: FTMS parsers, control payloads, persistence (no hardware in CI)
- Manual: scan, connect, auto-reconnect after relaunch, live watts, ERG on/off feel, Forget

## Native rebuild

After adding `react-native-ble-plx`, a fresh native build is required:

```bash
npx expo run:ios
# or
npx expo run:android
```

Expo Go is not sufficient; use the existing expo-dev-client workflow.

## Appendix — Manual test checklist

- [ ] Permissions prompt appears; grant works
- [ ] Settings: scan finds Kickr; connect succeeds
- [ ] Kill app / reopen: auto-connects to last Kickr
- [ ] Ride: watts gauge updates from Kickr
- [ ] ERG on + set target: Kickr holds power
- [ ] ERG off: freewheel / no target hold
- [ ] Disconnect from Ride; Settings still can reconnect
- [ ] Forget device: no auto-connect on next launch
- [ ] Bluetooth off / denied permission: clear error, no crash
- [ ] Web Settings: platform message, no crash

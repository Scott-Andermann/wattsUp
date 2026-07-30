# wattsUp

An indoor cycling app for iOS and Android. It connects to a Bluetooth FTMS smart trainer
and rides it two ways:

- **Power workouts** — a sequence of intervals with watt targets computed from your FTP.
  The app writes each target to the trainer over ERG and grades how well you held it.
- **Courses** — a distance-and-grade route. The app writes gradient to the trainer as
  simulation grade, and your speed comes from watts, grade and rider mass (currently hardcoded at 75kg).
- **Just Ride** — a free ride with no targets, for warmups and unstructured sessions.

Rides are recorded, scored and saved: burn and matches spent, whether you cracked, per-effort
personal records, and the raw sample stream. Accounts and ride history live in Firebase.

Built with Expo (expo-router), React Native, `react-native-ble-plx` and Firebase.

## Prerequisites

- Node.js 20+ and npm
- **iOS:** Xcode with the iOS platform installed, plus CocoaPods
- **Android:** Android Studio with an SDK and a device or emulator configured
- A Bluetooth FTMS trainer (Wahoo Kickr, etc.) to ride for real — see
  [Riding without hardware](#riding-without-hardware) if you don't have one to hand

Firebase config (`GoogleService-Info.plist`, `google-services.json`) is committed, so there
is no credential setup step.

## Setup

```bash
npm install
```

Then build and launch the development build on a device or simulator:
Prefer to run on device to have BLE capability. Plug in device and include device flag when building.

```bash
npx expo run:ios
```
```bash
npx expo run:ios --device
```

```bash
npx expo run:android
```
```bash
npx expo run:android --device
```

Once the dev build is installed, day-to-day work only needs the bundler:

```bash
npm start
```

**This project cannot run in Expo Go.** It depends on native modules — `react-native-ble-plx`
and Firebase — that Expo Go cannot load. A development build is required, always. Rebuild
natively (`npx expo run:ios` / `run:android`) after changing native dependencies or
`app.json`; a Metro reload is not enough for those.

## Kickr / Bluetooth

Trainer connection uses `react-native-ble-plx` (FTMS). Pair under **Settings → Devices**. On
Ride, toggle ERG and set a manual target. See
`docs/superpowers/specs/2026-07-26-kickr-ble-design.md` for the manual test checklist.

Bluetooth LE does not exist on the iOS Simulator, so a real trainer means a real device.

## Riding without hardware

In development builds only, **Settings → Devices → Simulated trainer** swaps a synthetic
sample stream into the sensor registry. It presents itself as a connected trainer, so the
ride screens open and the real plumbing still runs — status transitions, reconnects, ERG and
simulation-grade writes. During a ride, an on-screen overlay lets you bias watts up or down,
coast, and drop power to force the interesting cases.

This is the way to work on the ride screens on the iOS Simulator or Android Emulator, where BLE is unavailable.
It is `__DEV__`-only and ships to nobody.

## Checks

```bash
npm test
```

```bash
npm run typecheck
```

```bash
npm run lint
```

## Layout

| Directory | Holds |
|---|---|
| `app/` | expo-router screens |
| `components/` | presentation |
| `hooks/` | React glue between screens and logic |
| `game/` | pure ride logic — physics, scoring, reducers |
| `workouts/`, `courses/` | domain models and catalogs |
| `services/` | BLE, Firestore, AsyncStorage |
| `utilities/`, `constants/` | shared types, colors, HUD sizing |
| `docs/superpowers/` | design specs and implementation plans |

`CLAUDE.md` holds the conventions coding agents follow in this repo — layering rules, type
placement, testing policy and the domain glossary. Worth a read if you want the reasoning
behind the structure above.

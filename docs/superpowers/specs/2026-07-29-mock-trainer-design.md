# Simulated trainer — design

**Date:** 2026-07-29
**Status:** approved, ready for planning

## Problem

Every ride screen (`app/ride.tsx`, `app/freeRide.tsx`, `app/courseRide.tsx`) needs a
connected FTMS trainer before it will show anything useful, and
`hooks/useStartRideGate.ts` blocks navigation to them until `status === 'connected'`.
Debugging or eyeballing those screens therefore means getting on a bike with a real
trainer paired. That makes UI iteration slow and makes edge cases — a rider blowing
up mid-interval, a mid-ride disconnect, a stall on a climb — impractical to reach on
demand.

We want a simulated trainer: a mocked sample stream that is indistinguishable from a
real trainer to everything above the device layer, switchable from Settings, with
enough live control to force the interesting cases.

## Goals

- View and debug all three ride screens with no hardware, including on the iOS
  Simulator where Bluetooth LE does not exist.
- Exercise the *real* code path — status transitions, reconnect, ERG writes,
  simulation-grade writes — not a parallel fake one. A bug seen in mock mode should
  be a bug that exists on a bike.
- Respond to control writes so ERG intervals and course gradients visibly change the
  rider's output.
- Force edge cases (over/under target, zero power, disconnect) from inside a ride.
- Ship nothing user-facing: the mock UI is `__DEV__`-only.

## Non-goals

- Replaying recorded real rides. Synthetic samples only.
- Heart-rate simulation. `bleFeed` never populates `SensorTick.hr` from a real
  trainer, and no screen renders it; faking it would make the mock diverge from the
  thing being debugged.
- Merging with `game/simulatedFeed.ts`. That solves a different problem — driving
  `RideAction`s from a workout `Stage` in unit tests — and lives at the game layer,
  not the device layer. It stays as-is.
- Simulating scan/pairing flows. Mock mode presents itself as already connected.

## Approach

Extract a `Trainer` interface, implement it twice, and let `SensorRegistry` swap the
implementation at runtime.

The alternatives were rejected:

- **Mock inside `useTrainer`.** Fewer files touched, but it bypasses `SensorRegistry`
  entirely, so status transitions, reconnect and disconnect handling — the plumbing
  most worth debugging — never run. It also duplicates the hook's return shape, which
  will drift.
- **Mock at the `bleFeed` level.** Smallest change, but the registry stays
  disconnected, so `useStartRideGate` blocks navigation and every screen renders its
  disconnected chrome. Does not solve the problem.

## Architecture

### `services/sensors/Trainer.ts` (new)

An interface covering exactly what today's consumers use:

```ts
export interface Trainer {
  readonly id: string | null;
  readonly name: string | null;
  readonly isConnected: boolean;
  readonly isErgEnabled: boolean;
  readonly currentTargetWatts: number;
  readonly currentSimGradePct: number | null;
  onSample(l: SampleListener): () => void;
  onDisconnected(l: DisconnectListener): () => void;
  connect(deviceId: string, timeoutMs?: number): Promise<void>;
  disconnect(): Promise<void>;
  setTargetWatts(watts: number): Promise<void>;
  setErgEnabled(enabled: boolean): Promise<void>;
  setSimGrade(gradePct: number): Promise<void>;
  releaseSim(): Promise<void>;
}
```

`TrainerDevice` already satisfies this. It gains an `implements Trainer` clause and
changes in no other way.

### `services/sensors/MockTrainerDevice.ts` (new)

Implements `Trainer`. Emits `IndoorBikeSample` on a 1 Hz timer and records ERG and
simulation state in memory instead of writing GATT. Control methods never reject —
mock mode is not for testing control-point failures.

### `services/sensors/SensorRegistry.ts` (modified)

Three changes:

1. `private trainer: Trainer` instead of `TrainerDevice`; `getTrainer(): Trainer`.
2. `setMockEnabled(enabled: boolean): Promise<void>` and `isMockEnabled(): boolean`.
   Enabling tears down the current trainer, swaps in a `MockTrainerDevice`, sets
   `connectedMeta = { role: 'trainer', deviceId: 'mock-trainer', name: 'Mock Trainer' }`
   and status `'connected'`. Disabling swaps back to a real `TrainerDevice` and goes
   to `'idle'`. Also `getMockTrainer(): MockTrainerDevice | null`.
3. **Sample fan-out moves into the registry.** `SensorRegistry.onSample(listener)`
   holds a stable listener set and re-binds to whichever trainer is active when the
   instance is swapped. `bleFeed()` delegates to it instead of calling
   `getTrainer().onSample(...)` directly.

Change 3 is not cosmetic. `bleFeed` currently captures `SensorRegistry.getTrainer()`
once at subscribe time, so any `useTrainer()` mounted before the toggle would keep
listening to the discarded instance and receive nothing.

`SensorRegistry.disconnect()` while mock is enabled disables mock mode rather than
attempting a GATT teardown, so the existing Disconnect controls behave sensibly.

### Platform support flag

`useTrainer` returns `supported: isBleSupported()`, which is false on the iOS
Simulator and web. Both `DevicesPanel` and `RideTrainerChrome` bail out entirely when
it is false, which would make the feature unusable exactly where it is most wanted.

- `useTrainer` returns `supported: isBleSupported() || SensorRegistry.isMockEnabled()`.
- `DevicesPanel` renders the mock toggle *above* its unsupported-platform early
  return.

### Persistence

A `@wattsup_mock_trainer` boolean alongside the existing keys in
`services/sensors/persistence.ts`, restored at app start so a Fast Refresh or reload
does not drop you back to disconnected mid-debug.

### Guarding

Mock UI is gated on `__DEV__` — the Settings toggle and the ride overlay. The registry
methods themselves are ungated so they stay reachable under Jest, and there is no way
to reach them from a release build without the UI.

### Data flow

Identical to the real path from `SensorRegistry` upward:

```
MockTrainerDevice --IndoorBikeSample--> SensorRegistry.onSample
  --> bleFeed --SensorTick--> useTrainer.lastTick
  --> useRideSession / useFreeRideSession / useCourseSession
  --> reducers --> screens
        |
   ride.tsx setErgEnabled/setTargetWatts --> registry --> MockTrainerDevice
   courseRide.tsx setSimGrade -----------> registry --> MockTrainerDevice
```

## Rider model

`useCourseSession` computes virtual speed itself via `advanceVirtualSpeed`, so the
mock does not need to model position. It only needs believable watts; the course
physics does the rest.

Each tick emits `{ watts, cadenceRpm, speedKph }` — the fields the real FTMS parser
fills. `hr` is left undefined, matching `bleFeed`.

Target effort is chosen from the trainer's own control state:

| Mode | Target watts |
| --- | --- |
| ERG enabled | `currentTargetWatts` — the workout drives it |
| Simulation grade set | `BASE_EFFORT_W × (1 + gradePct × 0.06)`, clamped to `[0.5 ×, 2.0 ×] BASE_EFFORT_W` |
| Neither (free ride) | `BASE_EFFORT_W`, plus a wander that re-rolls a new offset in `±0.15 × BASE_EFFORT_W` every 20 s |

`BASE_EFFORT_W` is a module constant (nominally 180 W).

The emitted value is then, in order:

1. A first-order ease from the previous watts toward target, time constant ≈ 3 s. This
   is what makes ERG interval transitions ramp rather than snap, and is most of what
   makes the stream read as real.
2. Plus seeded noise, ±8 W.
3. Plus the overlay's bias offset.
4. Floored at 0.

`cadenceRpm` sits in the high 80s and sags slightly under load. `speedKph` reuses
`advanceVirtualSpeed` from `game/coursePhysics` with default mass and the current
grade, so there is no second physics model to keep honest.

The RNG is seeded with `mulberry32` (already in `game/storySignature`), so a mock ride
is reproducible: a rendering bug seen at 4:20 into a ride can be replayed.

## Dev overlay

`components/devices/MockTrainerOverlay.tsx` — one component, rendered in all three
ride screens, returning `null` unless `__DEV__` and mock mode is on. A collapsed pill
that expands to:

- **Bias** — `−25 / −5 / +5 / +25` steppers showing the current offset, reusing the
  stepper idiom already in `RideTrainerChrome`. Drives out-of-zone colouring, the
  crack detector, and the effort budget on demand.
- **Coast** — pins output to 0 W, for stalls and zero-power paths.
- **Drop** — fires the mock's disconnect listener, so `status` becomes
  `'disconnected'` and the real reconnect banner and background-gap notice appear. The
  existing Reconnect link brings it back.

It reaches the mock through a new `hooks/useMockTrainer.ts`, backed by
`SensorRegistry.getMockTrainer()`.

## Settings UI

A "Simulated trainer" switch row at the top of `DevicesPanel`, `__DEV__`-only, above
the unsupported-platform early return. With mock on, the panel shows "Mock Trainer" in
its connected box and hides the scan UI, since scanning is meaningless in mock mode.

## Testing

- `services/sensors/__tests__/MockTrainerDevice-test.ts` (fake timers): watts converge
  toward the ERG target; noise stays within bounds; coast pins output to 0; bias is
  applied; a positive grade raises effort; `disconnect()` notifies listeners and clears
  the timer.
- `services/sensors/__tests__/SensorRegistry-mock-test.ts`: enabling sets status
  `connected` and reports the mock as `connectedDevice`; disabling returns to `idle`;
  and the regression that motivated moving fan-out — **a listener registered before the
  swap receives samples emitted after it**.
- `services/sensors/__tests__/persistence-test.ts`: mock-flag round-trip, alongside the
  existing device and ERG-target cases.
- `components/devices/__tests__/DevicesPanel-test.tsx`: the toggle renders and calls
  through to `setMockEnabled`.

## Files

New:

- `services/sensors/Trainer.ts`
- `services/sensors/MockTrainerDevice.ts`
- `hooks/useMockTrainer.ts`
- `components/devices/MockTrainerOverlay.tsx`
- tests listed above

Modified:

- `services/ble/TrainerDevice.ts` — `implements Trainer`
- `services/sensors/SensorRegistry.ts` — swap, mock methods, sample fan-out
- `services/sensors/persistence.ts` — mock flag
- `services/ble/bleFeed.ts` — delegate to `SensorRegistry.onSample`
- `hooks/useTrainer.ts` — `supported` accounts for mock mode
- `components/devices/DevicesPanel.tsx` — toggle above the early return
- `app/ride.tsx`, `app/freeRide.tsx`, `app/courseRide.tsx` — render the overlay

Unchanged, and worth noting: `hooks/useStartRideGate.ts`,
`components/devices/RideTrainerChrome.tsx`, all reducers and session hooks, and
`game/simulatedFeed.ts`.

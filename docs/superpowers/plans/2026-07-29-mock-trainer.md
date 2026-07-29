# Simulated Trainer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a dev-only simulated trainer that feeds the ride screens a realistic mocked sample stream, so every ride screen can be viewed and debugged with no hardware connected.

**Architecture:** Extract a `Trainer` interface that both the real `TrainerDevice` and a new `MockTrainerDevice` implement, and let `SensorRegistry` swap the implementation at runtime. Everything above the registry — `useTrainer`, all three ride screens, the start-ride gate, ERG and simulation-grade writes — is unchanged, so the mock exercises the real code path rather than a parallel one. A dev overlay on the ride screens biases the mock rider's output and forces disconnects.

**Tech Stack:** React Native / Expo (SDK 55), expo-router, TypeScript, Jest with `jest-expo` preset and `@testing-library/react-native`, AsyncStorage, `react-native-ble-plx` (FTMS).

**Spec:** `docs/superpowers/specs/2026-07-29-mock-trainer-design.md`

## Global Constraints

- All mock **UI** is gated on `__DEV__`. The `SensorRegistry` / `MockTrainerDevice` methods themselves are **not** gated, so they stay reachable under Jest.
- The mock emits `IndoorBikeSample { watts, cadenceRpm, speedKph }` only. It must **never** set `hr` — the real `bleFeed` does not, and faking it would make the mock diverge from what is being debugged.
- Mock device identity is exactly `deviceId: 'mock-trainer'`, `name: 'Mock Trainer'`, `role: 'trainer'`.
- AsyncStorage key for the mock flag is exactly `@wattsup_mock_trainer`.
- Rider model constants: `BASE_EFFORT_W = 180`, ease time constant `3` s, noise `±8` W, wander `±0.15 × BASE_EFFORT_W` re-rolled every `20` s, grade sensitivity `0.06` per percent, effort factor clamped to `[0.5, 2.0]`, base cadence `88` rpm.
- Randomness uses `mulberry32` from `@/game/storySignature` with a fixed seed, so mock rides are reproducible.
- Do not modify `game/simulatedFeed.ts`. It is a game-layer test helper solving a different problem.
- Run the full suite with `npm test`. Run one file with `npx jest <path> --watchman=false`.
- Typecheck with `npm run typecheck`.

---

### Task 1: Extract the `Trainer` interface

Pure type extraction. No behaviour changes, so verification is the typechecker rather than a new test.

**Files:**
- Create: `services/sensors/Trainer.ts`
- Modify: `services/ble/TrainerDevice.ts:20-25` (listener type declarations and the class declaration line)

**Interfaces:**
- Consumes: nothing
- Produces: `Trainer` interface, `SampleListener = (sample: IndoorBikeSample) => void`, `DisconnectListener = (error?: Error) => void` — all exported from `@/services/sensors/Trainer`. Tasks 3, 4 and 5 depend on these names.

- [ ] **Step 1: Create the interface file**

Create `services/sensors/Trainer.ts`:

```ts
import type { IndoorBikeSample } from '../ble/ftmsParse';

export type SampleListener = (sample: IndoorBikeSample) => void;
export type DisconnectListener = (error?: Error) => void;

/**
 * What the app needs from a trainer. Implemented by the real BLE
 * `TrainerDevice` and by `MockTrainerDevice`, so `SensorRegistry` can swap
 * between them without any consumer noticing.
 */
export interface Trainer {
  readonly id: string | null;
  readonly name: string | null;
  readonly isConnected: boolean;
  readonly isErgEnabled: boolean;
  readonly currentTargetWatts: number;
  readonly currentSimGradePct: number | null;
  onSample(listener: SampleListener): () => void;
  onDisconnected(listener: DisconnectListener): () => void;
  connect(deviceId: string, timeoutMs?: number): Promise<void>;
  disconnect(): Promise<void>;
  setTargetWatts(watts: number): Promise<void>;
  setErgEnabled(enabled: boolean): Promise<void>;
  setSimGrade(gradePct: number): Promise<void>;
  releaseSim(): Promise<void>;
}
```

- [ ] **Step 2: Point `TrainerDevice` at the shared types**

In `services/ble/TrainerDevice.ts`, replace these two lines:

```ts
export type SampleListener = (sample: IndoorBikeSample) => void;
export type DisconnectListener = (error?: Error) => void;
```

with:

```ts
import type {
  DisconnectListener,
  SampleListener,
  Trainer,
} from '../sensors/Trainer';

export type { SampleListener, DisconnectListener };
```

Place the `import type` line with the other imports at the top of the file (after the `./uuids` import), and leave the `export type` re-export where the declarations used to be.

- [ ] **Step 3: Declare the implements clause**

In the same file, change:

```ts
export class TrainerDevice {
```

to:

```ts
export class TrainerDevice implements Trainer {
```

- [ ] **Step 4: Verify the typechecker accepts it**

Run: `npm run typecheck`
Expected: exits 0 with no output. If it reports that `TrainerDevice` is missing a member of `Trainer`, the interface and the class have drifted — fix the interface to match the class, not the other way round.

- [ ] **Step 5: Run the existing suite to confirm nothing regressed**

Run: `npm test`
Expected: all suites pass, same count as before the change.

- [ ] **Step 6: Commit**

```bash
git add services/sensors/Trainer.ts services/ble/TrainerDevice.ts
git commit -m "refactor: extract a Trainer interface from TrainerDevice"
```

---

### Task 2: Persist the mock-enabled flag

**Files:**
- Modify: `services/sensors/persistence.ts`
- Test: `services/sensors/__tests__/persistence-test.ts`

**Interfaces:**
- Consumes: nothing
- Produces: `loadMockEnabled(): Promise<boolean>` and `saveMockEnabled(enabled: boolean): Promise<void>` from `@/services/sensors/persistence`. Tasks 5 and 6 depend on these.

- [ ] **Step 1: Write the failing tests**

Append to the `describe('sensor persistence', ...)` block in `services/sensors/__tests__/persistence-test.ts`:

```ts
  it('defaults the mock trainer flag to false', async () => {
    await expect(loadMockEnabled()).resolves.toBe(false);
  });

  it('saves and loads the mock trainer flag', async () => {
    await saveMockEnabled(true);
    await expect(loadMockEnabled()).resolves.toBe(true);

    await saveMockEnabled(false);
    await expect(loadMockEnabled()).resolves.toBe(false);
  });
```

And extend the import at the top of that file to:

```ts
import {
  clearLastDevice,
  loadLastDevice,
  loadMockEnabled,
  saveLastDevice,
  saveMockEnabled,
} from '../persistence';
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx jest services/sensors/__tests__/persistence-test.ts --watchman=false`
Expected: FAIL — `loadMockEnabled is not a function`.

- [ ] **Step 3: Implement**

Append to `services/sensors/persistence.ts`:

```ts
export async function loadMockEnabled(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(MOCK_TRAINER_KEY)) === '1';
  } catch {
    return false;
  }
}

export async function saveMockEnabled(enabled: boolean): Promise<void> {
  await AsyncStorage.setItem(MOCK_TRAINER_KEY, enabled ? '1' : '0');
}
```

And add the key alongside the existing ones near the top of that file:

```ts
const MOCK_TRAINER_KEY = '@wattsup_mock_trainer';
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx jest services/sensors/__tests__/persistence-test.ts --watchman=false`
Expected: PASS, 5 tests.

- [ ] **Step 5: Commit**

```bash
git add services/sensors/persistence.ts services/sensors/__tests__/persistence-test.ts
git commit -m "feat: persist the simulated trainer flag"
```

---

### Task 3: `MockTrainerDevice`

The rider model. Emits a sample every second; ERG target, simulation grade, bias and coast all steer it.

**Files:**
- Create: `services/sensors/MockTrainerDevice.ts`
- Test: `services/sensors/__tests__/MockTrainerDevice-test.ts`

**Interfaces:**
- Consumes: `Trainer`, `SampleListener`, `DisconnectListener` from Task 1.
- Produces, all from `@/services/sensors/MockTrainerDevice`:
  - `class MockTrainerDevice implements Trainer`
  - extra members beyond `Trainer`: `readonly biasWatts: number`, `readonly coasting: boolean`, `setBiasWatts(watts: number): void`, `setCoasting(coasting: boolean): void`, `simulateDisconnect(): void`
  - `const MOCK_DEVICE_ID = 'mock-trainer'`, `const MOCK_DEVICE_NAME = 'Mock Trainer'`, `const BASE_EFFORT_W = 180`

  Tasks 5, 8 and 9 depend on these.

- [ ] **Step 1: Write the failing tests**

Create `services/sensors/__tests__/MockTrainerDevice-test.ts`:

```ts
import type { IndoorBikeSample } from '../../ble/ftmsParse';
import {
  MOCK_DEVICE_ID,
  MOCK_DEVICE_NAME,
  MockTrainerDevice,
} from '../MockTrainerDevice';

/** Run `seconds` ticks and return every sample the device emitted. */
function ride(device: MockTrainerDevice, seconds: number): IndoorBikeSample[] {
  const samples: IndoorBikeSample[] = [];
  const unsub = device.onSample((s) => samples.push(s));
  jest.advanceTimersByTime(seconds * 1000);
  unsub();
  return samples;
}

describe('MockTrainerDevice', () => {
  let device: MockTrainerDevice;

  beforeEach(async () => {
    jest.useFakeTimers();
    device = new MockTrainerDevice();
    await device.connect(MOCK_DEVICE_ID);
  });

  afterEach(async () => {
    await device.disconnect();
    jest.useRealTimers();
  });

  it('identifies itself as the mock trainer', () => {
    expect(device.id).toBe(MOCK_DEVICE_ID);
    expect(device.name).toBe(MOCK_DEVICE_NAME);
    expect(device.isConnected).toBe(true);
  });

  it('emits one sample per second with watts, cadence and speed', () => {
    const samples = ride(device, 3);
    expect(samples).toHaveLength(3);
    for (const s of samples) {
      expect(typeof s.watts).toBe('number');
      expect(typeof s.cadenceRpm).toBe('number');
      expect(typeof s.speedKph).toBe('number');
    }
  });

  it('never reports heart rate, matching the real BLE feed', () => {
    for (const s of ride(device, 5)) {
      expect(s).not.toHaveProperty('hr');
    }
  });

  it('converges on the ERG target', async () => {
    await device.setTargetWatts(250);
    await device.setErgEnabled(true);

    const samples = ride(device, 30);
    const settled = samples.slice(-5);
    for (const s of settled) {
      expect(s.watts).toBeGreaterThan(250 - 20);
      expect(s.watts).toBeLessThan(250 + 20);
    }
  });

  it('ramps toward a new ERG target rather than snapping to it', async () => {
    await device.setTargetWatts(150);
    await device.setErgEnabled(true);
    ride(device, 30);

    await device.setTargetWatts(300);
    const first = ride(device, 1)[0]!;
    // One tick after a 150 W step, an ease with a 3 s time constant has
    // covered well under half the gap.
    expect(first.watts).toBeLessThan(220);
  });

  it('works harder on a climb than on the flat', async () => {
    await device.setSimGrade(0);
    const flat = ride(device, 30).slice(-5);

    await device.setSimGrade(8);
    const climb = ride(device, 30).slice(-5);

    const avg = (xs: IndoorBikeSample[]) =>
      xs.reduce((sum, s) => sum + (s.watts ?? 0), 0) / xs.length;
    expect(avg(climb)).toBeGreaterThan(avg(flat));
  });

  it('clamps effort on an implausibly steep descent', async () => {
    await device.setSimGrade(-40);
    for (const s of ride(device, 30).slice(-5)) {
      expect(s.watts).toBeGreaterThanOrEqual(0);
    }
  });

  it('applies the bias offset', async () => {
    await device.setTargetWatts(200);
    await device.setErgEnabled(true);
    ride(device, 30);

    device.setBiasWatts(100);
    const biased = ride(device, 5).slice(-2);
    for (const s of biased) {
      expect(s.watts).toBeGreaterThan(280);
    }
  });

  it('pins output to zero while coasting, and recovers after', async () => {
    await device.setTargetWatts(200);
    await device.setErgEnabled(true);
    ride(device, 30);

    device.setCoasting(true);
    for (const s of ride(device, 3)) {
      expect(s.watts).toBe(0);
    }

    device.setCoasting(false);
    const recovered = ride(device, 30).slice(-1)[0]!;
    expect(recovered.watts).toBeGreaterThan(150);
  });

  it('is reproducible across two devices with the same seed', async () => {
    const a = new MockTrainerDevice(7);
    const b = new MockTrainerDevice(7);
    await a.connect(MOCK_DEVICE_ID);
    await b.connect(MOCK_DEVICE_ID);

    // Both devices share the one fake clock, so they must be advanced
    // together — riding them one after the other would leave `b` ten seconds
    // further into its own stream than `a`.
    const fromA: IndoorBikeSample[] = [];
    const fromB: IndoorBikeSample[] = [];
    a.onSample((s) => fromA.push(s));
    b.onSample((s) => fromB.push(s));

    jest.advanceTimersByTime(10_000);

    await a.disconnect();
    await b.disconnect();

    expect(fromA).toHaveLength(10);
    expect(fromA).toEqual(fromB);
  });

  it('simulateDisconnect notifies listeners and stops the stream', () => {
    const onDisconnect = jest.fn();
    device.onDisconnected(onDisconnect);

    device.simulateDisconnect();

    expect(onDisconnect).toHaveBeenCalledTimes(1);
    expect(device.isConnected).toBe(false);
    expect(ride(device, 5)).toHaveLength(0);
  });

  it('disconnect stops the stream without notifying', async () => {
    const onDisconnect = jest.fn();
    device.onDisconnected(onDisconnect);

    await device.disconnect();

    expect(onDisconnect).not.toHaveBeenCalled();
    expect(ride(device, 5)).toHaveLength(0);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx jest services/sensors/__tests__/MockTrainerDevice-test.ts --watchman=false`
Expected: FAIL — cannot find module `../MockTrainerDevice`.

- [ ] **Step 3: Implement**

Create `services/sensors/MockTrainerDevice.ts`:

```ts
import {
  advanceVirtualSpeed,
  mpsToKph,
  totalMassKg,
} from '@/game/coursePhysics';
import { mulberry32 } from '@/game/storySignature';

import type { IndoorBikeSample } from '../ble/ftmsParse';
import type { DisconnectListener, SampleListener, Trainer } from './Trainer';

export const MOCK_DEVICE_ID = 'mock-trainer';
export const MOCK_DEVICE_NAME = 'Mock Trainer';

/** What the simulated rider holds when nothing is steering them. */
export const BASE_EFFORT_W = 180;

const TICK_MS = 1000;
/** Seconds for the eased power to cover ~63% of a step. */
const EASE_TAU_SEC = 3;
const NOISE_W = 8;
const WANDER_PERIOD_SEC = 20;
const WANDER_FRACTION = 0.15;
/** Extra effort per percent of grade: 8% costs the rider ~48% more. */
const GRADE_SENSITIVITY = 0.06;
const MIN_EFFORT_FACTOR = 0.5;
const MAX_EFFORT_FACTOR = 2.0;
const BASE_CADENCE_RPM = 88;
const MIN_CADENCE_RPM = 60;
const MAX_CADENCE_RPM = 100;
/** Watts above or below base that move cadence by one rpm. */
const CADENCE_WATTS_PER_RPM = 25;
/** Same range the real device clamps ERG targets to. */
const MAX_TARGET_W = 1000;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * A trainer that is not there.
 *
 * Implements the same `Trainer` seam as the real BLE device, so every
 * consumer above `SensorRegistry` — status, ERG, simulation grade, the ride
 * reducers — runs its production path against synthetic samples.
 *
 * Control writes are always accepted. Mock mode is for debugging the ride
 * screens, not for exercising control-point rejection.
 */
export class MockTrainerDevice implements Trainer {
  private connected = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private sampleListeners = new Set<SampleListener>();
  private disconnectListeners = new Set<DisconnectListener>();

  private ergEnabled = false;
  private simGradePct: number | null = null;
  private targetWatts = 150;

  private readonly rng: () => number;
  private elapsedSec = 0;
  private easedWatts = 0;
  private wanderOffsetW = 0;
  private speedMps = 0;
  private bias = 0;
  private coast = false;

  constructor(seed = 1) {
    this.rng = mulberry32(seed);
  }

  get id(): string | null {
    return this.connected ? MOCK_DEVICE_ID : null;
  }

  get name(): string | null {
    return this.connected ? MOCK_DEVICE_NAME : null;
  }

  get isConnected(): boolean {
    return this.connected;
  }

  get isErgEnabled(): boolean {
    return this.ergEnabled;
  }

  get currentTargetWatts(): number {
    return this.targetWatts;
  }

  get currentSimGradePct(): number | null {
    return this.simGradePct;
  }

  /** Dev-overlay offset added to every emitted sample. */
  get biasWatts(): number {
    return this.bias;
  }

  get coasting(): boolean {
    return this.coast;
  }

  onSample(listener: SampleListener): () => void {
    this.sampleListeners.add(listener);
    return () => {
      this.sampleListeners.delete(listener);
    };
  }

  onDisconnected(listener: DisconnectListener): () => void {
    this.disconnectListeners.add(listener);
    return () => {
      this.disconnectListeners.delete(listener);
    };
  }

  async connect(_deviceId: string, _timeoutMs?: number): Promise<void> {
    if (this.connected) return;
    this.connected = true;
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  async disconnect(): Promise<void> {
    this.teardown(false);
  }

  async setTargetWatts(watts: number): Promise<void> {
    this.targetWatts = Number.isFinite(watts)
      ? clamp(Math.round(watts), 0, MAX_TARGET_W)
      : 0;
  }

  async setErgEnabled(enabled: boolean): Promise<void> {
    this.ergEnabled = enabled;
    if (enabled) {
      this.simGradePct = null;
    }
  }

  async setSimGrade(gradePct: number): Promise<void> {
    this.ergEnabled = false;
    this.simGradePct = gradePct;
  }

  async releaseSim(): Promise<void> {
    this.simGradePct = null;
  }

  setBiasWatts(watts: number): void {
    this.bias = Math.round(watts);
  }

  setCoasting(coasting: boolean): void {
    this.coast = coasting;
  }

  /** Drop the link the way a real trainer does, so the UI sees a disconnect. */
  simulateDisconnect(): void {
    this.teardown(true);
  }

  private teardown(notify: boolean): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.connected = false;
    if (notify) {
      for (const listener of this.disconnectListeners) {
        listener();
      }
    }
  }

  /** The effort the rider is aiming at this second, before easing and noise. */
  private targetEffortWatts(): number {
    if (this.ergEnabled) {
      return this.targetWatts;
    }
    if (this.simGradePct !== null) {
      const factor = clamp(
        1 + this.simGradePct * GRADE_SENSITIVITY,
        MIN_EFFORT_FACTOR,
        MAX_EFFORT_FACTOR,
      );
      return BASE_EFFORT_W * factor;
    }
    return BASE_EFFORT_W + this.wanderOffsetW;
  }

  private tick(): void {
    this.elapsedSec += 1;

    if (this.elapsedSec % WANDER_PERIOD_SEC === 0) {
      this.wanderOffsetW =
        (this.rng() * 2 - 1) * WANDER_FRACTION * BASE_EFFORT_W;
    }

    // Easing is what makes an ERG step ramp instead of snap, and is most of
    // what makes the stream read as a real rider.
    const alpha = 1 - Math.exp(-1 / EASE_TAU_SEC);
    if (this.coast) {
      this.easedWatts = 0;
    } else {
      this.easedWatts += (this.targetEffortWatts() - this.easedWatts) * alpha;
    }

    const noise = (this.rng() * 2 - 1) * NOISE_W;
    const watts = this.coast
      ? 0
      : Math.max(0, Math.round(this.easedWatts + noise + this.bias));

    this.speedMps = advanceVirtualSpeed({
      watts,
      gradePct: this.simGradePct ?? 0,
      massKg: totalMassKg(null),
      speedMps: this.speedMps,
      dt: TICK_MS / 1000,
    });

    const cadenceRpm =
      watts <= 0
        ? 0
        : Math.round(
            clamp(
              BASE_CADENCE_RPM -
                (watts - BASE_EFFORT_W) / CADENCE_WATTS_PER_RPM,
              MIN_CADENCE_RPM,
              MAX_CADENCE_RPM,
            ),
          );

    const sample: IndoorBikeSample = {
      watts,
      cadenceRpm,
      speedKph: Math.round(mpsToKph(this.speedMps) * 10) / 10,
    };

    for (const listener of this.sampleListeners) {
      listener(sample);
    }
  }
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx jest services/sensors/__tests__/MockTrainerDevice-test.ts --watchman=false`
Expected: PASS, 13 tests.

If `converges on the ERG target` fails because the band is too tight, do **not** widen the assertion — check that `alpha` is derived from `EASE_TAU_SEC` and that noise is applied after easing rather than being fed back into `easedWatts`.

- [ ] **Step 5: Commit**

```bash
git add services/sensors/MockTrainerDevice.ts services/sensors/__tests__/MockTrainerDevice-test.ts
git commit -m "feat: add MockTrainerDevice simulated rider"
```

---

### Task 4: Move sample fan-out into `SensorRegistry`

`bleFeed` currently captures `SensorRegistry.getTrainer()` once at subscribe time. Once Task 5 lets the trainer instance be swapped, any `useTrainer()` mounted before the swap would keep listening to the discarded instance and receive nothing. Fix that first, on its own, so the regression test is meaningful.

**Files:**
- Modify: `services/sensors/SensorRegistry.ts`
- Modify: `services/ble/bleFeed.ts:12-13`
- Test: `services/sensors/__tests__/SensorRegistry-mock-test.ts` (created here, extended in Task 5)

**Interfaces:**
- Consumes: `Trainer`, `SampleListener` from Task 1.
- Produces: `SensorRegistry.onSample(listener: SampleListener): () => void`. Task 5's swap logic and `bleFeed` depend on it.

- [ ] **Step 1: Write the failing test**

Create `services/sensors/__tests__/SensorRegistry-mock-test.ts`:

```ts
import type { IndoorBikeSample } from '../../ble/ftmsParse';
import { SensorRegistry } from '../SensorRegistry';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

describe('SensorRegistry sample fan-out', () => {
  it('forwards samples from the active trainer to its own listeners', () => {
    const received: IndoorBikeSample[] = [];
    const unsub = SensorRegistry.onSample((s) => received.push(s));

    // Reach past the interface to emit as the device would.
    const trainer = SensorRegistry.getTrainer() as unknown as {
      sampleListeners: Set<(s: IndoorBikeSample) => void>;
    };
    for (const listener of trainer.sampleListeners) {
      listener({ watts: 200 });
    }

    unsub();
    expect(received).toEqual([{ watts: 200 }]);
  });

  it('stops forwarding after unsubscribe', () => {
    const received: IndoorBikeSample[] = [];
    SensorRegistry.onSample((s) => received.push(s))();

    const trainer = SensorRegistry.getTrainer() as unknown as {
      sampleListeners: Set<(s: IndoorBikeSample) => void>;
    };
    for (const listener of trainer.sampleListeners) {
      listener({ watts: 200 });
    }

    expect(received).toEqual([]);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest services/sensors/__tests__/SensorRegistry-mock-test.ts --watchman=false`
Expected: FAIL — `SensorRegistry.onSample is not a function`.

- [ ] **Step 3: Implement the fan-out**

In `services/sensors/SensorRegistry.ts`, widen the trainer field and add the fan-out. Change:

```ts
  private trainer = new TrainerDevice();
```

to:

```ts
  private trainer: Trainer = new TrainerDevice();
```

Add these fields next to the other private fields:

```ts
  private sampleListeners = new Set<SampleListener>();
  private unsubTrainerSample: (() => void) | null = null;
```

Add a constructor as the first member of the class:

```ts
  constructor() {
    this.bindTrainerSample();
  }
```

Change the `getTrainer` return type:

```ts
  getTrainer(): Trainer {
    return this.trainer;
  }
```

Add the public subscription next to `subscribeDevices`:

```ts
  /**
   * Subscribe to trainer samples through the registry rather than the device.
   * The registry re-binds this on every trainer swap, so a subscriber taken
   * out before mock mode is toggled keeps receiving samples afterwards.
   */
  onSample(listener: SampleListener): () => void {
    this.sampleListeners.add(listener);
    return () => this.sampleListeners.delete(listener);
  }
```

And add the private re-binder next to `bindTrainerDisconnect`:

```ts
  private bindTrainerSample(): void {
    this.unsubTrainerSample?.();
    this.unsubTrainerSample = this.trainer.onSample((sample) => {
      for (const listener of this.sampleListeners) {
        listener(sample);
      }
    });
  }
```

Finally extend the type imports at the top of the file:

```ts
import type { SampleListener, Trainer } from './Trainer';
```

- [ ] **Step 4: Point `bleFeed` at the registry**

In `services/ble/bleFeed.ts`, replace:

```ts
  const trainer = SensorRegistry.getTrainer();
  let lastMs = Date.now();
```

with:

```ts
  let lastMs = Date.now();
```

and replace the final line:

```ts
  return trainer.onSample(onSample);
```

with:

```ts
  return SensorRegistry.onSample(onSample);
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx jest services/sensors/__tests__/SensorRegistry-mock-test.ts --watchman=false`
Expected: PASS, 2 tests.

Run: `npm test`
Expected: all suites pass.

- [ ] **Step 6: Commit**

```bash
git add services/sensors/SensorRegistry.ts services/ble/bleFeed.ts services/sensors/__tests__/SensorRegistry-mock-test.ts
git commit -m "refactor: own trainer sample fan-out in SensorRegistry"
```

---

### Task 5: Swap the mock in and out of `SensorRegistry`

**Files:**
- Modify: `services/sensors/SensorRegistry.ts`
- Test: `services/sensors/__tests__/SensorRegistry-mock-test.ts`

**Interfaces:**
- Consumes: `MockTrainerDevice`, `MOCK_DEVICE_ID`, `MOCK_DEVICE_NAME` (Task 3); `saveMockEnabled` (Task 2); `SensorRegistry.onSample` (Task 4).
- Produces: `SensorRegistry.setMockEnabled(enabled: boolean): Promise<void>`, `SensorRegistry.isMockEnabled(): boolean`, `SensorRegistry.getMockTrainer(): MockTrainerDevice | null`. Tasks 6 and 8 depend on these.

- [ ] **Step 1: Write the failing tests**

Append to `services/sensors/__tests__/SensorRegistry-mock-test.ts`, and extend its imports to:

```ts
import type { IndoorBikeSample } from '../../ble/ftmsParse';
import { MOCK_DEVICE_ID, MOCK_DEVICE_NAME } from '../MockTrainerDevice';
import { SensorRegistry } from '../SensorRegistry';
```

```ts
describe('SensorRegistry mock mode', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(async () => {
    await SensorRegistry.setMockEnabled(false);
    jest.useRealTimers();
  });

  it('reports the mock as a connected trainer', async () => {
    await SensorRegistry.setMockEnabled(true);

    expect(SensorRegistry.isMockEnabled()).toBe(true);
    expect(SensorRegistry.getStatus()).toBe('connected');
    expect(SensorRegistry.getConnectedDevice()).toEqual({
      role: 'trainer',
      deviceId: MOCK_DEVICE_ID,
      name: MOCK_DEVICE_NAME,
    });
  });

  it('returns to idle when disabled', async () => {
    await SensorRegistry.setMockEnabled(true);
    await SensorRegistry.setMockEnabled(false);

    expect(SensorRegistry.isMockEnabled()).toBe(false);
    expect(SensorRegistry.getMockTrainer()).toBeNull();
    expect(SensorRegistry.getStatus()).toBe('idle');
    expect(SensorRegistry.getConnectedDevice()).toBeNull();
  });

  it('delivers mock samples to a listener registered before the swap', async () => {
    const received: IndoorBikeSample[] = [];
    const unsub = SensorRegistry.onSample((s) => received.push(s));

    await SensorRegistry.setMockEnabled(true);
    jest.advanceTimersByTime(3000);
    unsub();

    expect(received).toHaveLength(3);
    expect(received[0]!.watts).toBeGreaterThan(0);
  });

  it('stops the stream when mock mode is disabled', async () => {
    await SensorRegistry.setMockEnabled(true);

    const received: IndoorBikeSample[] = [];
    const unsub = SensorRegistry.onSample((s) => received.push(s));
    await SensorRegistry.setMockEnabled(false);
    jest.advanceTimersByTime(3000);
    unsub();

    expect(received).toEqual([]);
  });

  it('disconnect turns mock mode off instead of tearing down GATT', async () => {
    await SensorRegistry.setMockEnabled(true);
    await SensorRegistry.disconnect();

    expect(SensorRegistry.isMockEnabled()).toBe(false);
    expect(SensorRegistry.getStatus()).toBe('idle');
  });

  it('a simulated drop disconnects, and reconnect restores the mock', async () => {
    await SensorRegistry.setMockEnabled(true);

    SensorRegistry.getMockTrainer()!.simulateDisconnect();
    expect(SensorRegistry.getStatus()).toBe('disconnected');

    await expect(SensorRegistry.reconnectBurst()).resolves.toBe(true);
    expect(SensorRegistry.getStatus()).toBe('connected');
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx jest services/sensors/__tests__/SensorRegistry-mock-test.ts --watchman=false`
Expected: FAIL — `SensorRegistry.setMockEnabled is not a function`.

- [ ] **Step 3: Implement**

In `services/sensors/SensorRegistry.ts`, add the field next to the other private fields:

```ts
  private mock: MockTrainerDevice | null = null;
  private mockSwap: Promise<void> = Promise.resolve();
```

Add these public methods next to `getTrainer`:

```ts
  isMockEnabled(): boolean {
    return this.mock !== null;
  }

  getMockTrainer(): MockTrainerDevice | null {
    return this.mock;
  }

  /**
   * Swap the simulated trainer in or out. Enabling presents the mock as an
   * already-connected trainer so the start-ride gate and every ride screen
   * behave exactly as they do with real hardware.
   *
   * Swaps are serialized: every `useTrainer` instance restores the persisted
   * flag on mount, so two concurrent enables are normal, and without this
   * they would both pass the no-op check and build two mocks.
   */
  setMockEnabled(enabled: boolean): Promise<void> {
    this.mockSwap = this.mockSwap.then(() => this.applyMockEnabled(enabled));
    return this.mockSwap;
  }

  private async applyMockEnabled(enabled: boolean): Promise<void> {
    if (enabled === this.isMockEnabled()) return;

    this.stopScan();
    this.unsubTrainerDisconnect?.();
    this.unsubTrainerDisconnect = null;
    try {
      await this.trainer.disconnect();
    } catch {
      // best-effort
    }

    await saveMockEnabled(enabled);

    if (enabled) {
      const mock = new MockTrainerDevice();
      this.mock = mock;
      this.trainer = mock;
      this.bindTrainerSample();
      await mock.connect(MOCK_DEVICE_ID);
      this.connectedMeta = {
        role: 'trainer',
        deviceId: MOCK_DEVICE_ID,
        name: MOCK_DEVICE_NAME,
      };
      this.bindTrainerDisconnect();
      this.setStatus('connected');
      return;
    }

    this.mock = null;
    this.trainer = new TrainerDevice();
    this.bindTrainerSample();
    this.connectedMeta = null;
    this.setStatus('idle');
  }
```

Add the mock short-circuit as the first statement of `disconnect`:

```ts
  async disconnect(): Promise<void> {
    if (this.mock) {
      await this.setMockEnabled(false);
      return;
    }
    this.stopScan();
    // ...rest of the existing body unchanged
  }
```

Add the mock short-circuit as the first statement of `autoConnectTrainer`, so the Reconnect control revives the mock after a simulated drop:

```ts
  async autoConnectTrainer(): Promise<boolean> {
    if (this.mock) {
      await this.mock.connect(MOCK_DEVICE_ID);
      this.connectedMeta = {
        role: 'trainer',
        deviceId: MOCK_DEVICE_ID,
        name: MOCK_DEVICE_NAME,
      };
      this.bindTrainerDisconnect();
      this.setStatus('connected');
      return true;
    }

    if (!isBleSupported()) {
      // ...rest of the existing body unchanged
```

Extend the imports at the top of the file:

```ts
import {
  MOCK_DEVICE_ID,
  MOCK_DEVICE_NAME,
  MockTrainerDevice,
} from './MockTrainerDevice';
```

and add `saveMockEnabled` to the existing `./persistence` import:

```ts
import {
  clearLastDevice,
  loadLastDevice,
  saveLastDevice,
  saveMockEnabled,
} from './persistence';
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx jest services/sensors/__tests__/SensorRegistry-mock-test.ts --watchman=false`
Expected: PASS, 8 tests.

- [ ] **Step 5: Typecheck and run the full suite**

Run: `npm run typecheck && npm test`
Expected: typecheck exits 0; all suites pass.

- [ ] **Step 6: Commit**

```bash
git add services/sensors/SensorRegistry.ts services/sensors/__tests__/SensorRegistry-mock-test.ts
git commit -m "feat: swap the simulated trainer in and out of SensorRegistry"
```

---

### Task 6: Expose mock mode from `useTrainer`

`useTrainer` returns `supported: isBleSupported()`, which is false on the iOS Simulator. Both `DevicesPanel` and `RideTrainerChrome` bail out entirely when it is false, which would make the feature unusable exactly where it is most wanted.

**Files:**
- Modify: `hooks/useTrainer.ts`

**Interfaces:**
- Consumes: `SensorRegistry.setMockEnabled` / `isMockEnabled` (Task 5), `loadMockEnabled` (Task 2).
- Produces: two new fields on `useTrainer()`'s return value — `mockEnabled: boolean` and `setMockEnabled: (enabled: boolean) => Promise<void>` — and a `supported` flag that is true in mock mode. Task 7 depends on these.

- [ ] **Step 1: Add the state and restore the saved flag**

In `hooks/useTrainer.ts`, add next to the other `useState` calls:

```ts
  const [mockEnabled, setMockEnabledState] = useState(
    SensorRegistry.isMockEnabled(),
  );
```

Inside the existing mount `useEffect`, extend the status subscription so every `useTrainer` instance learns about a toggle. Status changes on every mock swap, so this is the propagation path:

```ts
    const unsubStatus = SensorRegistry.subscribeStatus((next, err) => {
      setStatus(next);
      setErrorMessage(err);
      setConnectedDevice(SensorRegistry.getConnectedDevice());
      setMockEnabledState(SensorRegistry.isMockEnabled());
      if (next !== 'connected') {
        setErgEnabledState(false);
      }
    });
```

And in the same effect, next to the existing `loadLastErgTarget()` call, restore the persisted flag so a reload does not drop you back to disconnected mid-debug:

```ts
    loadMockEnabled().then((saved) => {
      if (saved && !SensorRegistry.isMockEnabled()) {
        SensorRegistry.setMockEnabled(true).catch(() => {});
      }
    });
```

Extend the `@/services/sensors/persistence` import to include `loadMockEnabled`:

```ts
import {
  loadLastErgTarget,
  loadMockEnabled,
  saveLastErgTarget,
} from '@/services/sensors/persistence';
```

- [ ] **Step 2: Add the setter callback**

Add next to the other `useCallback` definitions:

```ts
  const setMockEnabled = useCallback(async (enabled: boolean) => {
    await SensorRegistry.setMockEnabled(enabled);
    setMockEnabledState(enabled);
  }, []);
```

- [ ] **Step 3: Widen `supported` and return the new fields**

In the returned object, change:

```ts
    supported: isBleSupported(),
```

to:

```ts
    supported: isBleSupported() || mockEnabled,
```

and add to the same object:

```ts
    mockEnabled,
    setMockEnabled,
```

- [ ] **Step 4: Typecheck and run the full suite**

Run: `npm run typecheck && npm test`
Expected: typecheck exits 0; all suites pass. The existing `useTrainer` mocks in `app/__tests__/*` and `hooks/__tests__/useStartRideGate-test.ts` return partial objects and do not need updating — nothing reads the new fields yet.

- [ ] **Step 5: Commit**

```bash
git add hooks/useTrainer.ts
git commit -m "feat: expose simulated trainer state from useTrainer"
```

---

### Task 7: Settings toggle in `DevicesPanel`

**Files:**
- Modify: `components/devices/DevicesPanel.tsx`
- Test: `components/devices/__tests__/DevicesPanel-test.tsx`

**Interfaces:**
- Consumes: `mockEnabled`, `setMockEnabled` from `useTrainer` (Task 6).
- Produces: nothing other tasks depend on.

- [ ] **Step 1: Write the failing tests**

Append to `components/devices/__tests__/DevicesPanel-test.tsx`, inside the existing `describe('DevicesPanel', ...)` block:

```ts
  it('renders the simulated trainer switch', () => {
    const { getByLabelText } = render(<DevicesPanel />);
    expect(getByLabelText('Simulated trainer')).toBeTruthy();
  });

  it('toggles the simulated trainer', () => {
    const { getByLabelText } = render(<DevicesPanel />);
    fireEvent(getByLabelText('Simulated trainer'), 'valueChange', true);
    expect(mockSetMockEnabled).toHaveBeenCalledWith(true);
  });

  it('offers the simulated trainer even where Bluetooth is unavailable', () => {
    mockTrainer = baseTrainer({ supported: false });
    const { getByLabelText } = render(<DevicesPanel />);
    expect(getByLabelText('Simulated trainer')).toBeTruthy();
  });

  it('hides the scan control while the simulated trainer is on', () => {
    mockTrainer = baseTrainer({
      mockEnabled: true,
      status: 'connected',
      connectedDevice: {
        role: 'trainer',
        deviceId: 'mock-trainer',
        name: 'Mock Trainer',
      },
    });
    const { queryByLabelText, getByText } = render(<DevicesPanel />);
    expect(queryByLabelText('Scan for trainers')).toBeNull();
    expect(getByText('Mock Trainer')).toBeTruthy();
  });
```

Add the new mock function alongside the existing ones at the top of that file:

```ts
const mockSetMockEnabled = jest.fn();
```

and add these two fields to the object returned by `baseTrainer`, before the `...overrides` spread:

```ts
    mockEnabled: false,
    setMockEnabled: mockSetMockEnabled,
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx jest components/devices/__tests__/DevicesPanel-test.tsx --watchman=false`
Expected: FAIL — unable to find an element with label `Simulated trainer`.

- [ ] **Step 3: Implement**

In `components/devices/DevicesPanel.tsx`, pull the new fields out of the hook:

```ts
  const {
    supported,
    status,
    errorMessage,
    devices,
    connectedDevice,
    mockEnabled,
    scan,
    stopScan,
    connect,
    disconnect,
    forget,
    setMockEnabled,
  } = useTrainer();
```

Add `Switch` to the `react-native` import list at the top of the file.

Define the row just above the `if (!supported || Platform.OS === 'web')` early return, so it is reachable on the iOS Simulator and web:

```ts
  // Dev-only. The row must be built before the unsupported-platform early
  // return below, or it would be unreachable exactly where it is most useful.
  const mockRow = __DEV__ ? (
    <View style={styles.mockRow}>
      <View style={styles.deviceInfo}>
        <Text style={styles.deviceName}>Simulated trainer</Text>
        <Text style={styles.meta}>Mocked data stream for debugging</Text>
      </View>
      <Switch
        value={mockEnabled}
        onValueChange={(value) => {
          setMockEnabled(value);
        }}
        accessibilityLabel="Simulated trainer"
        trackColor={{ false: '#3A3A3C', true: `${HUD.accent}55` }}
        thumbColor={mockEnabled ? HUD.accent : '#f4f3f4'}
      />
    </View>
  ) : null;
```

Render it in the unsupported branch, before the hint:

```ts
  if (!supported || Platform.OS === 'web') {
    return (
      <View style={styles.root}>
        {!compact ? <Text style={styles.title}>Devices</Text> : null}
        {mockRow}
        <Text style={styles.hint}>
          Connect trainers on iOS or Android. Bluetooth LE is not available on
          web.
        </Text>
      </View>
    );
  }
```

Render it in the main branch too, immediately after the `headerRow` `View` closes and before the `errorMessage` block:

```ts
      {mockRow}
```

Wrap the scan-control block so it disappears in mock mode. Change the opening of that block from:

```ts
      <View style={styles.row}>
        {status === 'scanning' ? (
```

to:

```ts
      {mockEnabled ? null : (
      <View style={styles.row}>
        {status === 'scanning' ? (
```

and close it after the `{busy ? <ActivityIndicator color={HUD.accent} /> : null}` line, changing:

```ts
        {busy ? <ActivityIndicator color={HUD.accent} /> : null}
      </View>
```

to:

```ts
        {busy ? <ActivityIndicator color={HUD.accent} /> : null}
      </View>
      )}
```

Add the style to the `StyleSheet.create` block:

```ts
  mockRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: HUD.hairline,
  },
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx jest components/devices/__tests__/DevicesPanel-test.tsx --watchman=false`
Expected: PASS — the four new tests plus all pre-existing ones.

- [ ] **Step 5: Commit**

```bash
git add components/devices/DevicesPanel.tsx components/devices/__tests__/DevicesPanel-test.tsx
git commit -m "feat: add a simulated trainer toggle to the devices panel"
```

---

### Task 8: `useMockTrainer` hook and the ride overlay

**Files:**
- Create: `hooks/useMockTrainer.ts`
- Create: `components/devices/MockTrainerOverlay.tsx`
- Test: `components/devices/__tests__/MockTrainerOverlay-test.tsx`

**Interfaces:**
- Consumes: `SensorRegistry.getMockTrainer()` / `subscribeStatus` (Task 5); `MockTrainerDevice.setBiasWatts` / `setCoasting` / `simulateDisconnect` (Task 3).
- Produces: `useMockTrainer(): { enabled, biasWatts, coasting, setBiasWatts, setCoasting, drop }` and the `<MockTrainerOverlay />` component. Task 9 renders the component.

- [ ] **Step 1: Write the failing tests**

Create `components/devices/__tests__/MockTrainerOverlay-test.tsx`:

```tsx
import { fireEvent, render } from '@testing-library/react-native';
import React from 'react';

const mockSetBiasWatts = jest.fn();
const mockSetCoasting = jest.fn();
const mockDrop = jest.fn();

let mockState: Record<string, unknown> = {};

jest.mock('@/hooks/useMockTrainer', () => ({
  useMockTrainer: () => mockState,
}));

import { MockTrainerOverlay } from '@/components/devices/MockTrainerOverlay';

function baseState(overrides: Record<string, unknown> = {}) {
  return {
    enabled: true,
    biasWatts: 0,
    coasting: false,
    setBiasWatts: mockSetBiasWatts,
    setCoasting: mockSetCoasting,
    drop: mockDrop,
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockState = baseState();
});

describe('MockTrainerOverlay', () => {
  it('renders nothing when the simulated trainer is off', () => {
    mockState = baseState({ enabled: false });
    const { queryByLabelText } = render(<MockTrainerOverlay />);
    expect(queryByLabelText('Simulated trainer controls')).toBeNull();
  });

  it('expands from the collapsed pill', () => {
    const { getByLabelText, queryByLabelText } = render(<MockTrainerOverlay />);
    expect(queryByLabelText('Bias up 25 watts')).toBeNull();

    fireEvent.press(getByLabelText('Simulated trainer controls'));
    expect(getByLabelText('Bias up 25 watts')).toBeTruthy();
  });

  it('steps the bias up and down', () => {
    const { getByLabelText } = render(<MockTrainerOverlay />);
    fireEvent.press(getByLabelText('Simulated trainer controls'));

    fireEvent.press(getByLabelText('Bias up 25 watts'));
    expect(mockSetBiasWatts).toHaveBeenCalledWith(25);

    fireEvent.press(getByLabelText('Bias down 5 watts'));
    expect(mockSetBiasWatts).toHaveBeenCalledWith(-5);
  });

  it('shows the current bias', () => {
    mockState = baseState({ biasWatts: 30 });
    const { getByLabelText, getByText } = render(<MockTrainerOverlay />);
    fireEvent.press(getByLabelText('Simulated trainer controls'));
    expect(getByText('+30 W')).toBeTruthy();
  });

  it('toggles coasting', () => {
    const { getByLabelText } = render(<MockTrainerOverlay />);
    fireEvent.press(getByLabelText('Simulated trainer controls'));

    fireEvent.press(getByLabelText('Coast'));
    expect(mockSetCoasting).toHaveBeenCalledWith(true);
  });

  it('drops the connection', () => {
    const { getByLabelText } = render(<MockTrainerOverlay />);
    fireEvent.press(getByLabelText('Simulated trainer controls'));

    fireEvent.press(getByLabelText('Drop connection'));
    expect(mockDrop).toHaveBeenCalledTimes(1);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx jest components/devices/__tests__/MockTrainerOverlay-test.tsx --watchman=false`
Expected: FAIL — cannot find module `@/components/devices/MockTrainerOverlay`.

- [ ] **Step 3: Implement the hook**

Create `hooks/useMockTrainer.ts`:

```ts
import { useCallback, useEffect, useState } from 'react';

import { SensorRegistry } from '@/services/sensors/SensorRegistry';

/**
 * Live control over the simulated trainer, for the in-ride dev overlay.
 * `enabled` is false whenever a real trainer (or nothing) is in play.
 */
export function useMockTrainer() {
  const [enabled, setEnabled] = useState(SensorRegistry.isMockEnabled());
  const [biasWatts, setBiasWattsState] = useState(0);
  const [coasting, setCoastingState] = useState(false);

  useEffect(() => {
    // Status changes on every mock swap, so this doubles as the swap signal.
    return SensorRegistry.subscribeStatus(() => {
      const mock = SensorRegistry.getMockTrainer();
      setEnabled(mock !== null);
      setBiasWattsState(mock?.biasWatts ?? 0);
      setCoastingState(mock?.coasting ?? false);
    });
  }, []);

  const setBiasWatts = useCallback((watts: number) => {
    SensorRegistry.getMockTrainer()?.setBiasWatts(watts);
    setBiasWattsState(watts);
  }, []);

  const setCoasting = useCallback((next: boolean) => {
    SensorRegistry.getMockTrainer()?.setCoasting(next);
    setCoastingState(next);
  }, []);

  const drop = useCallback(() => {
    SensorRegistry.getMockTrainer()?.simulateDisconnect();
  }, []);

  return { enabled, biasWatts, coasting, setBiasWatts, setCoasting, drop };
}
```

- [ ] **Step 4: Implement the overlay**

Create `components/devices/MockTrainerOverlay.tsx`:

```tsx
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { HUD, HUD_MONO } from '@/constants/hud';
import { useMockTrainer } from '@/hooks/useMockTrainer';

const BIAS_STEPS = [-25, -5, 5, 25];

function stepLabel(step: number): string {
  return `Bias ${step > 0 ? 'up' : 'down'} ${Math.abs(step)} watts`;
}

/**
 * Dev-only controls for the simulated rider, rendered on the ride screens.
 * Bias drives out-of-zone states and the crack detector; Coast drives stalls;
 * Drop exercises the reconnect banner and the background-gap notice.
 */
export function MockTrainerOverlay() {
  const { enabled, biasWatts, coasting, setBiasWatts, setCoasting, drop } =
    useMockTrainer();
  const [expanded, setExpanded] = useState(false);

  if (!__DEV__ || !enabled) {
    return null;
  }

  return (
    <View style={styles.root}>
      <Pressable
        onPress={() => setExpanded((v) => !v)}
        accessibilityRole="button"
        accessibilityLabel="Simulated trainer controls"
        hitSlop={8}
        style={styles.pill}
      >
        <Text style={styles.pillText}>
          SIM{biasWatts !== 0 ? ` ${formatBias(biasWatts)}` : ''}
          {coasting ? ' COAST' : ''}
        </Text>
      </Pressable>

      {expanded ? (
        <View style={styles.controls}>
          <View style={styles.row}>
            {BIAS_STEPS.map((step) => (
              <Pressable
                key={step}
                onPress={() => setBiasWatts(biasWatts + step)}
                accessibilityRole="button"
                accessibilityLabel={stepLabel(step)}
                style={styles.step}
              >
                <Text style={styles.stepText}>
                  {step > 0 ? `+${step}` : `${step}`}
                </Text>
              </Pressable>
            ))}
            <Text style={styles.biasValue}>{formatBias(biasWatts)}</Text>
          </View>

          <View style={styles.row}>
            <Pressable
              onPress={() => setCoasting(!coasting)}
              accessibilityRole="button"
              accessibilityLabel="Coast"
              style={[styles.step, coasting && styles.stepOn]}
            >
              <Text style={styles.stepText}>COAST</Text>
            </Pressable>
            <Pressable
              onPress={() => drop()}
              accessibilityRole="button"
              accessibilityLabel="Drop connection"
              style={styles.step}
            >
              <Text style={styles.stepText}>DROP</Text>
            </Pressable>
            <Pressable
              onPress={() => setBiasWatts(0)}
              accessibilityRole="button"
              accessibilityLabel="Reset bias"
              style={styles.step}
            >
              <Text style={styles.stepText}>RESET</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </View>
  );
}

function formatBias(watts: number): string {
  return `${watts > 0 ? '+' : ''}${watts} W`;
}

const styles = StyleSheet.create({
  root: {
    gap: 8,
    marginBottom: 8,
  },
  pill: {
    alignSelf: 'flex-start',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.10)',
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  pillText: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 1.8,
    color: HUD.muted,
  },
  controls: {
    gap: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  step: {
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.10)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  stepOn: {
    borderColor: HUD.accent,
  },
  stepText: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 1.4,
    color: HUD.text,
  },
  biasValue: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 1.2,
    color: HUD.muted,
  },
});
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx jest components/devices/__tests__/MockTrainerOverlay-test.tsx --watchman=false`
Expected: PASS, 6 tests.

- [ ] **Step 6: Typecheck**

Run: `npm run typecheck`
Expected: exits 0.

- [ ] **Step 7: Commit**

```bash
git add hooks/useMockTrainer.ts components/devices/MockTrainerOverlay.tsx components/devices/__tests__/MockTrainerOverlay-test.tsx
git commit -m "feat: add in-ride simulated trainer controls"
```

---

### Task 9: Render the overlay on the three ride screens

**Files:**
- Modify: `app/ride.tsx`
- Modify: `app/freeRide.tsx`
- Modify: `app/courseRide.tsx`

**Interfaces:**
- Consumes: `MockTrainerOverlay` (Task 8).
- Produces: nothing.

- [ ] **Step 1: Add the import to each screen**

Add to each of `app/ride.tsx`, `app/freeRide.tsx` and `app/courseRide.tsx`, alongside the other `@/components` imports:

```ts
import { MockTrainerOverlay } from "@/components/devices/MockTrainerOverlay";
```

Match each file's existing quote style: `app/ride.tsx` and `app/courseRide.tsx` use double quotes, `app/freeRide.tsx` uses single quotes.

- [ ] **Step 2: Render it in `app/ride.tsx`**

Immediately after the screen's title `Text` element (`app/ride.tsx:296-300`, the `<Text style={styles.title} numberOfLines={1}>…</Text>` block), add:

```tsx
              <MockTrainerOverlay />
```

- [ ] **Step 3: Render it in `app/freeRide.tsx`**

Immediately after `<Text style={styles.title}>Just Ride</Text>`, add:

```tsx
          <MockTrainerOverlay />
```

- [ ] **Step 4: Render it in `app/courseRide.tsx`**

Immediately after `<Text style={styles.title}>{course.name}</Text>`, add:

```tsx
          <MockTrainerOverlay />
```

- [ ] **Step 5: Typecheck and run the full suite**

Run: `npm run typecheck && npm test`
Expected: typecheck exits 0; all suites pass.

The existing screen tests (`app/__tests__/ride-test.tsx`, `justRide-test.tsx`, `courseRide-test.tsx`) mock `@/hooks/useTrainer` but not `@/hooks/useMockTrainer`. The real hook calls `SensorRegistry.subscribeStatus`, which is safe under Jest — `SensorRegistry` constructs a `TrainerDevice` without touching `BleManager`. `useMockTrainer` will report `enabled: false`, the overlay renders `null`, and those tests are unaffected. If any of them fail on an unexpected `SensorRegistry` import, add `jest.mock('@/hooks/useMockTrainer', () => ({ useMockTrainer: () => ({ enabled: false }) }))` to that test file rather than changing the component.

- [ ] **Step 6: Commit**

```bash
git add app/ride.tsx app/freeRide.tsx app/courseRide.tsx
git commit -m "feat: show simulated trainer controls on the ride screens"
```

- [ ] **Step 7: Manual verification**

Start the app, go to Settings, and turn on **Simulated trainer**. The panel should show "Mock Trainer" as connected and hide the scan button. Then:

1. Start a workout ride. Power, cadence and speed populate; the SIM pill appears under the title.
2. Turn on ERG. Watts should ramp toward the interval target over a few seconds rather than snapping.
3. Expand the SIM pill, press `+25` a few times, and confirm the ride goes out of zone.
4. Press `COAST` and confirm power drops to 0; press it again to recover.
5. Press `DROP` and confirm the trainer status goes red and the reconnect path appears. Reconnect and confirm the stream resumes.
6. Start a course ride and confirm watts rise on climbs and the course advances.

---

## Verification

Full suite and typecheck must both be clean:

```bash
npm run typecheck && npm test
```

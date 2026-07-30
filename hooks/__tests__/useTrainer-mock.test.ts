import { act, renderHook } from '@testing-library/react-native';

import { useTrainer } from '@/hooks/useTrainer';
import * as BleManagerProvider from '@/services/ble/BleManagerProvider';
import { saveMockEnabled } from '@/services/sensors/persistence';
import { SensorRegistry } from '@/services/sensors/SensorRegistry';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

/**
 * Drains the microtask queue without depending on real or fake timers, so it
 * works regardless of the timer mode a given test uses. Persistence loads
 * and the registry's mock-swap queue are both plain promise chains (no
 * setTimeout involved), so this is enough to let a mount effect's
 * `loadMockEnabled().then(...)` settle.
 */
async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 20; i++) {
    await Promise.resolve();
  }
}

describe('useTrainer simulated trainer integration', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(async () => {
    // MockTrainerDevice runs a real 1 Hz setInterval while connected; always
    // swap it back out so no interval leaks into the next test.
    await act(async () => {
      await SensorRegistry.setMockEnabled(false);
    });
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('reports supported=true in mock mode even when BLE is unsupported', async () => {
    // This is the load-bearing case: isBleSupported() is false on the iOS
    // Simulator, and DevicesPanel/RideTrainerChrome both bail out entirely
    // when `supported` is false. Mock mode must override that.
    jest.spyOn(BleManagerProvider, 'isBleSupported').mockReturnValue(false);

    const { result } = await renderHook(() => useTrainer());

    expect(result.current.supported).toBe(false);

    await act(async () => {
      await result.current.setMockEnabled(true);
    });

    expect(result.current.supported).toBe(true);
  });

  it('propagates mock mode to other useTrainer instances via the status subscription', async () => {
    const a = await renderHook(() => useTrainer());
    const b = await renderHook(() => useTrainer());

    expect(a.result.current.mockEnabled).toBe(false);
    expect(b.result.current.mockEnabled).toBe(false);

    // Toggle through instance A only; instance B never calls setMockEnabled
    // itself, so it can only learn about the change through the registry's
    // subscribeStatus refresh inside the mount effect.
    await act(async () => {
      await a.result.current.setMockEnabled(true);
    });

    expect(a.result.current.mockEnabled).toBe(true);
    expect(b.result.current.mockEnabled).toBe(true);
  });

  it('restores mock mode on mount when the persisted flag is already true', async () => {
    // Seed persistence before the hook ever mounts, then confirm mounting
    // brings mock mode up on its own. This is written to fail if the mount
    // effect's guard (`if (saved && !SensorRegistry.isMockEnabled())`) had
    // its polarity inverted.
    await saveMockEnabled(true);
    expect(SensorRegistry.isMockEnabled()).toBe(false);

    const { result } = await renderHook(() => useTrainer());

    await act(async () => {
      await flushMicrotasks();
    });

    expect(SensorRegistry.isMockEnabled()).toBe(true);
    expect(result.current.mockEnabled).toBe(true);
  });
});

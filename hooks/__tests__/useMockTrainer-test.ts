import { act, renderHook } from '@testing-library/react-native';

import { useMockTrainer } from '@/hooks/useMockTrainer';
import { SensorRegistry } from '@/services/sensors/SensorRegistry';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

describe('useMockTrainer', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(async () => {
    // MockTrainerDevice runs a real 1 Hz setInterval while connected; always
    // swap it back out so no interval or mock state leaks into the next test.
    await act(async () => {
      await SensorRegistry.setMockEnabled(false);
    });
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('reflects mock mode, including for a hook mounted before the toggle', async () => {
    const { result } = await renderHook(() => useMockTrainer());

    expect(result.current.enabled).toBe(false);

    // Toggling happens on the registry directly, not through this hook
    // instance. Only the status subscription set up in the mount effect can
    // bring `enabled` up to date.
    await act(async () => {
      await SensorRegistry.setMockEnabled(true);
    });

    expect(result.current.enabled).toBe(true);
  });

  it('subscribes to the registry once per mount and unsubscribes on unmount', async () => {
    // Reach past the public API to observe the registry's own bookkeeping,
    // so this fails on a double-subscribe (extra listener after a rerender)
    // or a missing cleanup (listener surviving unmount) rather than just on
    // a call count against a spy we control.
    const registry = SensorRegistry as unknown as {
      statusListeners: Set<unknown>;
    };
    const before = registry.statusListeners.size;

    const { rerender, unmount } = await renderHook(() => useMockTrainer());
    expect(registry.statusListeners.size).toBe(before + 1);

    await rerender(undefined);
    expect(registry.statusListeners.size).toBe(before + 1);

    await unmount();
    expect(registry.statusListeners.size).toBe(before);
  });

  it('stays enabled after drop: the mock instance is not discarded by a disconnect', async () => {
    await act(async () => {
      await SensorRegistry.setMockEnabled(true);
    });

    const { result } = await renderHook(() => useMockTrainer());
    expect(result.current.enabled).toBe(true);

    const mockBefore = SensorRegistry.getMockTrainer();
    expect(mockBefore).not.toBeNull();

    await act(() => {
      result.current.drop();
    });

    // simulateDisconnect() only flips `connected` and clears the tick timer;
    // SensorRegistry's private `mock` field is nulled only by
    // setMockEnabled(false). getMockTrainer() must keep returning the same
    // instance, and the hook (which derives `enabled` from
    // `mock !== null`) must not flip to false.
    expect(SensorRegistry.getMockTrainer()).toBe(mockBefore);
    expect(result.current.enabled).toBe(true);
  });

  it('setBiasWatts and setCoasting write through to the real device', async () => {
    await act(async () => {
      await SensorRegistry.setMockEnabled(true);
    });

    const { result } = await renderHook(() => useMockTrainer());
    const mock = SensorRegistry.getMockTrainer()!;

    await act(() => {
      result.current.setBiasWatts(42);
    });
    expect(mock.biasWatts).toBe(42);

    await act(() => {
      result.current.setCoasting(true);
    });
    expect(mock.coasting).toBe(true);
  });
});

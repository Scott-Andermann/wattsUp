import AsyncStorage from '@react-native-async-storage/async-storage';

import type { IndoorBikeSample } from '../../ble/ftmsParse';
import { MOCK_DEVICE_ID, MOCK_DEVICE_NAME } from '../MockTrainerDevice';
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

  it('surfaces a failed persistence write to the caller but keeps the swap queue usable afterwards', async () => {
    const setItemSpy = jest
      .spyOn(AsyncStorage, 'setItem')
      .mockRejectedValueOnce(new Error('disk full'));

    await expect(SensorRegistry.setMockEnabled(true)).rejects.toThrow(
      'disk full',
    );
    expect(SensorRegistry.isMockEnabled()).toBe(false);

    setItemSpy.mockRestore();

    // The queue must not be permanently wedged by the prior rejection.
    await SensorRegistry.setMockEnabled(true);
    expect(SensorRegistry.isMockEnabled()).toBe(true);
  });
});

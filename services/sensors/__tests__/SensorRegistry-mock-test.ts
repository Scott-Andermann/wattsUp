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

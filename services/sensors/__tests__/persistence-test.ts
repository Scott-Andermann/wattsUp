import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  clearLastDevice,
  loadLastDevice,
  saveLastDevice,
} from '../persistence';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

describe('sensor persistence', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  it('saves and loads last trainer', async () => {
    await saveLastDevice({
      role: 'trainer',
      deviceId: 'abc-123',
      name: 'KICKR CORE',
    });
    await expect(loadLastDevice('trainer')).resolves.toEqual({
      role: 'trainer',
      deviceId: 'abc-123',
      name: 'KICKR CORE',
    });
  });

  it('forget clears last device', async () => {
    await saveLastDevice({
      role: 'trainer',
      deviceId: 'abc-123',
      name: 'KICKR CORE',
    });
    await clearLastDevice();
    await expect(loadLastDevice('trainer')).resolves.toBeNull();
  });

  it('ignores mismatched roles', async () => {
    await saveLastDevice({
      role: 'heartRate',
      deviceId: 'hr-1',
      name: 'HRM',
    });
    await expect(loadLastDevice('trainer')).resolves.toBeNull();
  });
});

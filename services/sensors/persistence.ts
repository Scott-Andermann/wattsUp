import AsyncStorage from '@react-native-async-storage/async-storage';

import type { PersistedDevice, SensorRole } from '@/utilities/types';

const LAST_DEVICE_KEY = '@wattsup_last_sensor_device';
const LAST_ERG_TARGET_KEY = '@wattsup_last_erg_target';
const MOCK_TRAINER_KEY = '@wattsup_mock_trainer';

export async function loadLastDevice(
  role: SensorRole = 'trainer',
): Promise<PersistedDevice | null> {
  try {
    const raw = await AsyncStorage.getItem(LAST_DEVICE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedDevice;
    if (parsed.role !== role || !parsed.deviceId) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function saveLastDevice(device: PersistedDevice): Promise<void> {
  await AsyncStorage.setItem(LAST_DEVICE_KEY, JSON.stringify(device));
}

export async function clearLastDevice(): Promise<void> {
  await AsyncStorage.removeItem(LAST_DEVICE_KEY);
}

export async function loadLastErgTarget(): Promise<number | null> {
  try {
    const raw = await AsyncStorage.getItem(LAST_ERG_TARGET_KEY);
    if (raw == null) return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

export async function saveLastErgTarget(watts: number): Promise<void> {
  await AsyncStorage.setItem(LAST_ERG_TARGET_KEY, String(watts));
}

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

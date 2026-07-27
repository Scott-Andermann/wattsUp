import { Platform, PermissionsAndroid } from 'react-native';
import { BleManager, State } from 'react-native-ble-plx';

let manager: BleManager | null = null;

export function isBleSupported(): boolean {
  return Platform.OS === 'ios' || Platform.OS === 'android';
}

export function getBleManager(): BleManager {
  if (!isBleSupported()) {
    throw new Error('Bluetooth LE is not available on this platform');
  }
  if (!manager) {
    manager = new BleManager();
  }
  return manager;
}

export async function requestBluetoothPermissions(): Promise<boolean> {
  if (Platform.OS === 'ios') {
    return true;
  }
  if (Platform.OS !== 'android') {
    return false;
  }

  const apiLevel = typeof Platform.Version === 'number'
    ? Platform.Version
    : parseInt(String(Platform.Version), 10);

  if (apiLevel < 31) {
    const granted = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
    );
    return granted === PermissionsAndroid.RESULTS.GRANTED;
  }

  const result = await PermissionsAndroid.requestMultiple([
    PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
    PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
    PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
  ]);

  return (
    result['android.permission.BLUETOOTH_CONNECT'] ===
      PermissionsAndroid.RESULTS.GRANTED &&
    result['android.permission.BLUETOOTH_SCAN'] ===
      PermissionsAndroid.RESULTS.GRANTED &&
    result['android.permission.ACCESS_FINE_LOCATION'] ===
      PermissionsAndroid.RESULTS.GRANTED
  );
}

export async function waitForPoweredOn(
  timeoutMs = 8000,
): Promise<State> {
  const ble = getBleManager();
  const current = await ble.state();
  if (current === State.PoweredOn) {
    return current;
  }

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      sub.remove();
      reject(new Error('Bluetooth did not power on in time'));
    }, timeoutMs);

    const sub = ble.onStateChange((state) => {
      if (state === State.PoweredOn) {
        clearTimeout(timer);
        sub.remove();
        resolve(state);
      } else if (state === State.Unauthorized) {
        clearTimeout(timer);
        sub.remove();
        reject(new Error('Bluetooth permission denied'));
      }
    }, true);
  });
}

export async function getBluetoothState(): Promise<State> {
  if (!isBleSupported()) {
    return State.Unsupported;
  }
  return getBleManager().state();
}

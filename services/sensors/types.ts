export type SensorRole = 'trainer' | 'heartRate';

export type ConnectionStatus =
  | 'idle'
  | 'scanning'
  | 'connecting'
  | 'connected'
  | 'disconnected'
  | 'error'
  | 'bluetoothOff'
  | 'permissionDenied';

export interface PersistedDevice {
  role: SensorRole;
  deviceId: string;
  name: string;
}

export interface ScannedDevice {
  id: string;
  name: string;
  rssi: number | null;
}

/** Tick shape shared with the future gamification feed seam. */
export interface SensorTick {
  watts: number;
  cadence?: number;
  /** Instantaneous speed, only sent when the machine clears the More Data flag. */
  speedKph?: number;
  hr?: number;
  dt: number;
}

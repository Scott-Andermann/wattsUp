import { State } from 'react-native-ble-plx';

import {
  getBleManager,
  getBluetoothState,
  isBleSupported,
  requestBluetoothPermissions,
  waitForPoweredOn,
} from '../ble/BleManagerProvider';
import { TrainerDevice } from '../ble/TrainerDevice';
import { FTMS_SERVICE_UUID } from '../ble/uuids';
import {
  MOCK_DEVICE_ID,
  MOCK_DEVICE_NAME,
  MockTrainerDevice,
} from './MockTrainerDevice';
import {
  clearLastDevice,
  loadLastDevice,
  saveLastDevice,
  saveMockEnabled,
} from './persistence';
import type {
  ConnectionStatus,
  PersistedDevice,
  ScannedDevice,
  SensorRole,
} from './types';
import type { SampleListener, Trainer } from './Trainer';

type StatusListener = (status: ConnectionStatus, errorMessage?: string) => void;
type DevicesListener = (devices: ScannedDevice[]) => void;

const AUTO_CONNECT_TIMEOUT_MS = 12000;

class SensorRegistryImpl {
  private trainer: Trainer = new TrainerDevice();
  private status: ConnectionStatus = 'idle';
  private errorMessage?: string;
  private scanned = new Map<string, ScannedDevice>();
  private statusListeners = new Set<StatusListener>();
  private devicesListeners = new Set<DevicesListener>();
  private scanning = false;
  private connectedMeta: PersistedDevice | null = null;
  private unsubTrainerDisconnect: (() => void) | null = null;
  private sampleListeners = new Set<SampleListener>();
  private unsubTrainerSample: (() => void) | null = null;
  private mock: MockTrainerDevice | null = null;
  private mockSwap: Promise<void> = Promise.resolve();

  constructor() {
    this.bindTrainerSample();
  }

  getTrainer(): Trainer {
    return this.trainer;
  }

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

  getStatus(): ConnectionStatus {
    return this.status;
  }

  getErrorMessage(): string | undefined {
    return this.errorMessage;
  }

  getConnectedDevice(): PersistedDevice | null {
    if (!this.trainer.isConnected) return null;
    return (
      this.connectedMeta ?? {
        role: 'trainer',
        deviceId: this.trainer.id!,
        name: this.trainer.name ?? 'Trainer',
      }
    );
  }

  getScannedDevices(): ScannedDevice[] {
    return Array.from(this.scanned.values()).sort(
      (a, b) => (b.rssi ?? -999) - (a.rssi ?? -999),
    );
  }

  subscribeStatus(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    listener(this.status, this.errorMessage);
    return () => this.statusListeners.delete(listener);
  }

  subscribeDevices(listener: DevicesListener): () => void {
    this.devicesListeners.add(listener);
    listener(this.getScannedDevices());
    return () => this.devicesListeners.delete(listener);
  }

  /**
   * Subscribe to trainer samples through the registry rather than the device.
   * The registry re-binds this on every trainer swap, so a subscriber taken
   * out before mock mode is toggled keeps receiving samples afterwards.
   */
  onSample(listener: SampleListener): () => void {
    this.sampleListeners.add(listener);
    return () => this.sampleListeners.delete(listener);
  }

  /** HR role reserved for later — intentionally unsupported in v1. */
  connectHeartRate(_deviceId: string): Promise<void> {
    return Promise.reject(new Error('Heart rate sensors are not implemented yet'));
  }

  async startScan(): Promise<void> {
    if (!isBleSupported()) {
      this.setStatus('error', 'Bluetooth LE is only available on iOS and Android');
      return;
    }

    const permitted = await requestBluetoothPermissions();
    if (!permitted) {
      this.setStatus('permissionDenied', 'Bluetooth permission denied');
      return;
    }

    try {
      await waitForPoweredOn();
    } catch (e) {
      const state = await getBluetoothState();
      if (state === State.Unauthorized) {
        this.setStatus('permissionDenied', 'Bluetooth permission denied');
      } else {
        this.setStatus('bluetoothOff', 'Turn on Bluetooth to scan for trainers');
      }
      return;
    }

    this.scanned.clear();
    this.emitDevices();
    this.scanning = true;
    this.setStatus('scanning');

    getBleManager().startDeviceScan(
      [FTMS_SERVICE_UUID],
      { allowDuplicates: true },
      (error, device) => {
        if (error) {
          this.scanning = false;
          this.setStatus('error', error.message);
          return;
        }
        if (!device) return;
        const name = device.name ?? device.localName ?? 'Unknown trainer';
        this.scanned.set(device.id, {
          id: device.id,
          name,
          rssi: device.rssi,
        });
        this.emitDevices();
      },
    );
  }

  stopScan(): void {
    if (!isBleSupported()) return;
    try {
      getBleManager().stopDeviceScan();
    } catch {
      // ignore
    }
    this.scanning = false;
    if (this.status === 'scanning') {
      this.setStatus(this.trainer.isConnected ? 'connected' : 'idle');
    }
  }

  async connect(deviceId: string, name?: string): Promise<void> {
    if (!isBleSupported()) {
      this.setStatus('error', 'Bluetooth LE is only available on iOS and Android');
      return;
    }

    this.stopScan();
    this.setStatus('connecting');

    try {
      const permitted = await requestBluetoothPermissions();
      if (!permitted) {
        this.setStatus('permissionDenied', 'Bluetooth permission denied');
        return;
      }
      await waitForPoweredOn();
      await this.trainer.connect(deviceId);

      const meta: PersistedDevice = {
        role: 'trainer',
        deviceId,
        name: name ?? this.trainer.name ?? 'Trainer',
      };
      this.connectedMeta = meta;
      await saveLastDevice(meta);
      this.bindTrainerDisconnect();

      this.setStatus('connected');
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Failed to connect';
      this.setStatus('error', message);
      throw e;
    }
  }

  async disconnect(): Promise<void> {
    if (this.mock) {
      await this.setMockEnabled(false);
      return;
    }
    this.stopScan();
    this.unsubTrainerDisconnect?.();
    this.unsubTrainerDisconnect = null;
    await this.trainer.disconnect();
    this.connectedMeta = null;
    this.setStatus('disconnected');
  }

  async forget(): Promise<void> {
    await this.disconnect();
    await clearLastDevice();
    this.setStatus('idle');
  }

  /**
   * Auto-connect to the last trainer. One initial attempt + one retry burst.
   * Does not clear persistence on failure.
   */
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
      return false;
    }

    const last = await loadLastDevice('trainer');
    if (!last) {
      return false;
    }

    if (this.trainer.isConnected && this.trainer.id === last.deviceId) {
      this.setStatus('connected');
      return true;
    }

    const attempt = async (): Promise<boolean> => {
      try {
        const permitted = await requestBluetoothPermissions();
        if (!permitted) {
          this.setStatus('permissionDenied', 'Bluetooth permission denied');
          return false;
        }
        const state = await getBluetoothState();
        if (state !== State.PoweredOn) {
          try {
            await waitForPoweredOn(5000);
          } catch {
            this.setStatus('bluetoothOff', 'Turn on Bluetooth to connect');
            return false;
          }
        }
        this.setStatus('connecting');
        await this.trainer.connect(last.deviceId, AUTO_CONNECT_TIMEOUT_MS);
        this.connectedMeta = last;
        this.bindTrainerDisconnect();
        this.setStatus('connected');
        return true;
      } catch {
        return false;
      }
    };

    if (await attempt()) return true;
    // One retry burst
    await delay(800);
    if (await attempt()) return true;

    this.setStatus(
      'error',
      `Could not reconnect to ${last.name}. Try scanning in Settings.`,
    );
    return false;
  }

  /** Soft reconnect burst used mid-ride after a drop. */
  async reconnectBurst(): Promise<boolean> {
    return this.autoConnectTrainer();
  }

  private bindTrainerDisconnect(): void {
    this.unsubTrainerDisconnect?.();
    this.unsubTrainerDisconnect = this.trainer.onDisconnected(() => {
      this.connectedMeta = null;
      this.setStatus('disconnected', 'Trainer disconnected');
    });
  }

  private bindTrainerSample(): void {
    this.unsubTrainerSample?.();
    this.unsubTrainerSample = this.trainer.onSample((sample) => {
      for (const listener of this.sampleListeners) {
        listener(sample);
      }
    });
  }

  private setStatus(status: ConnectionStatus, errorMessage?: string): void {
    this.status = status;
    this.errorMessage = errorMessage;
    for (const listener of this.statusListeners) {
      listener(status, errorMessage);
    }
  }

  private emitDevices(): void {
    const list = this.getScannedDevices();
    for (const listener of this.devicesListeners) {
      listener(list);
    }
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export const SensorRegistry = new SensorRegistryImpl();

export type { SensorRole };

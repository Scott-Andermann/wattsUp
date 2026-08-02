import type { Device, Subscription } from 'react-native-ble-plx';

import { SIM_CRR, SIM_CW_KG_PER_M } from '@/game/coursePhysics';

import {
  controlPayloadBase64,
  requestControl,
  setSimulationParameters,
  setTargetPower,
  stopControl,
} from './ftmsControl';
import type { SimulationParameters } from './ftmsControl';
import { parseIndoorBikeData } from './ftmsParse';
import type {
  DisconnectListener,
  IndoorBikeSample,
  SampleListener,
  SimErrorListener,
  Trainer,
} from '@/services/types';
import { getBleManager } from './BleManagerProvider';
import {
  FITNESS_MACHINE_CONTROL_POINT_UUID,
  FTMS_SERVICE_UUID,
  INDOOR_BIKE_DATA_UUID,
} from './uuids';

const DEFAULT_CONNECT_TIMEOUT_MS = 15000;

export class TrainerDevice implements Trainer {
  private device: Device | null = null;
  private monitorSub: Subscription | null = null;
  private disconnectSub: Subscription | null = null;
  private sampleListeners = new Set<SampleListener>();
  private disconnectListeners = new Set<DisconnectListener>();
  private ergEnabled = false;
  private simGradePct: number | null = null;
  private targetWatts = 150;
  private hasControl = false;

  get id(): string | null {
    return this.device?.id ?? null;
  }

  get name(): string | null {
    return this.device?.name ?? this.device?.localName ?? null;
  }

  get isConnected(): boolean {
    return this.device != null;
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

  async connect(
    deviceId: string,
    timeoutMs = DEFAULT_CONNECT_TIMEOUT_MS,
  ): Promise<void> {
    const manager = getBleManager();
    await this.disconnect();

    const connected = await manager.connectToDevice(deviceId, {
      timeout: timeoutMs,
      autoConnect: false,
    });
    const discovered = await connected.discoverAllServicesAndCharacteristics();
    this.device = discovered;

    this.disconnectSub = manager.onDeviceDisconnected(deviceId, (_err) => {
      this.cleanupConnection(true);
    });

    this.monitorSub = discovered.monitorCharacteristicForService(
      FTMS_SERVICE_UUID,
      INDOOR_BIKE_DATA_UUID,
      (error, characteristic) => {
        if (error) {
          return;
        }
        const value = characteristic?.value;
        if (!value) return;
        const sample = parseIndoorBikeData(value);
        if (!sample) return;
        for (const listener of this.sampleListeners) {
          listener(sample);
        }
      },
    );
  }

  async disconnect(): Promise<void> {
    if (this.ergEnabled) {
      try {
        await this.setErgEnabled(false);
      } catch {
        // best-effort
      }
    }
    if (this.simGradePct !== null) {
      try {
        await this.releaseSim();
      } catch {
        // best-effort
      }
    }
    const id = this.device?.id;
    this.cleanupConnection(false);
    if (id) {
      try {
        await getBleManager().cancelDeviceConnection(id);
      } catch {
        // already disconnected
      }
    }
  }

  async setTargetWatts(watts: number): Promise<void> {
    this.targetWatts = clampWatts(watts);
    if (this.ergEnabled) {
      await this.writeTargetPower(this.targetWatts);
    }
  }

  async setErgEnabled(enabled: boolean): Promise<void> {
    if (!this.device) {
      throw new Error('Trainer not connected');
    }

    if (enabled) {
      await this.ensureControl();
      await this.writeTargetPower(this.targetWatts);
      this.ergEnabled = true;
      return;
    }

    this.ergEnabled = false;
    try {
      await this.writeControl(stopControl());
    } catch {
      // best-effort release
    }
    this.hasControl = false;
  }

  /**
   * Put the trainer into simulation mode at `gradePct`.
   *
   * We do not read the Fitness Machine Feature characteristic (0x2ACC) to
   * check that simulation is supported — we write and let a rejection surface
   * as an error. Revisit if trainers turn up that reject 0x11: the feature
   * bit is the principled gate, and reading it would let the UI say so before
   * the ride starts rather than during it.
   *
   * ERG and simulation are mutually exclusive on the machine, so entering sim
   * releases any ERG hold first.
   */
  async setDesiredSim(params: SimulationParameters): Promise<void> {
    await this.setSimGrade(params.gradePct);
  }

  async setSimGrade(gradePct: number): Promise<void> {
    if (!this.device) {
      throw new Error('Trainer not connected');
    }
    if (this.ergEnabled) {
      await this.setErgEnabled(false);
    }

    await this.ensureControl();
    await this.writeControl(
      setSimulationParameters({
        windSpeedMps: 0,
        gradePct,
        crr: SIM_CRR,
        cw: SIM_CW_KG_PER_M,
      }),
    );
    this.simGradePct = gradePct;
  }

  /** Release simulation on the way out of a course ride; keep GATT connected. */
  async releaseSim(): Promise<void> {
    if (this.simGradePct === null) return;

    this.simGradePct = null;
    try {
      await this.writeControl(stopControl());
    } catch {
      // best-effort release
    }
    this.hasControl = false;
  }

  onSimError(_listener: SimErrorListener): () => void {
    return () => {};
  }

  private async ensureControl(): Promise<void> {
    if (this.hasControl) return;
    await this.writeControl(requestControl());
    this.hasControl = true;
  }

  private async writeTargetPower(watts: number): Promise<void> {
    await this.ensureControl();
    await this.writeControl(setTargetPower(watts));
  }

  private async writeControl(bytes: number[]): Promise<void> {
    if (!this.device) {
      throw new Error('Trainer not connected');
    }
    await this.device.writeCharacteristicWithResponseForService(
      FTMS_SERVICE_UUID,
      FITNESS_MACHINE_CONTROL_POINT_UUID,
      controlPayloadBase64(bytes),
    );
  }

  private cleanupConnection(notify: boolean): void {
    this.monitorSub?.remove();
    this.monitorSub = null;
    this.disconnectSub?.remove();
    this.disconnectSub = null;
    this.device = null;
    this.ergEnabled = false;
    this.simGradePct = null;
    this.hasControl = false;
    if (notify) {
      for (const listener of this.disconnectListeners) {
        listener();
      }
    }
  }
}

function clampWatts(watts: number): number {
  if (!Number.isFinite(watts)) return 0;
  return Math.max(0, Math.min(1000, Math.round(watts)));
}

export { clampWatts };

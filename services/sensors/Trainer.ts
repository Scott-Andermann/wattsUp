import type { IndoorBikeSample } from '../ble/ftmsParse';

export type SampleListener = (sample: IndoorBikeSample) => void;
export type DisconnectListener = (error?: Error) => void;

/**
 * What the app needs from a trainer. Implemented by the real BLE
 * `TrainerDevice` and by `MockTrainerDevice`, so `SensorRegistry` can swap
 * between them without any consumer noticing.
 */
export interface Trainer {
  readonly id: string | null;
  readonly name: string | null;
  readonly isConnected: boolean;
  readonly isErgEnabled: boolean;
  readonly currentTargetWatts: number;
  readonly currentSimGradePct: number | null;
  onSample(listener: SampleListener): () => void;
  onDisconnected(listener: DisconnectListener): () => void;
  connect(deviceId: string, timeoutMs?: number): Promise<void>;
  disconnect(): Promise<void>;
  setTargetWatts(watts: number): Promise<void>;
  setErgEnabled(enabled: boolean): Promise<void>;
  setSimGrade(gradePct: number): Promise<void>;
  releaseSim(): Promise<void>;
}

/**
 * Types read across more than one `services/` subdirectory. No logic.
 *
 * These are the trainer-transport contracts `ble/` and `sensors/` both speak:
 * the raw FTMS sample, the listener signatures, and the `Trainer` interface the
 * real BLE device and the mock both implement. They live at the `services/`
 * root because neither subdirectory owns them.
 *
 * Types the rest of the app also reads — `SensorTick`, `ConnectionStatus`,
 * `PersistedDevice`, `ScannedDevice`, `SensorRole`, `UserProfile` and the
 * persisted-document shapes — live in `utilities/types.ts`.
 */

import type { SimulationParameters } from '@/services/ble/ftmsControl';

/** One decoded FTMS Indoor Bike Data notification. */
export interface IndoorBikeSample {
  watts?: number;
  cadenceRpm?: number;
  speedKph?: number;
}

export type SampleListener = (sample: IndoorBikeSample) => void;
export type DisconnectListener = (error?: Error) => void;
export type SimErrorListener = (message: string | null) => void;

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
  setDesiredSim(params: SimulationParameters): Promise<void>;
  setSimGrade(gradePct: number): Promise<void>;
  /** Composite terrain + brake + draft grade, as a race feels it. */
  setRaceSim(
    terrainGradePct: number,
    brakeSpikePct: number,
    draftOffsetPct: number,
  ): Promise<void>;
  releaseSim(): Promise<void>;
  onSimError(listener: SimErrorListener): () => void;
}

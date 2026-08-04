import {
  advanceVirtualSpeed,
  mpsToKph,
  SIM_CRR,
  SIM_CW_KG_PER_M,
  totalMassKg,
} from '@/game/coursePhysics';
import { mulberry32 } from '@/game/storySignature';
import {
  compositeGrade,
  RACE_MAX_TRAINER_GRADE_PCT,
} from '@/services/ble/TrainerDevice';

import type { SimulationParameters } from '@/services/ble/ftmsControl';
import type {
  DisconnectListener,
  IndoorBikeSample,
  SampleListener,
  SimErrorListener,
  Trainer,
} from '@/services/types';

export const MOCK_DEVICE_ID = 'mock-trainer';
export const MOCK_DEVICE_NAME = 'Mock Trainer';

/** What the simulated rider holds when nothing is steering them. */
export const BASE_EFFORT_W = 180;

const TICK_MS = 1000;
/** Seconds for the eased power to cover ~63% of a step. */
const EASE_TAU_SEC = 3;
const NOISE_W = 8;
const WANDER_PERIOD_SEC = 20;
const WANDER_FRACTION = 0.15;
/** Extra effort per percent of grade: 8% costs the rider ~48% more. */
const GRADE_SENSITIVITY = 0.06;
const MIN_EFFORT_FACTOR = 0.5;
const MAX_EFFORT_FACTOR = 2.0;
const BASE_CADENCE_RPM = 88;
const MIN_CADENCE_RPM = 60;
const MAX_CADENCE_RPM = 100;
/** Watts above or below base that move cadence by one rpm. */
const CADENCE_WATTS_PER_RPM = 25;
/** Same range the real device clamps ERG targets to. */
const MAX_TARGET_W = 1000;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * A trainer that is not there.
 *
 * Implements the same `Trainer` seam as the real BLE device, so every
 * consumer above `SensorRegistry` — status, ERG, simulation grade, the ride
 * reducers — runs its production path against synthetic samples.
 *
 * Control writes are always accepted. Mock mode is for debugging the ride
 * screens, not for exercising control-point rejection.
 */
export class MockTrainerDevice implements Trainer {
  private connected = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private sampleListeners = new Set<SampleListener>();
  private disconnectListeners = new Set<DisconnectListener>();

  private ergEnabled = false;
  private simGradePct: number | null = null;
  private targetWatts = 150;

  private readonly rng: () => number;
  private elapsedSec = 0;
  private easedWatts = 0;
  private wanderOffsetW = 0;
  private speedMps = 0;
  private bias = 0;
  private coast = false;

  constructor(seed = 1) {
    this.rng = mulberry32(seed);
  }

  get id(): string | null {
    return this.connected ? MOCK_DEVICE_ID : null;
  }

  get name(): string | null {
    return this.connected ? MOCK_DEVICE_NAME : null;
  }

  get isConnected(): boolean {
    return this.connected;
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

  /** Dev-overlay offset added to every emitted sample. */
  get biasWatts(): number {
    return this.bias;
  }

  get coasting(): boolean {
    return this.coast;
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

  async connect(_deviceId: string, _timeoutMs?: number): Promise<void> {
    if (this.connected) return;
    this.connected = true;
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  async disconnect(): Promise<void> {
    this.teardown(false);
  }

  async setTargetWatts(watts: number): Promise<void> {
    this.targetWatts = Number.isFinite(watts)
      ? clamp(Math.round(watts), 0, MAX_TARGET_W)
      : 0;
  }

  async setErgEnabled(enabled: boolean): Promise<void> {
    this.ergEnabled = enabled;
    if (enabled) {
      this.simGradePct = null;
    }
  }

  async setDesiredSim(params: SimulationParameters): Promise<void> {
    this.ergEnabled = false;
    this.simGradePct = params.gradePct;
  }

  async setSimGrade(gradePct: number): Promise<void> {
    await this.setDesiredSim({
      windSpeedMps: 0,
      gradePct,
      crr: SIM_CRR,
      cw: SIM_CW_KG_PER_M,
    });
  }

  async setRaceSim(
    terrainGradePct: number,
    brakeSpikePct: number,
    draftOffsetPct: number,
  ): Promise<void> {
    await this.setDesiredSim({
      windSpeedMps: 0,
      gradePct: compositeGrade(
        terrainGradePct,
        brakeSpikePct,
        draftOffsetPct,
        RACE_MAX_TRAINER_GRADE_PCT,
      ),
      crr: SIM_CRR,
      cw: SIM_CW_KG_PER_M,
    });
  }

  async releaseSim(): Promise<void> {
    this.simGradePct = null;
  }

  onSimError(_listener: SimErrorListener): () => void {
    return () => {};
  }

  setBiasWatts(watts: number): void {
    this.bias = Math.round(watts);
  }

  setCoasting(coasting: boolean): void {
    this.coast = coasting;
  }

  /** Drop the link the way a real trainer does, so the UI sees a disconnect. */
  simulateDisconnect(): void {
    this.teardown(true);
  }

  private teardown(notify: boolean): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.connected = false;
    if (notify) {
      for (const listener of this.disconnectListeners) {
        listener();
      }
    }
  }

  /** The effort the rider is aiming at this second, before easing and noise. */
  private targetEffortWatts(): number {
    if (this.ergEnabled) {
      return this.targetWatts;
    }
    if (this.simGradePct !== null) {
      const factor = clamp(
        1 + this.simGradePct * GRADE_SENSITIVITY,
        MIN_EFFORT_FACTOR,
        MAX_EFFORT_FACTOR,
      );
      return BASE_EFFORT_W * factor;
    }
    return BASE_EFFORT_W + this.wanderOffsetW;
  }

  private tick(): void {
    this.elapsedSec += 1;

    if (this.elapsedSec % WANDER_PERIOD_SEC === 0) {
      this.wanderOffsetW =
        (this.rng() * 2 - 1) * WANDER_FRACTION * BASE_EFFORT_W;
    }

    // Easing is what makes an ERG step ramp instead of snap, and is most of
    // what makes the stream read as a real rider.
    const alpha = 1 - Math.exp(-1 / EASE_TAU_SEC);
    if (this.coast) {
      this.easedWatts = 0;
    } else {
      this.easedWatts += (this.targetEffortWatts() - this.easedWatts) * alpha;
    }

    const noise = (this.rng() * 2 - 1) * NOISE_W;
    const watts = this.coast
      ? 0
      : Math.max(0, Math.round(this.easedWatts + noise + this.bias));

    this.speedMps = advanceVirtualSpeed({
      watts,
      gradePct: this.simGradePct ?? 0,
      massKg: totalMassKg(null),
      speedMps: this.speedMps,
      dt: TICK_MS / 1000,
    });

    const cadenceRpm =
      watts <= 0
        ? 0
        : Math.round(
            clamp(
              BASE_CADENCE_RPM -
                (watts - BASE_EFFORT_W) / CADENCE_WATTS_PER_RPM,
              MIN_CADENCE_RPM,
              MAX_CADENCE_RPM,
            ),
          );

    const sample: IndoorBikeSample = {
      watts,
      cadenceRpm,
      speedKph: Math.round(mpsToKph(this.speedMps) * 10) / 10,
    };

    for (const listener of this.sampleListeners) {
      listener(sample);
    }
  }
}

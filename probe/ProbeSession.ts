/**
 * Drives the probe protocol against a real trainer and records what happened.
 *
 * This deliberately does not go through `TrainerDevice` or `SensorRegistry`:
 * those clamp `cw` to `SIM_CW_KG_PER_M` and hide the control-point round trip,
 * and both are exactly what issue #6 needs to see. The session owns its own
 * GATT connection and writes opcode 0x11 itself. A trainer accepts one central
 * at a time, so the caller must disconnect the registry first.
 *
 * Nothing here is unit-tested — it cannot be. The BLE Simulator does not
 * exist, and the mock trainer is the wrong instrument for a ticket asking what
 * real firmware does. The pure parts it leans on (`protocol`, `analysis`,
 * `trace`) carry the tests.
 */

import type { Device, Subscription } from 'react-native-ble-plx';

import { getBleManager } from '@/services/ble/BleManagerProvider';
import {
  controlPayloadBase64,
  requestControl,
  setSimulationParameters,
  stopControl,
} from '@/services/ble/ftmsControl';
import { parseIndoorBikeData } from '@/services/ble/ftmsParse';
import {
  FITNESS_MACHINE_CONTROL_POINT_UUID,
  FITNESS_MACHINE_STATUS_UUID,
  FTMS_SERVICE_UUID,
  INDOOR_BIKE_DATA_UUID,
} from '@/services/ble/uuids';

import { analyseProbeTrace } from './analysis';
import { DEFAULT_PROBE_CONFIG, buildProbeProtocol } from './protocol';
import type {
  ProbeEvent,
  ProbePhaseId,
  ProbeReport,
  ProbeStep,
  SpikeRating,
} from './types';

export type ProbeStatus =
  | 'idle'
  | 'connecting'
  | 'running'
  | 'finished'
  | 'error';

export interface ProbeSessionState {
  status: ProbeStatus;
  phase: ProbePhaseId | null;
  cue: string;
  elapsedMs: number;
  stepIndex: number;
  stepCount: number;
  /** The rider owes a FELT IT tap for the write in force. */
  awaitingFelt: boolean;
  /** The rider owes a deceleration rating for the spike in force. */
  awaitingRating: boolean;
  writes: number;
  writeErrors: number;
  errorMessage?: string;
}

const INITIAL_STATE: ProbeSessionState = {
  status: 'idle',
  phase: null,
  cue: '',
  elapsedMs: 0,
  stepIndex: 0,
  stepCount: 0,
  awaitingFelt: false,
  awaitingRating: false,
  writes: 0,
  writeErrors: 0,
};

type Listener = (state: ProbeSessionState) => void;

function now(): number {
  return typeof performance !== 'undefined' &&
    typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function base64ToBytes(value: string): number[] {
  if (typeof Buffer !== 'undefined') {
    return Array.from(Buffer.from(value, 'base64'));
  }
  const binary = atob(value);
  return Array.from(binary, (c) => c.charCodeAt(0));
}

export class ProbeSession {
  private device: Device | null = null;
  private subscriptions: Subscription[] = [];
  private events: ProbeEvent[] = [];
  private steps: ProbeStep[] = buildProbeProtocol();
  private state: ProbeSessionState = INITIAL_STATE;
  private listeners = new Set<Listener>();
  private startedAt = 0;
  private seq = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** The write the rider is currently being asked to react to. */
  private askSeq: number | null = null;
  /**
   * Tracked apart from `askSeq` because a rating outlives its spike, and by
   * the time it arrives `askSeq` may have moved on to the release.
   */
  private ratingSeq: number | null = null;

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  getState(): ProbeSessionState {
    return this.state;
  }

  getEvents(): ProbeEvent[] {
    return this.events;
  }

  getReport(): ProbeReport {
    return analyseProbeTrace(this.events);
  }

  async start(deviceId: string, riderMassKg: number): Promise<void> {
    if (this.state.status === 'connecting' || this.state.status === 'running') {
      return;
    }

    this.events = [];
    this.seq = 0;
    this.askSeq = null;
    this.ratingSeq = null;
    this.steps = buildProbeProtocol();
    this.patch({
      ...INITIAL_STATE,
      status: 'connecting',
      stepCount: this.steps.length,
    });

    try {
      const manager = getBleManager();
      const connected = await manager.connectToDevice(deviceId, {
        autoConnect: false,
      });
      this.device = await connected.discoverAllServicesAndCharacteristics();

      this.startedAt = now();
      this.record({
        t: 0,
        kind: 'run',
        startedAtIso: new Date().toISOString(),
        trainerName: this.device.name ?? this.device.localName ?? 'unknown',
        riderMassKg,
      });

      this.monitor(INDOOR_BIKE_DATA_UUID, (value) => {
        const sample = parseIndoorBikeData(value);
        if (sample) this.record({ t: this.elapsed(), kind: 'sample', ...sample });
      });
      // Response codes to our writes — the protocol half of the latency the
      // research doc separates from actuation.
      this.monitor(FITNESS_MACHINE_CONTROL_POINT_UUID, (value) => {
        this.record({
          t: this.elapsed(),
          kind: 'indication',
          payload: base64ToBytes(value),
        });
      });
      // Machine-initiated changes: a trainer dropping out of sim mode on its
      // own would otherwise look like a dead write.
      this.monitor(FITNESS_MACHINE_STATUS_UUID, (value) => {
        this.record({
          t: this.elapsed(),
          kind: 'status',
          payload: base64ToBytes(value),
        });
      });

      await this.writeControlPoint(requestControl());

      this.patch({ status: 'running' });
      this.scheduleNext(0);
    } catch (e) {
      await this.teardown();
      this.patch({
        status: 'error',
        errorMessage: e instanceof Error ? e.message : 'Failed to start probe',
      });
    }
  }

  /** The rider felt the resistance change. Timed against the write in force. */
  felt(): void {
    if (this.askSeq === null || !this.state.awaitingFelt) return;
    this.record({ t: this.elapsed(), kind: 'felt', seq: this.askSeq });
    this.patch({ awaitingFelt: false });
  }

  rate(value: SpikeRating): void {
    if (this.ratingSeq === null || !this.state.awaitingRating) return;
    this.record({
      t: this.elapsed(),
      kind: 'rating',
      seq: this.ratingSeq,
      value,
    });
    this.patch({ awaitingRating: false });
  }

  note(text: string): void {
    this.record({ t: this.elapsed(), kind: 'note', text });
  }

  /** Stop early. The trace up to here is still worth analysing. */
  async abort(): Promise<void> {
    await this.finish('finished');
  }

  private elapsed(): number {
    return Math.round(now() - this.startedAt);
  }

  private monitor(
    characteristicUuid: string,
    onValue: (value: string) => void,
  ): void {
    const sub = this.device!.monitorCharacteristicForService(
      FTMS_SERVICE_UUID,
      characteristicUuid,
      (error, characteristic) => {
        if (error || !characteristic?.value) return;
        onValue(characteristic.value);
      },
    );
    this.subscriptions.push(sub);
  }

  /**
   * Fire the next step at its scheduled offset, measured from the run start so
   * a slow write cannot push the whole schedule late. Writes are deliberately
   * not awaited before scheduling the one after: at the fast rungs, issuing a
   * write while the previous procedure is still open is the thing under test.
   */
  private scheduleNext(index: number): void {
    const step = this.steps[index];
    if (!step) {
      // Let the final release land before tearing the connection down.
      this.timer = setTimeout(
        () => void this.finish('finished'),
        DEFAULT_PROBE_CONFIG.tailMs,
      );
      return;
    }

    const delayMs = Math.max(0, this.startedAt + step.atMs - now());
    this.timer = setTimeout(() => {
      void this.performStep(step, index);
      this.scheduleNext(index + 1);
    }, delayMs);
  }

  private async performStep(step: ProbeStep, index: number): Promise<void> {
    if (this.state.phase !== step.phase) {
      this.record({ t: this.elapsed(), kind: 'phase', phase: step.phase });
    }

    const seq = this.seq++;
    const payload = setSimulationParameters(step.params);
    this.record({
      t: this.elapsed(),
      kind: 'write',
      seq,
      phase: step.phase,
      params: step.params,
      payload,
      ...(step.rungMs === undefined ? {} : { rungMs: step.rungMs }),
    });

    if (step.ask) {
      this.askSeq = seq;
    }
    if (step.ask === 'feltAndRate') {
      this.ratingSeq = seq;
    }
    this.patch({
      phase: step.phase,
      cue: step.cue,
      stepIndex: index + 1,
      writes: this.state.writes + 1,
      awaitingFelt: step.ask !== undefined,
      // A rating outlives its spike: asking for one at 14 % with the legs full
      // gets a worse answer. It stands through the release and settle, and
      // lapses when the spike phase ends.
      awaitingRating:
        step.ask === 'feltAndRate'
          ? true
          : step.phase === 'gradeSpike' && this.state.awaitingRating,
    });

    const startedAt = now();
    try {
      await this.writeControlPoint(payload);
      this.record({
        t: this.elapsed(),
        kind: 'writeAck',
        seq,
        roundTripMs: Math.round(now() - startedAt),
      });
    } catch (e) {
      this.record({
        t: this.elapsed(),
        kind: 'writeError',
        seq,
        roundTripMs: Math.round(now() - startedAt),
        message: e instanceof Error ? e.message : String(e),
      });
      this.patch({ writeErrors: this.state.writeErrors + 1 });
    }
  }

  private async writeControlPoint(bytes: number[]): Promise<void> {
    await this.device!.writeCharacteristicWithResponseForService(
      FTMS_SERVICE_UUID,
      FITNESS_MACHINE_CONTROL_POINT_UUID,
      controlPayloadBase64(bytes),
    );
  }

  private async finish(status: ProbeStatus): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;

    // Never leave the rider on a spike. Flatten before releasing control.
    if (this.device) {
      try {
        await this.writeControlPoint(
          setSimulationParameters({
            windSpeedMps: 0,
            gradePct: 0,
            crr: DEFAULT_PROBE_CONFIG.crr,
            cw: DEFAULT_PROBE_CONFIG.baselineCw,
          }),
        );
        await this.writeControlPoint(stopControl());
      } catch {
        // best-effort release
      }
    }

    await this.teardown();
    this.patch({ status, awaitingFelt: false, awaitingRating: false });
  }

  private async teardown(): Promise<void> {
    for (const sub of this.subscriptions) sub.remove();
    this.subscriptions = [];

    const id = this.device?.id;
    this.device = null;
    if (id) {
      try {
        await getBleManager().cancelDeviceConnection(id);
      } catch {
        // already gone
      }
    }
  }

  private record(event: ProbeEvent): void {
    this.events.push(event);
  }

  private patch(partial: Partial<ProbeSessionState>): void {
    this.state = { ...this.state, ...partial };
    for (const listener of this.listeners) listener(this.state);
  }
}

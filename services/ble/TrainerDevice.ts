import type { Device, Subscription } from 'react-native-ble-plx';

import { SIM_CRR, SIM_CW_KG_PER_M } from '@/game/coursePhysics';

import {
  initProcedure,
  reduceProcedure,
  type ProcedureEvent,
  type ProcedureState,
} from './controlPointProcedure';
import {
  controlPayloadBase64,
  requestControl,
  setSimulationParameters,
  setTargetPower,
  simulationParametersEqual,
  stopControl,
} from './ftmsControl';
import type { SimulationParameters } from './ftmsControl';
import { parseIndoorBikeData } from './ftmsParse';
import {
  FTMS_RESULT,
  parseControlPointIndication,
} from './parseControlPointIndication';
import {
  beginWrite,
  initSimReconciler,
  needsWrite as needsSimWrite,
  onDisconnect as simOnDisconnect,
  onWriteFailure,
  onWriteSuccess,
  setDesired,
  type SimReconcilerState,
} from './simReconciler';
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

/**
 * How long a control-point procedure may wait for the indication that ends it
 * (§4.16.4) before we call it not applied. Matches Incyclist's client bound.
 */
export const CONTROL_POINT_INDICATION_TIMEOUT_MS = 800;

/**
 * Cap for the composite race grade (terrain + brake + draft) in percent, set
 * so the trainer stays inside its known linear region.
 */
export const RACE_MAX_TRAINER_GRADE_PCT = 15;

/** A newer desired snapshot replaced the one this Promise was waiting on. */
export class SupersededError extends Error {
  constructor(message = 'Superseded') {
    super(message);
    this.name = 'Superseded';
  }
}

interface ProcedureResult {
  success: boolean;
  /** Result code from the indication; null when the procedure never answered. */
  resultCode: number | null;
}

interface PendingProcedure {
  opCode: number;
  settle(result: ProcedureResult): void;
}

interface SimWaiter {
  params: SimulationParameters;
  resolve(): void;
  reject(error: Error): void;
}

export class TrainerDevice implements Trainer {
  private device: Device | null = null;
  private monitorSub: Subscription | null = null;
  private controlPointSub: Subscription | null = null;
  private disconnectSub: Subscription | null = null;
  private sampleListeners = new Set<SampleListener>();
  private disconnectListeners = new Set<DisconnectListener>();
  private simErrorListeners = new Set<SimErrorListener>();
  private ergEnabled = false;
  private targetWatts = 150;
  private hasControl = false;

  private procedure: ProcedureState = initProcedure();
  private procedureQueue: Promise<unknown> = Promise.resolve();
  private pendingProcedure: PendingProcedure | null = null;
  private indicationTimer: ReturnType<typeof setTimeout> | null = null;

  private sim: SimReconcilerState = initSimReconciler();
  private simWaiters: SimWaiter[] = [];
  private simErrorMessage: string | null = null;
  /** Bumped on teardown so a pump from a dead link cannot block the next one. */
  private connection = 0;
  private pumpingConnection: number | null = null;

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

  /** What the trainer is actually holding, not what we last asked for. */
  get currentSimGradePct(): number | null {
    return this.sim.applied?.gradePct ?? null;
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

    // Subscribing is what configures the control point for indications, and
    // FTMS requires that before any control write (§4.16.3). Nothing may write
    // the control point above this line.
    this.controlPointSub = discovered.monitorCharacteristicForService(
      FTMS_SERVICE_UUID,
      FITNESS_MACHINE_CONTROL_POINT_UUID,
      (error, characteristic) => {
        if (error) {
          return;
        }
        const value = characteristic?.value;
        if (!value) return;
        this.handleIndication(value);
      },
    );

    this.procedure = initProcedure();
    this.hasControl = false;

    // A drop cleared `applied` but kept `desired`, so a reconnect converges to
    // whatever the ride wants now — typically post-brake or current terrain.
    if (needsSimWrite(this.sim)) {
      void this.pumpSim();
    }
  }

  async disconnect(): Promise<void> {
    if (this.device && this.ergEnabled) {
      try {
        await this.setErgEnabled(false);
      } catch {
        // best-effort
      }
    }
    // Only release over a live link. After an unexpected drop the desired sim
    // state has to survive so a reconnect can converge to it.
    if (this.device && (this.sim.desired || this.sim.applied)) {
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
      await this.runProcedure(stopControl());
    } catch {
      // best-effort release
    }
    this.hasControl = false;
  }

  /**
   * Publish the simulation state the trainer should be holding.
   *
   * The returned Promise settles for *this* snapshot: it resolves when the
   * trainer acknowledges it, rejects with `SupersededError` when a newer
   * snapshot replaces it, and rejects on disconnect. A refused or unanswered
   * write does not settle it — the snapshot is reasserted until it lands, and
   * `onSimError` carries the interim complaint to the UI.
   *
   * Desired is recorded even when the link is down. The call still rejects —
   * nothing was applied — but a reconnect converges to what the ride wants
   * now rather than to the last snapshot published over a live link.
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
    // Record before anything that can throw. A snapshot published while the
    // link is down — a brake release, most dangerously — must survive to be
    // what the reconnect pump converges to.
    // Anything still waiting on an older snapshot will never see it applied.
    this.rejectSimWaiters(new SupersededError(), params);
    this.sim = setDesired(this.sim, params).state;

    if (!this.device) {
      throw new Error('Trainer not connected');
    }
    if (this.ergEnabled) {
      await this.setErgEnabled(false);
    }

    // Already there, with no write in flight that would move it away again.
    if (
      !this.sim.inFlight &&
      this.sim.applied &&
      simulationParametersEqual(this.sim.applied, params)
    ) {
      return;
    }

    return new Promise<void>((resolve, reject) => {
      this.simWaiters.push({ params, resolve, reject });
      void this.pumpSim();
    });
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
    const composite = compositeGrade(
      terrainGradePct,
      brakeSpikePct,
      draftOffsetPct,
      RACE_MAX_TRAINER_GRADE_PCT,
    );
    return this.setDesiredSim({
      windSpeedMps: 0,
      gradePct: composite,
      crr: SIM_CRR,
      cw: SIM_CW_KG_PER_M,
    });
  }

  /** Release simulation on the way out of a course ride; keep GATT connected. */
  async releaseSim(): Promise<void> {
    if (!this.sim.desired && !this.sim.applied) return;

    this.sim = setDesired(this.sim, null).state;
    this.rejectSimWaiters(new SupersededError());

    try {
      await this.runProcedure(stopControl());
    } catch {
      // best-effort release
    }
    // Clear applied after the reset lands, so a sim write that was already in
    // flight cannot re-record itself as what the trainer is holding.
    this.sim = simOnDisconnect(this.sim);
    this.hasControl = false;
    this.notifySimError(null);
  }

  onSimError(listener: SimErrorListener): () => void {
    this.simErrorListeners.add(listener);
    return () => {
      this.simErrorListeners.delete(listener);
    };
  }

  private async ensureControl(): Promise<void> {
    if (this.hasControl) return;
    const result = await this.runProcedure(requestControl());
    if (!result.success) {
      throw procedureError('take control of the trainer', result);
    }
    this.hasControl = true;
  }

  private async writeTargetPower(watts: number): Promise<void> {
    await this.ensureControl();
    const result = await this.runProcedure(setTargetPower(watts));
    if (!result.success) {
      this.noteControlLost(result);
      throw procedureError('set the target power', result);
    }
  }

  /**
   * Run one control-point procedure end to end: ATT write, then the indication
   * that ends it (§4.16.4) or the timeout. Callers are serialised because the
   * spec discards an overlapping procedure rather than queueing it — a second
   * write must never be offered while one is still open.
   */
  private runProcedure(bytes: number[]): Promise<ProcedureResult> {
    const run = this.procedureQueue.then(
      () => this.writeProcedure(bytes),
      () => this.writeProcedure(bytes),
    );
    this.procedureQueue = run.catch(() => {});
    return run;
  }

  private async writeProcedure(bytes: number[]): Promise<ProcedureResult> {
    const device = this.device;
    if (!device) {
      throw new Error('Trainer not connected');
    }

    const started = reduceProcedure(this.procedure, { type: 'startWrite' });
    if (!started.accepted) {
      // The queue should have left the gate idle. If it did not, an indication
      // is still outstanding and the spec says do not write.
      throw new Error('Control point busy');
    }
    this.procedure = started.state;

    let settle!: (result: ProcedureResult) => void;
    const result = new Promise<ProcedureResult>((resolve) => {
      settle = resolve;
    });
    const pending: PendingProcedure = { opCode: bytes[0] ?? 0, settle };
    this.pendingProcedure = pending;

    // Armed before the write, so the bound covers the ATT write as well as the
    // indication: a write that never comes back would otherwise hold the gate
    // and the queue behind it open forever.
    this.indicationTimer = setTimeout(() => {
      this.settleProcedure({ type: 'timeout' }, failedProcedure());
    }, CONTROL_POINT_INDICATION_TIMEOUT_MS);

    const written = device
      .writeCharacteristicWithResponseForService(
        FTMS_SERVICE_UUID,
        FITNESS_MACHINE_CONTROL_POINT_UUID,
        controlPayloadBase64(bytes),
      )
      .then(
        () => null,
        (e: unknown) => {
          // The failure may arrive after an indication or the timeout already
          // ended this procedure. Settling then would settle whatever is open
          // now, which is a different procedure.
          if (this.pendingProcedure === pending) {
            this.settleProcedure({ type: 'disconnect' }, failedProcedure());
          }
          return e instanceof Error ? e : new Error(String(e));
        },
      );

    // Whichever comes first: the write failing, or the procedure ending. The
    // write is not awaited past that — an unanswered one is already lost.
    const failure = await Promise.race([written, result.then(() => null)]);
    if (failure) {
      throw failure;
    }

    return result;
  }

  private handleIndication(value: string): void {
    const indication = parseControlPointIndication(value);
    if (!indication) return;
    if (this.procedure.phase !== 'awaitingIndication') return;

    // A response that does not echo the op code we wrote answers some earlier
    // procedure — most likely one we already timed out. Ignoring it leaves the
    // open procedure to its own indication or its timer; settling it here would
    // fail a write on the strength of an answer to a different one.
    const pending = this.pendingProcedure;
    if (pending && pending.opCode !== indication.requestOpCode) return;

    this.settleProcedure(
      { type: 'indication', success: indication.success },
      { success: indication.success, resultCode: indication.resultCode },
    );
  }

  private settleProcedure(event: ProcedureEvent, result: ProcedureResult): void {
    this.procedure = reduceProcedure(this.procedure, event).state;
    if (this.indicationTimer) {
      clearTimeout(this.indicationTimer);
      this.indicationTimer = null;
    }
    const pending = this.pendingProcedure;
    this.pendingProcedure = null;
    pending?.settle(result);
  }

  /**
   * Converge the trainer onto the desired simulation snapshot, writing the
   * latest one each time round rather than replaying the values it passed
   * through.
   */
  private async pumpSim(): Promise<void> {
    const connection = this.connection;
    if (this.pumpingConnection === connection) return;
    this.pumpingConnection = connection;
    try {
      while (this.isLive(connection) && needsSimWrite(this.sim)) {
        try {
          await this.ensureControl();
        } catch (e) {
          if (!this.isLive(connection)) break;
          this.notifySimError(
            e instanceof Error ? e.message : 'Trainer refused simulation control',
          );
          continue;
        }

        // Re-read desired: taking control is a procedure of its own, and a
        // release published while it ran must not be overwritten by the grade
        // that was desired before it.
        const desired = this.sim.desired;
        if (!this.isLive(connection) || !desired || !needsSimWrite(this.sim)) {
          continue;
        }

        this.sim = beginWrite(this.sim, desired);

        let result = failedProcedure();
        try {
          result = await this.runProcedure(setSimulationParameters(desired));
        } catch {
          // The write never left. The loop condition ends the pump if the link
          // is gone; otherwise the snapshot is reasserted below.
        }

        if (result.success) {
          const next = onWriteSuccess(this.sim);
          this.sim = next.state;
          this.notifySimError(null);
          if (next.state.applied) {
            this.resolveSimWaiters(next.state.applied);
          }
          continue;
        }

        this.sim = onWriteFailure(this.sim).state;
        // A drop already settled this write and cleared the soft error; do not
        // raise a simulation complaint on top of the disconnect.
        if (!this.isLive(connection)) break;
        this.noteControlLost(result);
        this.notifySimError(simFailureMessage(result));
      }
    } finally {
      if (this.pumpingConnection === connection) {
        this.pumpingConnection = null;
      }
    }
  }

  /** Still the same link this pump started on, and still up. */
  private isLive(connection: number): boolean {
    return this.device != null && this.connection === connection;
  }

  /** A refusal for want of control means the next write must re-request it. */
  private noteControlLost(result: ProcedureResult): void {
    if (result.resultCode === FTMS_RESULT.controlNotPermitted) {
      this.hasControl = false;
    }
  }

  private resolveSimWaiters(applied: SimulationParameters): void {
    const remaining: SimWaiter[] = [];
    const settled: SimWaiter[] = [];
    for (const waiter of this.simWaiters) {
      if (simulationParametersEqual(waiter.params, applied)) {
        settled.push(waiter);
      } else {
        remaining.push(waiter);
      }
    }
    this.simWaiters = remaining;
    for (const waiter of settled) {
      waiter.resolve();
    }
  }

  private rejectSimWaiters(error: Error, keep?: SimulationParameters): void {
    const remaining: SimWaiter[] = [];
    const settled: SimWaiter[] = [];
    for (const waiter of this.simWaiters) {
      if (keep && simulationParametersEqual(waiter.params, keep)) {
        remaining.push(waiter);
      } else {
        settled.push(waiter);
      }
    }
    this.simWaiters = remaining;
    for (const waiter of settled) {
      waiter.reject(error);
    }
  }

  private notifySimError(message: string | null): void {
    if (this.simErrorMessage === message) return;
    this.simErrorMessage = message;
    for (const listener of this.simErrorListeners) {
      listener(message);
    }
  }

  private cleanupConnection(notify: boolean): void {
    this.monitorSub?.remove();
    this.monitorSub = null;
    this.controlPointSub?.remove();
    this.controlPointSub = null;
    this.disconnectSub?.remove();
    this.disconnectSub = null;
    this.device = null;
    this.ergEnabled = false;
    this.hasControl = false;
    // Any pump still unwinding belongs to the link that just went away.
    this.connection += 1;

    this.settleProcedure({ type: 'disconnect' }, failedProcedure());
    // Applied state went with the link; desired survives so a reconnect
    // converges instead of leaving the rider on a stale grade.
    this.sim = simOnDisconnect(this.sim);
    this.rejectSimWaiters(new Error('Trainer disconnected'));
    this.notifySimError(null);

    if (notify) {
      for (const listener of this.disconnectListeners) {
        listener();
      }
    }
  }
}

function failedProcedure(): ProcedureResult {
  return { success: false, resultCode: null };
}

function procedureError(what: string, result: ProcedureResult): Error {
  return new Error(
    result.resultCode == null
      ? `Trainer did not answer the request to ${what}`
      : `Trainer refused to ${what} (${resultHex(result.resultCode)})`,
  );
}

function simFailureMessage(result: ProcedureResult): string {
  return result.resultCode == null
    ? 'Trainer did not answer the simulation update — retrying'
    : `Trainer refused the simulation update (${resultHex(result.resultCode)}) — retrying`;
}

function resultHex(resultCode: number): string {
  return `0x${resultCode.toString(16).padStart(2, '0')}`;
}

function clampWatts(watts: number): number {
  if (!Number.isFinite(watts)) return 0;
  return Math.max(0, Math.min(1000, Math.round(watts)));
}

/**
 * The composite grade sent to the trainer on a race tick: terrain plus the
 * brake spike, plus the draft offset. The brake spike is additive and always
 * raises grade; the draft offset is a negative relief that is hard-zero while
 * the brake is armed. Rounded to centi-percent and capped at `maxGrade`.
 */
function compositeGrade(
  terrain: number,
  brakeSpike: number,
  draftOffset: number,
  maxGrade: number,
): number {
  const effectiveDraft = brakeSpike > 0 ? 0 : draftOffset;
  const raw = terrain + brakeSpike + effectiveDraft;
  return Math.max(-maxGrade, Math.min(maxGrade, Math.round(raw * 100) / 100));
}

export { clampWatts, compositeGrade };

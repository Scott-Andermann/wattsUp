import type { Device } from 'react-native-ble-plx';

import {
  CONTROL_POINT_INDICATION_TIMEOUT_MS,
  SupersededError,
  TrainerDevice,
} from '../TrainerDevice';
import { FTMS_OP } from '../ftmsControl';
import {
  FTMS_RESPONSE_OPCODE,
  FTMS_RESULT,
} from '../parseControlPointIndication';
import { FITNESS_MACHINE_CONTROL_POINT_UUID } from '../uuids';

jest.mock('../BleManagerProvider', () => ({
  getBleManager: () => mockManager,
}));

type Monitor = (error: unknown, characteristic: { value: string } | null) => void;

/**
 * The parts of a `ble-plx` Device `TrainerDevice` touches. Answers every write
 * with a success indication unless a test takes over `onWrite`.
 */
class FakeTrainer {
  id = 'trainer-1';
  name = 'Fake Trainer';
  localName: string | null = null;
  writes: number[][] = [];
  onWrite: (bytes: number[]) => Promise<void> = async (bytes) => {
    this.indicate(bytes[0] ?? 0, FTMS_RESULT.success);
  };

  private monitors = new Map<string, Monitor>();

  async discoverAllServicesAndCharacteristics(): Promise<FakeTrainer> {
    return this;
  }

  monitorCharacteristicForService(
    _service: string,
    uuid: string,
    listener: Monitor,
  ): { remove: () => void } {
    this.monitors.set(uuid, listener);
    return { remove: () => this.monitors.delete(uuid) };
  }

  async writeCharacteristicWithResponseForService(
    _service: string,
    _uuid: string,
    payload: string,
  ): Promise<void> {
    const bytes = Array.from(Buffer.from(payload, 'base64'));
    this.writes.push(bytes);
    await this.onWrite(bytes);
  }

  indicate(requestOpCode: number, resultCode: number): void {
    this.monitors.get(FITNESS_MACHINE_CONTROL_POINT_UUID)?.(null, {
      value: Buffer.from([
        FTMS_RESPONSE_OPCODE,
        requestOpCode,
        resultCode,
      ]).toString('base64'),
    });
  }

  asDevice(): Device {
    return this as unknown as Device;
  }
}

let device: FakeTrainer;
let mockManager: {
  connectToDevice: jest.Mock;
  onDeviceDisconnected: jest.Mock;
  cancelDeviceConnection: jest.Mock;
};

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Drain the microtask queue without letting a fake timer fire. */
async function flush(ticks = 40): Promise<void> {
  for (let i = 0; i < ticks; i++) {
    await Promise.resolve();
  }
}

function gradesWritten(): number[] {
  return device.writes
    .filter((bytes) => bytes[0] === FTMS_OP.setSimulationParameters)
    .map((bytes) => {
      const raw = ((bytes[4] ?? 0) << 8) | (bytes[3] ?? 0);
      const signed = raw > 0x7fff ? raw - 0x10000 : raw;
      return signed / 100;
    });
}

beforeEach(() => {
  jest.useFakeTimers();
  device = new FakeTrainer();
  mockManager = {
    connectToDevice: jest.fn(async () => device.asDevice()),
    onDeviceDisconnected: jest.fn(() => ({ remove: () => {} })),
    cancelDeviceConnection: jest.fn(async () => {}),
  };
});

afterEach(() => {
  jest.useRealTimers();
});

describe('TrainerDevice desired simulation state', () => {
  it('records desired published while disconnected, then converges on connect', async () => {
    const trainer = new TrainerDevice();

    await expect(trainer.setSimGrade(6)).rejects.toThrow('Trainer not connected');

    await trainer.connect('trainer-1');
    await flush();

    expect(gradesWritten()).toEqual([6]);
    expect(trainer.currentSimGradePct).toBe(6);
  });

  it('converges on the latest desired when several are published while down', async () => {
    const trainer = new TrainerDevice();

    await expect(trainer.setSimGrade(6)).rejects.toThrow('Trainer not connected');
    await expect(trainer.setSimGrade(0)).rejects.toThrow('Trainer not connected');

    await trainer.connect('trainer-1');
    await flush();

    expect(gradesWritten()).toEqual([0]);
  });
});

/** Fire the manager's disconnect callback, as an unexpected link drop would. */
function dropLink(): void {
  const calls = mockManager.onDeviceDisconnected.mock.calls;
  const listener = calls[calls.length - 1]?.[1] as (error: unknown) => void;
  listener(null);
}

describe('TrainerDevice entering ERG', () => {
  it('does not reassert the last grade when the link drops during ERG', async () => {
    const trainer = new TrainerDevice();
    await trainer.connect('trainer-1');
    await trainer.setSimGrade(5);
    expect(trainer.currentSimGradePct).toBe(5);

    await trainer.setErgEnabled(true);
    dropLink();
    device.writes = [];
    await trainer.connect('trainer-1');
    await flush();

    expect(gradesWritten()).toEqual([]);
  });

  it('supersedes a grade publish still waiting to be applied', async () => {
    const trainer = new TrainerDevice();
    await trainer.connect('trainer-1');
    // Control is granted; the grade write is left unanswered.
    device.onWrite = async (bytes) => {
      if (bytes[0] !== FTMS_OP.setSimulationParameters) {
        device.indicate(bytes[0] ?? 0, FTMS_RESULT.success);
      }
    };
    const grade = trainer.setSimGrade(5);
    const superseded = expect(grade).rejects.toBeInstanceOf(SupersededError);
    await flush();

    const erg = trainer.setErgEnabled(true);
    await superseded;

    await jest.advanceTimersByTimeAsync(CONTROL_POINT_INDICATION_TIMEOUT_MS);
    await erg;
  });

  it('no longer reports a grade once ERG is holding', async () => {
    const trainer = new TrainerDevice();
    await trainer.connect('trainer-1');
    await trainer.setSimGrade(5);

    await trainer.setErgEnabled(true);

    expect(trainer.currentSimGradePct).toBeNull();
  });

  it('keeps control: enabling ERG sends no stop/reset', async () => {
    const trainer = new TrainerDevice();
    await trainer.connect('trainer-1');
    await trainer.setSimGrade(5);
    device.writes = [];

    await trainer.setErgEnabled(true);

    const opCodes = device.writes.map((bytes) => bytes[0]);
    expect(opCodes).not.toContain(FTMS_OP.reset);
    expect(opCodes).toContain(FTMS_OP.setTargetPower);
    for (const op of opCodes) {
      expect([FTMS_OP.requestControl, FTMS_OP.setTargetPower]).toContain(op);
    }
  });

  it('still releases ERG before applying a grade published after it', async () => {
    const trainer = new TrainerDevice();
    await trainer.connect('trainer-1');
    await trainer.setErgEnabled(true);
    device.writes = [];

    await trainer.setSimGrade(3);

    expect(trainer.isErgEnabled).toBe(false);
    expect(device.writes.map((bytes) => bytes[0])).toEqual([
      FTMS_OP.reset,
      FTMS_OP.requestControl,
      FTMS_OP.setSimulationParameters,
    ]);
    expect(trainer.currentSimGradePct).toBe(3);
  });
});

describe('TrainerDevice control-point procedure', () => {
  it('clears the indication timer when the indication beats the write response', async () => {
    const trainer = new TrainerDevice();
    await trainer.connect('trainer-1');

    await trainer.setErgEnabled(true);

    expect(jest.getTimerCount()).toBe(0);
  });

  it('ends a procedure whose ATT write never returns', async () => {
    const trainer = new TrainerDevice();
    await trainer.connect('trainer-1');
    const stalled = deferred();
    device.onWrite = () => stalled.promise;

    const attempt = trainer.setErgEnabled(true);
    const rejection = expect(attempt).rejects.toThrow('did not answer');
    await jest.advanceTimersByTimeAsync(CONTROL_POINT_INDICATION_TIMEOUT_MS);
    await rejection;
  });

  it('runs the next procedure after a write that never returned', async () => {
    const trainer = new TrainerDevice();
    await trainer.connect('trainer-1');
    const stalled = deferred();
    device.onWrite = () => stalled.promise;

    const attempt = trainer.setErgEnabled(true);
    const rejection = expect(attempt).rejects.toThrow('did not answer');
    await jest.advanceTimersByTimeAsync(CONTROL_POINT_INDICATION_TIMEOUT_MS);
    await rejection;

    device.onWrite = async (bytes) => {
      device.indicate(bytes[0] ?? 0, FTMS_RESULT.success);
    };
    await expect(trainer.setErgEnabled(true)).resolves.toBeUndefined();
  });

  it('does not fail a newer procedure when an old ATT write rejects late', async () => {
    const trainer = new TrainerDevice();
    await trainer.connect('trainer-1');
    const stalled = deferred();
    device.onWrite = () => stalled.promise;

    const abandoned = trainer.setErgEnabled(true);
    const rejection = expect(abandoned).rejects.toThrow('did not answer');
    await jest.advanceTimersByTimeAsync(CONTROL_POINT_INDICATION_TIMEOUT_MS);
    await rejection;

    // The next procedure writes but is left waiting for its indication.
    device.onWrite = async () => {};
    const next = trainer.setErgEnabled(true);
    await flush();

    stalled.reject(new Error('Operation was cancelled'));
    await flush();

    device.indicate(FTMS_OP.requestControl, FTMS_RESULT.success);
    await flush();
    device.indicate(FTMS_OP.setTargetPower, FTMS_RESULT.success);

    await expect(next).resolves.toBeUndefined();
  });
});

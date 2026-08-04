import type { IndoorBikeSample } from '@/services/types';
import {
  MOCK_DEVICE_ID,
  MOCK_DEVICE_NAME,
  MockTrainerDevice,
} from '../MockTrainerDevice';

/** Run `seconds` ticks and return every sample the device emitted. */
function ride(device: MockTrainerDevice, seconds: number): IndoorBikeSample[] {
  const samples: IndoorBikeSample[] = [];
  const unsub = device.onSample((s) => samples.push(s));
  jest.advanceTimersByTime(seconds * 1000);
  unsub();
  return samples;
}

describe('MockTrainerDevice', () => {
  let device: MockTrainerDevice;

  beforeEach(async () => {
    jest.useFakeTimers();
    device = new MockTrainerDevice();
    await device.connect(MOCK_DEVICE_ID);
  });

  afterEach(async () => {
    await device.disconnect();
    jest.useRealTimers();
  });

  it('identifies itself as the mock trainer', () => {
    expect(device.id).toBe(MOCK_DEVICE_ID);
    expect(device.name).toBe(MOCK_DEVICE_NAME);
    expect(device.isConnected).toBe(true);
  });

  it('emits one sample per second with watts, cadence and speed', () => {
    const samples = ride(device, 3);
    expect(samples).toHaveLength(3);
    for (const s of samples) {
      expect(typeof s.watts).toBe('number');
      expect(typeof s.cadenceRpm).toBe('number');
      expect(typeof s.speedKph).toBe('number');
    }
  });

  it('never reports heart rate, matching the real BLE feed', () => {
    for (const s of ride(device, 5)) {
      expect(s).not.toHaveProperty('hr');
    }
  });

  it('converges on the ERG target', async () => {
    await device.setTargetWatts(250);
    await device.setErgEnabled(true);

    const samples = ride(device, 30);
    const settled = samples.slice(-5);
    for (const s of settled) {
      expect(s.watts).toBeGreaterThan(250 - 20);
      expect(s.watts).toBeLessThan(250 + 20);
    }
  });

  it('ramps toward a new ERG target rather than snapping to it', async () => {
    await device.setTargetWatts(150);
    await device.setErgEnabled(true);
    ride(device, 30);

    await device.setTargetWatts(300);
    const first = ride(device, 1)[0]!;
    // One tick after a 150 W step, an ease with a 3 s time constant has
    // covered well under half the gap.
    expect(first.watts).toBeLessThan(220);
  });

  it('works harder on a climb than on the flat', async () => {
    await device.setSimGrade(0);
    const flat = ride(device, 30).slice(-5);

    await device.setSimGrade(8);
    const climb = ride(device, 30).slice(-5);

    const avg = (xs: IndoorBikeSample[]) =>
      xs.reduce((sum, s) => sum + (s.watts ?? 0), 0) / xs.length;
    expect(avg(climb)).toBeGreaterThan(avg(flat));
  });

  it('setDesiredSim applies instantly and updates currentSimGradePct', async () => {
    await device.setDesiredSim({
      windSpeedMps: 0,
      gradePct: 5,
      crr: 0.004,
      cw: 0.4,
    });

    expect(device.currentSimGradePct).toBe(5);
  });

  it('setSimGrade still works as a grade-only wrapper', async () => {
    await device.setSimGrade(3);

    expect(device.currentSimGradePct).toBe(3);
  });

  it('setRaceSim combines terrain, brake and draft into the held grade', async () => {
    // Same composite as the real device: brake is additive, the draft relief
    // is hard-zero while the brake is armed, and the sum is capped.
    await device.setRaceSim(2, 5, -1.2);
    expect(device.currentSimGradePct).toBe(7);

    await device.setRaceSim(2, 0, -1.2);
    expect(device.currentSimGradePct).toBe(0.8);

    await device.setRaceSim(10, 8, 0);
    expect(device.currentSimGradePct).toBe(15);
  });

  it('clamps effort on an implausibly steep descent', async () => {
    await device.setSimGrade(-40);
    for (const s of ride(device, 30).slice(-5)) {
      expect(s.watts).toBeGreaterThan(0);
    }
  });

  it('applies the bias offset', async () => {
    await device.setTargetWatts(200);
    await device.setErgEnabled(true);
    ride(device, 30);

    device.setBiasWatts(100);
    const biased = ride(device, 5).slice(-2);
    for (const s of biased) {
      expect(s.watts).toBeGreaterThan(280);
    }
  });

  it('pins output to zero while coasting, and recovers after', async () => {
    await device.setTargetWatts(200);
    await device.setErgEnabled(true);
    ride(device, 30);

    device.setCoasting(true);
    for (const s of ride(device, 3)) {
      expect(s.watts).toBe(0);
    }

    device.setCoasting(false);
    const recovered = ride(device, 30).slice(-1)[0]!;
    expect(recovered.watts).toBeGreaterThan(150);
  });

  it('is reproducible across two devices with the same seed', async () => {
    const a = new MockTrainerDevice(7);
    const b = new MockTrainerDevice(7);
    await a.connect(MOCK_DEVICE_ID);
    await b.connect(MOCK_DEVICE_ID);

    // Both devices share the one fake clock, so they must be advanced
    // together — riding them one after the other would leave `b` ten seconds
    // further into its own stream than `a`.
    const fromA: IndoorBikeSample[] = [];
    const fromB: IndoorBikeSample[] = [];
    a.onSample((s) => fromA.push(s));
    b.onSample((s) => fromB.push(s));

    jest.advanceTimersByTime(10_000);

    await a.disconnect();
    await b.disconnect();

    expect(fromA).toHaveLength(10);
    expect(fromA).toEqual(fromB);
  });

  it('simulateDisconnect notifies listeners and stops the stream', () => {
    const onDisconnect = jest.fn();
    device.onDisconnected(onDisconnect);

    device.simulateDisconnect();

    expect(onDisconnect).toHaveBeenCalledTimes(1);
    expect(device.isConnected).toBe(false);
    expect(ride(device, 5)).toHaveLength(0);
  });

  it('disconnect stops the stream without notifying', async () => {
    const onDisconnect = jest.fn();
    device.onDisconnected(onDisconnect);

    await device.disconnect();

    expect(onDisconnect).not.toHaveBeenCalled();
    expect(ride(device, 5)).toHaveLength(0);
  });
});

import {
  buildFtpRampIntervals,
  buildFtpRampStage,
  computeFtpFromRide,
  FTP_FROM_PEAK_FACTOR,
  MAX_RAMP_WATTS,
  MIN_START_WATTS,
  RAMP_STEP_SEC,
  RAMP_STEP_WATTS,
  WARMUP_SEC,
  rampCeilingWatts,
  rampLandmarkStartIndex,
  rampStartWatts,
} from '@/game/ftpRamp';
import {
  defaultRideConfig,
  initRideState,
  rideReducer,
} from '@/game/rideReducer';
import type { RideState } from '@/utilities/types';

function tick(state: RideState, watts: number, dt = 1): RideState {
  return rideReducer(state, { type: 'tick', watts, hr: 0, dt });
}

function rideFor(state: RideState, watts: number, seconds: number): RideState {
  let next = state;
  for (let i = 0; i < seconds; i++) {
    next = tick(next, watts);
  }
  return next;
}

describe('rampStartWatts', () => {
  it('uses 50% of seed FTP snapped to 20W, floored at 100', () => {
    expect(rampStartWatts(250)).toBe(120);
    expect(rampStartWatts(200)).toBe(100);
    expect(rampStartWatts(100)).toBe(MIN_START_WATTS);
  });
});

describe('buildFtpRampIntervals', () => {
  it('starts with a 5-minute warmup then 1-min +20W steps', () => {
    const intervals = buildFtpRampIntervals(250);
    expect(intervals[0]).toMatchObject({
      id: 'ftp-warmup',
      duration: WARMUP_SEC,
      powerType: 'watts',
    });
    expect(intervals[1]).toMatchObject({
      duration: RAMP_STEP_SEC,
      powerValue: 120,
      powerType: 'watts',
    });
    expect(intervals[2].powerValue - intervals[1].powerValue).toBe(
      RAMP_STEP_WATTS,
    );
  });

  it('caps the ramp at the hard ceiling', () => {
    const intervals = buildFtpRampIntervals(250);
    const last = intervals[intervals.length - 1];
    expect(last.powerValue).toBeLessThanOrEqual(MAX_RAMP_WATTS);
    expect(last.powerValue).toBe(rampCeilingWatts(250, 120));
  });
});

describe('buildFtpRampStage', () => {
  it('marks warmup as non-work and ramp steps as work', () => {
    const stage = buildFtpRampStage(250);
    expect(stage.theme).toBe('FTP Ramp Test');
    expect(stage.landmarks[0]).toMatchObject({
      name: 'Warmup',
      isWork: false,
      archetype: 'warmup',
    });
    expect(stage.landmarks[1]).toMatchObject({
      name: '120W',
      isWork: true,
      targetWatts: 120,
    });
  });
});

describe('computeFtpFromRide', () => {
  it('returns null when no ramp minute was completed', () => {
    const stage = buildFtpRampStage(250);
    const state = initRideState(stage, defaultRideConfig(250), {});
    // Warmup only, then bail.
    const afterWarmup = rideFor(state, 100, WARMUP_SEC);
    const ended = rideReducer(afterWarmup, { type: 'end', reason: 'cracked' });
    expect(computeFtpFromRide(ended)).toEqual({
      ftp: null,
      peakOneMinAvg: null,
      completedRampSteps: 0,
    });
  });

  it('uses 75% of the best fully completed ramp minute and ignores a partial', () => {
    const stage = buildFtpRampStage(250);
    let state = initRideState(stage, defaultRideConfig(250), {});
    state = rideFor(state, 100, WARMUP_SEC);
    // Complete first ramp minute at 120W target.
    state = rideFor(state, 120, RAMP_STEP_SEC);
    // Complete second at 140W.
    state = rideFor(state, 140, RAMP_STEP_SEC);
    // Fail partway through 160W — should not count.
    state = rideFor(state, 100, 20);
    state = rideReducer(state, { type: 'end', reason: 'cracked' });

    const result = computeFtpFromRide(state);
    expect(result.completedRampSteps).toBe(2);
    expect(result.peakOneMinAvg).toBe(140);
    expect(result.ftp).toBe(Math.round(140 * FTP_FROM_PEAK_FACTOR));
    expect(state.currentLandmarkIndex).toBe(rampLandmarkStartIndex() + 2);
  });
});

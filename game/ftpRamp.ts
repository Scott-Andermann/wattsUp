import type { Landmark, RideInterval, Stage } from '@/game/types';
import type { LandmarkAccumulator, RideState } from '@/game/rideReducer';

/** Stable catalog / deep-link id for the FTP ramp test. */
export const FTP_RAMP_WORKOUT_ID = 'ftp-ramp';

export const RAMP_STEP_SEC = 60;
export const RAMP_STEP_WATTS = 20;
export const WARMUP_SEC = 5 * 60;
export const FTP_FROM_PEAK_FACTOR = 0.75;
export const MIN_START_WATTS = 100;
export const MAX_RAMP_WATTS = 500;
/** Warmup target as a fraction of seed FTP. */
export const WARMUP_FTP_FRACTION = 0.45;

export type FtpRampResult = {
  /** round(0.75 × best completed 1-min avg). Null if no ramp minute finished. */
  ftp: number | null;
  /** Highest average watts across fully completed ramp minutes. */
  peakOneMinAvg: number | null;
  /** How many 1-min ramp steps were fully completed. */
  completedRampSteps: number;
};

/**
 * First ramp step: 50% of seed FTP, snapped to the 20W grid, floored at 100W.
 */
export function rampStartWatts(seedFtp: number): number {
  const half = 0.5 * Math.max(seedFtp, 1);
  return Math.max(
    MIN_START_WATTS,
    Math.round(half / RAMP_STEP_WATTS) * RAMP_STEP_WATTS,
  );
}

/**
 * How high the generated ramp goes. Strong enough for most riders; hard-capped.
 */
export function rampCeilingWatts(seedFtp: number, startWatts: number): number {
  const soft = Math.round(2 * Math.max(seedFtp, 1)) + 100;
  return Math.min(MAX_RAMP_WATTS, Math.max(startWatts, soft));
}

/**
 * TrainerRoad-style protocol: easy warmup, then +20W every minute in absolute watts.
 */
export function buildFtpRampIntervals(seedFtp: number): RideInterval[] {
  const start = rampStartWatts(seedFtp);
  const ceiling = rampCeilingWatts(seedFtp, start);
  const warmupWatts = Math.max(
    80,
    Math.round(WARMUP_FTP_FRACTION * Math.max(seedFtp, 1)),
  );

  const intervals: RideInterval[] = [
    {
      id: 'ftp-warmup',
      duration: WARMUP_SEC,
      powerValue: warmupWatts,
      powerEndValue: null,
      powerType: 'watts',
      targetRpm: null,
    },
  ];

  for (let watts = start; watts <= ceiling; watts += RAMP_STEP_WATTS) {
    intervals.push({
      id: `ftp-ramp-${watts}`,
      duration: RAMP_STEP_SEC,
      powerValue: watts,
      powerEndValue: null,
      powerType: 'watts',
      targetRpm: null,
    });
  }

  return intervals;
}

/** Index of the first ramp step (everything before is warmup). */
export function rampLandmarkStartIndex(): number {
  return 1;
}

/**
 * Lightweight stage for the HUD: plain names, no story theme pool.
 * Warmup is not work (no auto-fail); every ramp minute is work.
 */
export function buildFtpRampStage(seedFtp: number): Stage {
  const intervals = buildFtpRampIntervals(seedFtp);
  const landmarks: Landmark[] = intervals.map((interval, index) => {
    const isWarmup = index === 0;
    return {
      index,
      name: isWarmup ? 'Warmup' : `${interval.powerValue}W`,
      archetype: isWarmup ? 'warmup' : 'climb',
      durationSec: interval.duration,
      targetWatts: interval.powerValue,
      isWork: !isWarmup,
    };
  });

  return {
    workoutSignature: `${FTP_RAMP_WORKOUT_ID}-${seedFtp}`,
    theme: 'FTP Ramp Test',
    landmarks,
    totalDurationSec: landmarks.reduce((sum, l) => sum + l.durationSec, 0),
  };
}

function landmarkAvgWatts(acc: LandmarkAccumulator | undefined): number | null {
  if (!acc || acc.weightedSec <= 0) return null;
  return acc.wattSum / acc.weightedSec;
}

/**
 * FTP from fully completed ramp minutes only. The minute the rider failed
 * mid-step (`currentLandmarkIndex`) is excluded.
 */
export function computeFtpFromRide(state: RideState): FtpRampResult {
  const rampStart = rampLandmarkStartIndex();
  // When the ride finishes the whole list, currentLandmarkIndex == length.
  const exclusiveEnd = Math.min(
    state.currentLandmarkIndex,
    state.stage.landmarks.length,
  );

  let peakOneMinAvg: number | null = null;
  let completedRampSteps = 0;

  for (let i = rampStart; i < exclusiveEnd; i++) {
    const avg = landmarkAvgWatts(state.perLandmark[i]);
    if (avg == null) continue;
    completedRampSteps += 1;
    if (peakOneMinAvg == null || avg > peakOneMinAvg) {
      peakOneMinAvg = avg;
    }
  }

  if (peakOneMinAvg == null || completedRampSteps === 0) {
    return { ftp: null, peakOneMinAvg: null, completedRampSteps: 0 };
  }

  return {
    ftp: Math.round(peakOneMinAvg * FTP_FROM_PEAK_FACTOR),
    peakOneMinAvg: Math.round(peakOneMinAvg),
    completedRampSteps,
  };
}

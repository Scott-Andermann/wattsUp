import { expandWorkout, resolveWatts } from "@/workouts/expand";
import type { Workout } from "@/workouts/types";
import {
  classifyZone,
  emptyZoneSeconds,
  FILTERABLE_ZONES,
  PRIMARY_TYPE_MIN_SEC,
  type Zone,
} from "@/workouts/zones";

/** Rolling window used by the normalized power algorithm, in seconds. */
export const NP_WINDOW_SEC = 30;

export interface WorkoutMetadata {
  totalDurationSec: number;
  normalizedPowerPct: number; // NP expressed as % of FTP
  intensityFactor: number; // NP / FTP
  tss: number;
  primaryType: Zone;
  zoneSeconds: Record<Zone, number>;
}

/**
 * The workout's target as a 1 Hz curve in % of FTP. Ramps interpolate linearly
 * and hit both endpoints exactly.
 */
export function targetCurvePct(workout: Workout, ftp: number): number[] {
  const curve: number[] = [];

  for (const interval of expandWorkout(workout)) {
    const { startW, endW } = resolveWatts(interval, ftp);
    const seconds = Math.round(interval.duration);
    const span = seconds > 1 ? seconds - 1 : 1;

    for (let t = 0; t < seconds; t++) {
      const watts = startW + ((endW - startW) * t) / span;
      curve.push((watts / ftp) * 100);
    }
  }

  return curve;
}

/** Trailing rolling mean. Leading partial windows use the samples available. */
function rollingMean(curve: number[], window: number): number[] {
  const out: number[] = [];
  let sum = 0;

  for (let i = 0; i < curve.length; i++) {
    sum += curve[i];
    if (i >= window) sum -= curve[i - window];
    out.push(sum / Math.min(i + 1, window));
  }

  return out;
}

function normalizedPowerPct(curve: number[]): number {
  if (curve.length === 0) return 0;

  const rolled = rollingMean(curve, NP_WINDOW_SEC);
  const meanFourthPower = rolled.reduce((acc, v) => acc + v ** 4, 0) / rolled.length;

  return meanFourthPower ** 0.25;
}

/**
 * The highest-intensity zone clearing its own minimum, or — when none does —
 * whichever filterable zone holds the most time. Recovery is excluded from
 * both, so `primaryType` is always one of the six Library filter chips.
 */
function pickPrimaryType(zoneSeconds: Record<Zone, number>): Zone {
  for (let i = FILTERABLE_ZONES.length - 1; i >= 0; i--) {
    const zone = FILTERABLE_ZONES[i];
    if (zoneSeconds[zone] >= PRIMARY_TYPE_MIN_SEC[zone]) return zone;
  }

  let best = FILTERABLE_ZONES[0];
  for (const zone of FILTERABLE_ZONES) {
    if (zoneSeconds[zone] > zoneSeconds[best]) best = zone;
  }

  return best;
}

export function deriveMetadata(workout: Workout, ftp: number): WorkoutMetadata {
  const curve = targetCurvePct(workout, ftp);
  const zoneSeconds = emptyZoneSeconds();

  for (const pct of curve) {
    zoneSeconds[classifyZone(pct)] += 1;
  }

  const totalDurationSec = curve.length;
  const npPct = normalizedPowerPct(curve);
  const intensityFactor = npPct / 100;

  return {
    totalDurationSec,
    normalizedPowerPct: npPct,
    intensityFactor,
    tss: (totalDurationSec * intensityFactor ** 2 * 100) / 3600,
    primaryType: pickPrimaryType(zoneSeconds),
    zoneSeconds,
  };
}

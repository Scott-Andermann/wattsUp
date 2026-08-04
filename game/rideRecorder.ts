import type { ResolvedTick, RideRecording, RideSample } from "@/utilities/types";

export interface RideRecorder {
  record(tick: ResolvedTick, dt: number, atMs: number): void;
  snapshot(): RideRecording;
}

const KPH_TO_MPS = 1000 / 3600;

/**
 * Buffers a ride's samples in memory for the persistence layer to write once
 * the ride ends.
 *
 * `atMs` is a parameter rather than a `Date.now()` call inside, so a test can
 * drive an hour of riding in a loop. The recorder has no clock and no opinion
 * about pauses: it records exactly the ticks it is handed, which is what keeps
 * `samples.length` equal to the reducer's `elapsedSec`.
 */
export function createRideRecorder(startedAtMs: number): RideRecorder {
  const samples: RideSample[] = [];
  let distanceM = 0;

  return {
    record(tick, dt, atMs) {
      // A trainer that clears the FTMS speed flag reports no speed at all.
      // Coercing to 0 keeps the running total finite; one NaN would corrupt
      // every cumulative value after it.
      distanceM += (tick.speedKph ?? 0) * KPH_TO_MPS * dt;

      samples.push({
        tMs: Math.round(atMs - startedAtMs),
        watts: tick.watts,
        cadence: tick.cadence,
        speedKph: tick.speedKph,
        hr: tick.hr,
        distanceM,
      });
    },

    snapshot() {
      return { startedAtMs, samples: [...samples], distanceM };
    },
  };
}

export interface RecordingStats {
  avgWatts: number;
  maxWatts: number;
}

/**
 * Average and peak power over a finished recording, or null when there is
 * nothing to average. Zero-watt samples count: coasting is part of the ride,
 * and dropping it would flatter every descent.
 */
export function recordingStats(recording: RideRecording): RecordingStats | null {
  const { samples } = recording;
  if (samples.length === 0) return null;

  let sum = 0;
  let max = 0;
  for (const sample of samples) {
    sum += sample.watts;
    if (sample.watts > max) max = sample.watts;
  }

  return {
    avgWatts: Math.round(sum / samples.length),
    maxWatts: Math.round(max),
  };
}

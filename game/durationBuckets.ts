/** Standard training effort durations, in seconds. */
export const STANDARD_DURATIONS: readonly number[] = [
  15, 30, 45, 60, 90, 120, 180, 240, 300, 480, 600, 1200,
];

/** A raw duration within this fraction of a standard duration snaps to it. */
export const BUCKET_TOLERANCE = 0.1;

/**
 * Snap a raw duration to the nearest standard training duration so that a
 * 4:00 and a 4:03 effort count as the same effort. Durations outside the
 * tolerance of every standard bucket keep their own (rounded) value.
 */
export function bucketDuration(seconds: number): number {
  let best: number | null = null;
  let bestDiff = Infinity;

  for (const standard of STANDARD_DURATIONS) {
    const diff = Math.abs(seconds - standard);
    if (diff <= standard * BUCKET_TOLERANCE && diff < bestDiff) {
      best = standard;
      bestDiff = diff;
    }
  }

  return best ?? Math.round(seconds);
}

import { bucketDuration } from "@/game/durationBuckets";
import type { RideInterval } from "@/utilities/types";

/** Resolve an interval's power target to absolute watts. */
export function resolveTargetWatts(interval: RideInterval, ftp: number): number {
  return interval.powerType === "watts"
    ? interval.powerValue
    : Math.round((interval.powerValue / 100) * ftp);
}

/** FNV-1a 32-bit hash, rendered as 8 hex characters. */
export function hashString(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/**
 * A stable hash of a workout's structure. Durations are bucketed first, so
 * trivially different builds of the same session share a signature — which is
 * what makes "the same workout always tells the same story" true.
 */
export function storySignature(intervals: RideInterval[], ftp: number): string {
  const parts = intervals.map(
    (interval) =>
      `${bucketDuration(interval.duration)}:${resolveTargetWatts(interval, ftp)}:${interval.powerType}`
  );
  return hashString(parts.join("|"));
}

/** Small, fast, deterministic PRNG. Returns values in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seedFromSignature(signature: string): number {
  return parseInt(signature, 16) >>> 0;
}

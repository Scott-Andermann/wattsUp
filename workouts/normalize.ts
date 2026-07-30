import type { RideInterval } from "@/utilities/types";

/**
 * Coerce a legacy-shaped interval to the current null contract. Docs saved
 * before the undefined -> null migration have `powerEndValue`/`targetRpm`
 * absent rather than `null` — every reader relies on a strict `=== null`
 * check, so an absent (i.e. `undefined`) field must be normalized to `null`
 * before a `RideInterval` is trusted anywhere downstream. The one caller
 * that matters is `services/workouts.ts`'s `fromDoc`, the sole place raw
 * Firestore data becomes a `Workout`.
 *
 * Tolerates non-object input: if interval is not a plain object, returns it
 * as-is. This hardens against malformed Firestore documents.
 */
export function normalizeInterval(interval: RideInterval): RideInterval;
export function normalizeInterval(interval: unknown): unknown;
export function normalizeInterval(interval: unknown): RideInterval | unknown {
  if (!interval || typeof interval !== "object") {
    return interval;
  }
  const obj = interval as Record<string, unknown>;
  return {
    ...obj,
    powerEndValue: obj.powerEndValue ?? null,
    targetRpm: obj.targetRpm ?? null,
  };
}

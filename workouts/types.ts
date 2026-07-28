export type PowerType = "watts" | "percent";

/**
 * The flat, expanded unit of a workout. Canonical definition — `game/types.ts`
 * re-exports this so the gamification layer and the builder share one type.
 */
export interface RideInterval {
  id: string;
  duration: number; // seconds
  powerValue: number; // start power
  powerEndValue: number | null; // present => linear ramp from powerValue to this value
  powerType: PowerType;
  targetRpm: number | null;
}

/**
 * Coerce a legacy-shaped interval to the current null contract. Docs saved
 * before the undefined -> null migration have `powerEndValue`/`targetRpm`
 * absent rather than `null` — every reader relies on a strict `=== null`
 * check, so an absent (i.e. `undefined`) field must be normalized to `null`
 * before a `RideInterval` is trusted anywhere downstream. The one caller
 * that matters is `services/workouts.ts`'s `fromDoc`, the sole place raw
 * Firestore data becomes a `Workout`.
 */
export const normalizeInterval = (interval: RideInterval): RideInterval => ({
  ...interval,
  powerEndValue: interval.powerEndValue ?? null,
  targetRpm: interval.targetRpm ?? null,
});

/** A repeated group. Holds intervals only — repeat blocks never nest. */
export interface RepeatBlock {
  kind: "repeat";
  id: string;
  reps: number;
  children: RideInterval[];
}

export interface IntervalSegment {
  kind: "interval";
  id: string;
  interval: RideInterval;
}

export type WorkoutSegment = IntervalSegment | RepeatBlock;

/** The authored form. This is what is stored; the flat list is derived. */
export interface Workout {
  id: string;
  name: string;
  description: string;
  segments: WorkoutSegment[];
  source: "catalog" | "user";
  authorUid?: string;
  createdAt?: unknown; // Firestore timestamp
  updatedAt?: unknown;
  /**
   * Set when the workout's intervals are generated at ride time rather than
   * authored. A generated workout has no `segments`, no profile, and no
   * derived metadata — the ride screen builds its intervals from the rider's
   * own numbers when the ride starts.
   */
  mode?: "ftpRamp";
}

export const isGeneratedWorkout = (workout: Workout): boolean =>
  workout.mode !== undefined;

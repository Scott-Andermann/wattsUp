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

export type PowerType = "watts" | "percent";

/**
 * The flat, expanded unit of a workout. Canonical definition — `game/types.ts`
 * re-exports this so the gamification layer and the builder share one type.
 */
export interface RideInterval {
  id: string;
  duration: number; // seconds
  powerValue: number; // start power
  powerEndValue?: number; // present => linear ramp from powerValue to this value
  powerType: PowerType;
  targetRpm?: number;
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
}

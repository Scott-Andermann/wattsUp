export type LandmarkArchetype =
  | "warmup"
  | "climb"
  | "sprint"
  | "tempo"
  | "recovery"
  | "cooldown";

/** One row of the Build screen. Shared by the builder UI and the game layer. */
export interface RideInterval {
  id: string;
  duration: number; // seconds
  powerValue: number;
  powerType: "watts" | "percent";
  targetRpm?: number;
}

/** One interval rendered as a story beat. */
export interface Landmark {
  index: number;
  name: string;
  archetype: LandmarkArchetype;
  durationSec: number;
  targetWatts: number;
  isWork: boolean;
  flavor?: string;
}

export interface Stage {
  workoutSignature: string;
  theme: string;
  landmarks: Landmark[];
  totalDurationSec: number;
}

/**
 * A run of consecutive equal-duration work efforts, e.g. 4x2min.
 * `archetype` is metadata only and is deliberately NOT part of `patternKey`,
 * so "best 4x2min" stays unified across climb and sprint variants.
 */
export interface EffortSet {
  patternKey: string;
  reps: number;
  durationSec: number;
  landmarkIndices: number[];
  archetype: LandmarkArchetype;
}

export const WORK_ARCHETYPES: readonly LandmarkArchetype[] = [
  "climb",
  "sprint",
  "tempo",
];

export function isWorkArchetype(archetype: LandmarkArchetype): boolean {
  return WORK_ARCHETYPES.includes(archetype);
}

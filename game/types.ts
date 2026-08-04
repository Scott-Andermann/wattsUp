/**
 * Types read only inside `game/`. No logic.
 *
 * Everything the rest of the app also reads — the stage and landmark model,
 * the reducer states, the commit payloads — lives in `utilities/types.ts`.
 */

import type { LandmarkArchetype } from "@/utilities/types";

export interface BuildRideCommitOptions {
  rideId: string;
  ftpAtRide: number;
  endedAtMs: number;
  /** From the recorder's snapshot. No game rule reads it. */
  distanceM: number;
}

export const WORK_ARCHETYPES: readonly LandmarkArchetype[] = [
  "climb",
  "sprint",
  "tempo",
];

export function isWorkArchetype(archetype: LandmarkArchetype): boolean {
  return WORK_ARCHETYPES.includes(archetype);
}

/** Four traits as integer levels 0–100. A bot is simply a rider with a
 * different RacingSkills, so bot difficulty and player progression become the
 * same dial. */
export interface RacingSkills {
  braking: number;
  cornering: number;
  drafting: number;
  attacking: number;
}

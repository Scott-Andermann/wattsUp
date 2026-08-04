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

/**
 * Bot tactical states. `corner exit` is deliberately not one of them — it is an
 * overlay on whatever the bot was already doing, not a mode it enters.
 */
export type BotTacticalState =
  | "sitting in"
  | "covering"
  | "attacking"
  | "chasing"
  | "cracked";

export interface BotMemory {
  state: BotTacticalState;
  kickUntilSec: number | null;
  pullUntilSec: number | null;
  chaseCommitted: boolean | null;
  overThresholdSec: number;
  underThresholdSec: number;
}

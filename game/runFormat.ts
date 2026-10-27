import { hashString, seedFromSignature } from "@/game/storySignature";
import type { RunRoomKind } from "@/utilities/types";

/**
 * The shape of a run around its rooms. Every number is a tuning guess,
 * exported so tests pin it.
 */

/** Unscored spin before room 1. */
export const WARMUP_SEC = 180;
export const WARMUP_GRADE_PCT = 0;
/** Rider-length spin after the last room, until Done. */
export const COOLDOWN_GRADE_PCT = 0;
/** Soft-pedal window between rooms in which one card is picked. */
export const DRAFT_WINDOW_SEC = 90;
export const DRAFT_GRADE_PCT = 0;
/**
 * The last seconds of a draft window, in which the trainer already holds the
 * next room's command so its control write lands ahead of the room. Ready
 * cuts a window down to this, never below it.
 */
export const DRAFT_SKIP_LEAD_SEC = 5;
/** Rooms in the main run. Closing the last one is the finish. */
export const MAIN_ROOM_COUNT = 6;

/**
 * A seed for one seeded decision in a run. `mulberry32` hands back a closure,
 * which cannot live in reducer state, so each decision derives its own.
 */
export function mixSeed(seed: number, salt: string, index: number): number {
  return seedFromSignature(hashString(`${seed}:${salt}:${index}`));
}

/** The kind of room `roomIndex` (1-based). Every room is a Hold until the seeded order lands. */
export function roomKindAt(_seed: number, _roomIndex: number): RunRoomKind {
  return "hold";
}

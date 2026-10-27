import { hashString, mulberry32, seedFromSignature } from "@/game/storySignature";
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

/** Room kinds a run draws from. Only those built so far. */
export const RUN_ROOM_KINDS: readonly RunRoomKind[] = ["hold", "climb", "grind"];

/**
 * A stable seed for one decision of a run. Each decision gets its own
 * generator, since a generator is a closure and cannot live in reducer state.
 */
export function mixSeed(seed: number, salt: string, index: number): number {
  return seedFromSignature(hashString(`${seed}:${salt}:${index}`));
}

/**
 * Rooms for block `blockIndex` (0-based), a main run's worth each. Every kind
 * is drawn uniformly from those that differ from the room before it, the last
 * of the previous block included, so no kind runs back to back. A block
 * missing a kind is redrawn from the same generator, so every kind is in it.
 */
export function roomBlock(seed: number, blockIndex: number): RunRoomKind[] {
  const before: RunRoomKind | null =
    blockIndex > 0 ? roomBlock(seed, blockIndex - 1)[MAIN_ROOM_COUNT - 1] : null;
  const rng = mulberry32(mixSeed(seed, "block", blockIndex));
  for (;;) {
    let previous = before;
    const block: RunRoomKind[] = [];
    for (let i = 0; i < MAIN_ROOM_COUNT; i++) {
      const choices = RUN_ROOM_KINDS.filter((kind) => kind !== previous);
      previous = choices[Math.floor(rng() * choices.length)];
      block.push(previous);
    }
    if (RUN_ROOM_KINDS.every((kind) => block.includes(kind))) return block;
  }
}

/** 1-based room index → kind. */
export function roomKindAt(seed: number, roomIndex: number): RunRoomKind {
  const position = roomIndex - 1;
  return roomBlock(seed, Math.floor(position / MAIN_ROOM_COUNT))[position % MAIN_ROOM_COUNT];
}

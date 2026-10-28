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

/** Every block rides each of these once before its boss. */
export const REGULAR_ROOM_KINDS: readonly RunRoomKind[] = ["hold", "climb", "sprint", "grind"];
/** The one extra room a block adds is one of these. */
export const EXTRA_ROOM_KINDS: readonly RunRoomKind[] = ["hold", "climb", "grind"];
/** The last room of every block. */
export const BOSS_ROOM_KIND: RunRoomKind = "ramp";

/**
 * A stable seed for one decision of a run. Each decision gets its own
 * generator, since a generator is a closure and cannot live in reducer state.
 */
export function mixSeed(seed: number, salt: string, index: number): number {
  return seedFromSignature(hashString(`${seed}:${salt}:${index}`));
}

/**
 * Rooms for block `blockIndex` (0-based), a main run's worth each: every
 * regular kind once plus one extra, shuffled, then the boss. A shuffle that
 * puts a kind back to back is redrawn. The boss is never among the rooms
 * before it, so a block boundary cannot repeat a kind either.
 */
export function roomBlock(seed: number, blockIndex: number): RunRoomKind[] {
  const rng = mulberry32(mixSeed(seed, "block", blockIndex));
  const extra = EXTRA_ROOM_KINDS[Math.floor(rng() * EXTRA_ROOM_KINDS.length)];
  const rooms = [...REGULAR_ROOM_KINDS, extra];
  do {
    // Fisher–Yates.
    for (let i = rooms.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [rooms[i], rooms[j]] = [rooms[j], rooms[i]];
    }
  } while (rooms.some((kind, i) => i > 0 && kind === rooms[i - 1]));
  return [...rooms, BOSS_ROOM_KIND];
}

/** Endless: each room past the finish raises every target by this share of the main run's. */
export const ENDLESS_INTENSITY_STEP = 0.04;

/** Whether room `roomIndex` (1-based) is past the finish. */
export function isEndless(roomIndex: number): boolean {
  return roomIndex > MAIN_ROOM_COUNT;
}

/**
 * How hard room `roomIndex` (1-based) is against the main run: 1 through the
 * finish, then ENDLESS_INTENSITY_STEP more each room, uncapped.
 */
export function roomIntensity(roomIndex: number): number {
  return 1 + ENDLESS_INTENSITY_STEP * Math.max(0, roomIndex - MAIN_ROOM_COUNT);
}

/** 1-based room index → kind. */
export function roomKindAt(seed: number, roomIndex: number): RunRoomKind {
  const position = roomIndex - 1;
  return roomBlock(seed, Math.floor(position / MAIN_ROOM_COUNT))[position % MAIN_ROOM_COUNT];
}

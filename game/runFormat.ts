/**
 * The shape of a run around its rooms. Every number is a tuning guess,
 * exported so tests pin it.
 */

/** Unscored spin before room 1. */
export const WARMUP_SEC = 180;
export const WARMUP_GRADE_PCT = 0;
/** Rider-length spin after the last room, until Done. */
export const COOLDOWN_GRADE_PCT = 0;
/** Rooms in the main run. Closing the last one is the finish. */
export const MAIN_ROOM_COUNT = 6;

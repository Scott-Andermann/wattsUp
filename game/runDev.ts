import { competentRunWatts } from "@/game/runHarness";
import { runReducer } from "@/game/runReducer";
import type { RunAction, RunState } from "@/utilities/types";

/**
 * The pure halves of the dev harness. Each is a tick stream folded through
 * `runReducer`; nothing edits state by hand.
 */

/** Ample: the longest phase ends well inside it; this only stops a runaway. */
export const DEV_FOLD_MAX_STEPS = 3600;

/** The harness's time-warp choices: one clock tick rides this many times its length. */
export const DEV_TIME_WARPS = [1, 10, 30] as const;

/** No warped step is coarser than a real clock tick, so a 20 s Sprint is still 20 steps. */
export const DEV_MAX_STEP_SEC = 1;

/**
 * One clock tick × warp, split into steps of at most DEV_MAX_STEP_SEC with the
 * same watts. The steps sum to `dtSec × warp`; any remainder is the last step.
 */
export function warpTicks(watts: number, dtSec: number, warp: number): RunAction[] {
  const totalSec = dtSec * warp;
  const whole = Math.floor(totalSec / DEV_MAX_STEP_SEC);
  const remainderSec = totalSec - whole * DEV_MAX_STEP_SEC;
  const steps: RunAction[] = Array.from({ length: whole }, () => ({
    type: "tick",
    watts,
    dtSec: DEV_MAX_STEP_SEC,
  }));
  if (remainderSec > 0) steps.push({ type: "tick", watts, dtSec: remainderSec });
  return steps;
}

/** Same phase kind and, in a room, the same room. */
function samePhase(a: RunState, b: RunState): boolean {
  if (a.phase.kind !== b.phase.kind) return false;
  return a.phase.kind !== "room" || b.phase.kind !== "room" || a.phase.index === b.phase.index;
}

/**
 * Folds one-second ticks at `watts` until the phase changes, at most
 * DEV_FOLD_MAX_STEPS. A cooldown runs until Done and a paused run does not
 * advance, so neither has a phase to fold out of.
 */
function foldUntilPhaseChanges(state: RunState, watts: (s: RunState) => number): RunState {
  if (state.phase.kind === "cooldown" || state.paused || state.status === "ended") return state;
  let next = state;
  for (let i = 0; i < DEV_FOLD_MAX_STEPS && samePhase(next, state); i++) {
    next = runReducer(next, { type: "tick", watts: watts(next), dtSec: 1 });
  }
  return next;
}

/** The harness's start-room choices: the first room, the boss, the first past the finish, the second endless boss. */
export const DEV_START_ROOMS = [1, 6, 7, 13] as const;

/**
 * Fold competent-rider ticks, every draft window run out to its auto-pick,
 * until room `roomIndex` has just started. Each phase is a skip, at most one
 * per room and window on the way, so a run that cannot get there (an endless
 * crack) stops where it ended up.
 */
export function fastForwardToRoom(state: RunState, roomIndex: number): RunState {
  let next = state;
  for (let i = 0; i < 2 * roomIndex; i++) {
    if (next.phase.kind === "room" && next.phase.index === roomIndex) break;
    const skipped = skipPhase(next);
    if (skipped === next) break;
    next = skipped;
  }
  return next;
}

/** Fold competent-rider ticks until the phase kind or room index changes. */
export function skipPhase(state: RunState): RunState {
  return foldUntilPhaseChanges(state, competentRunWatts);
}

/**
 * Fold 0 W ticks until the current room latches. A room that would close
 * cleared instead (a Sprint, which has no crack floor, or one with less time
 * left than the latch needs) is left unchanged, as is anything outside a room.
 */
export function forceCrack(state: RunState): RunState {
  if (state.phase.kind !== "room") return state;
  const next = foldUntilPhaseChanges(state, () => 0);
  const closed = next.rooms[state.rooms.length];
  return closed !== undefined && !closed.cleared ? next : state;
}

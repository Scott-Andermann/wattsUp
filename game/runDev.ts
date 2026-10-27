import { competentRunWatts } from "@/game/runHarness";
import { runReducer } from "@/game/runReducer";
import type { RunState } from "@/utilities/types";

/**
 * The pure halves of the dev bar. Each is a tick stream folded through
 * `runReducer`; nothing edits state by hand.
 */

/** Ample: the longest phase ends well inside it; this only stops a runaway. */
export const DEV_FOLD_MAX_STEPS = 3600;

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

/** Fold competent-rider ticks until the phase kind or room index changes. */
export function skipPhase(state: RunState): RunState {
  return foldUntilPhaseChanges(state, competentRunWatts);
}

/**
 * Fold 0 W ticks until the current room closes. No-op outside a room. A room
 * with less time left than the latch needs runs out its clock instead.
 */
export function forceCrack(state: RunState): RunState {
  if (state.phase.kind !== "room") return state;
  return foldUntilPhaseChanges(state, () => 0);
}

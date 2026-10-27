import { useCallback, useMemo, useReducer } from "react";

import { initRunState, runReducer, trainerCommand } from "@/game/runReducer";
import { useRideClock } from "@/hooks/useRideClock";
import type { RunCardId, RunState, SensorTick, TrainerCommand } from "@/utilities/types";

export interface UseRunSessionOptions {
  /** Frozen at the first render, like every other ride session. */
  ftp: number;
}

export interface RunSession {
  state: RunState;
  /** What the trainer should hold now. The screen writes it. */
  command: TrainerCommand;
  /** Takes a card from the draft window's offer; once per window. */
  pick: (card: RunCardId) => void;
  /** Stops the run: the room banks what it has, uncleared, then cooldown. */
  end: () => void;
  done: () => void;
  pause: () => void;
  resume: () => void;
}

/**
 * Runs one run off the live trainer feed. The seed is minted here, once, from
 * the wall clock: `game/` may not read it, and a hook may.
 */
export function useRunSession(
  lastTick: SensorTick | null,
  opts: UseRunSessionOptions,
): RunSession {
  const [state, dispatch] = useReducer(runReducer, opts.ftp, (ftp) =>
    initRunState({ seed: Date.now() % 2 ** 31, ftp }),
  );

  useRideClock(lastTick, state.status !== "ended", (tick, dt) => {
    dispatch({ type: "tick", watts: tick.watts, dtSec: dt });
  });

  const command = trainerCommand(state);
  const pick = useCallback((card: RunCardId) => dispatch({ type: "pick", card }), []);
  const end = useCallback(() => dispatch({ type: "end" }), []);
  const done = useCallback(() => dispatch({ type: "done" }), []);
  const pause = useCallback(() => dispatch({ type: "pause" }), []);
  const resume = useCallback(() => dispatch({ type: "resume" }), []);

  return useMemo(
    () => ({ state, command, pick, end, done, pause, resume }),
    [state, command, pick, end, done, pause, resume],
  );
}

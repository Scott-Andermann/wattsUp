import { useCallback, useMemo, useReducer, useRef } from "react";

import { initRunState, runReducer, trainerCommand } from "@/game/runReducer";
import { useRideClock } from "@/hooks/useRideClock";
import { useRideRecorder } from "@/hooks/useRideRecorder";
import type {
  RideRecording,
  RunCardId,
  RunState,
  SensorTick,
  TrainerCommand,
} from "@/utilities/types";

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
  /** After a pick, cuts the draft window to its last DRAFT_SKIP_LEAD_SEC. */
  ready: () => void;
  /** Stops the run: the room banks what it has, uncleared, then cooldown. */
  end: () => void;
  done: () => void;
  pause: () => void;
  resume: () => void;
  /** The power samples so far, one per unpaused clock second. */
  snapshotRecording: () => RideRecording;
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

  // Read by the clock callback, so a pause stops recording without re-subscribing.
  const stateRef = useRef(state);
  stateRef.current = state;
  const recorder = useRideRecorder();

  useRideClock(lastTick, state.status !== "ended", (tick, dt) => {
    dispatch({ type: "tick", watts: tick.watts, dtSec: dt });
    // Paused ticks only add to pausedSec; skipping them keeps samples in step.
    if (!stateRef.current.paused && stateRef.current.status !== "ended") {
      recorder.record(tick, dt, Date.now());
    }
  });

  const command = trainerCommand(state);
  const pick = useCallback((card: RunCardId) => dispatch({ type: "pick", card }), []);
  const ready = useCallback(() => dispatch({ type: "ready" }), []);
  const end = useCallback(() => dispatch({ type: "end" }), []);
  const done = useCallback(() => dispatch({ type: "done" }), []);
  const pause = useCallback(() => dispatch({ type: "pause" }), []);
  const resume = useCallback(() => dispatch({ type: "resume" }), []);
  const snapshotRecording = useCallback(() => recorder.snapshot(), [recorder]);

  return useMemo(
    () => ({ state, command, pick, ready, end, done, pause, resume, snapshotRecording }),
    [state, command, pick, ready, end, done, pause, resume, snapshotRecording],
  );
}

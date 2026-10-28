import { useCallback, useMemo, useReducer, useRef, useState } from "react";

import { fastForwardToRoom, forceCrack, skipPhase, warpTicks } from "@/game/runDev";
import { initRunState, runReducer, trainerCommand } from "@/game/runReducer";
import { useRideClock } from "@/hooks/useRideClock";
import { useRideRecorder } from "@/hooks/useRideRecorder";
import type {
  RideRecording,
  RunAction,
  RunCardId,
  RunState,
  SensorTick,
  TrainerCommand,
} from "@/utilities/types";

/** Run harness options. A run started with them is never saved. */
export interface RunDevOptions {
  /** Replaces the clock-minted seed, so a run can be replayed. */
  seed?: number;
  /** Each clock tick rides this many times its length, in 1 s steps. */
  timeWarp: number;
  /** The run opens at this room's start, fast-forwarded by the competent rider; absent, at the warmup. */
  startRoom?: number;
  /** Taken before the warmup, as drafted cards are. */
  startingCards?: RunCardId[];
}

export interface UseRunSessionOptions {
  /** Frozen at the first render, like every other ride session. */
  ftp: number;
  /** Rider plus bike; frozen with FTP. */
  massKg: number;
  /** Frozen at the first render. The screen passes it only in development builds. */
  dev?: RunDevOptions;
}

export interface RunSession {
  state: RunState;
  /** What the trainer should hold now. The screen writes it. */
  command: TrainerCommand;
  /** Changes the pending choice until Ready or the draft timer expires. */
  pick: (card: RunCardId) => void;
  /** Commits the choice and cuts the draft window to at most DRAFT_SKIP_LEAD_SEC. */
  ready: () => void;
  /** Stops the run: the room banks what it has, uncleared, then cooldown. */
  end: () => void;
  done: () => void;
  pause: () => void;
  resume: () => void;
  /** The power samples so far, one per unpaused clock second. */
  snapshotRecording: () => RideRecording;
  /** Dev bar: ride the current phase out as the competent rider. */
  devSkip: () => void;
  /** Dev bar: ride 0 W until the current room closes. */
  devCrack: () => void;
  /** True for a harness run, or once the dev bar has changed the run; such a run is never saved. */
  isDevRun: boolean;
}

type SessionAction = RunAction | { type: "devFold"; fold: (s: RunState) => RunState };

/** The run, and whether the dev bar has changed it. */
interface SessionState {
  run: RunState;
  devUsed: boolean;
}

/**
 * Runs one run off the live trainer feed. The seed is minted here, once, from
 * the wall clock: `game/` may not read it, and a hook may.
 */
export function useRunSession(
  lastTick: SensorTick | null,
  opts: UseRunSessionOptions,
): RunSession {
  const [dev] = useState(opts.dev);
  const [{ run: state, devUsed }, dispatch] = useReducer(sessionReducer, opts, ({ ftp, massKg }) => {
    const fresh = initRunState({
      seed: dev?.seed ?? Date.now() % 2 ** 31,
      ftp,
      massKg,
      startingCards: dev?.startingCards,
    });
    const run = dev?.startRoom === undefined ? fresh : fastForwardToRoom(fresh, dev.startRoom);
    return { run, devUsed: false };
  });
  const timeWarp = dev?.timeWarp ?? 1;

  // Read by the clock callback, so a pause stops recording without re-subscribing.
  const stateRef = useRef(state);
  stateRef.current = state;
  const recorder = useRideRecorder();

  useRideClock(lastTick, state.status !== "ended", (tick, dt) => {
    for (const step of warpTicks(tick.watts, dt, timeWarp)) dispatch(step);
    // One sample per clock tick at its real dt, however far warp moved the run.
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

  const devSkip = useCallback(() => dispatch({ type: "devFold", fold: skipPhase }), []);
  const devCrack = useCallback(() => dispatch({ type: "devFold", fold: forceCrack }), []);

  return useMemo(
    () => ({
      state,
      command,
      pick,
      ready,
      end,
      done,
      pause,
      resume,
      snapshotRecording,
      devSkip,
      devCrack,
      isDevRun: dev !== undefined || devUsed,
    }),
    [
      state,
      command,
      pick,
      ready,
      end,
      done,
      pause,
      resume,
      snapshotRecording,
      devSkip,
      devCrack,
      dev,
      devUsed,
    ],
  );
}

/**
 * `runReducer`, plus the dev bar's fold, applied to the run as it stands after
 * every action queued before it. The run reducer gains no dev action. A press
 * the fold leaves unchanged (Crack in the warmup) is not a use.
 */
function sessionReducer(state: SessionState, action: SessionAction): SessionState {
  if (action.type !== "devFold") return { ...state, run: runReducer(state.run, action) };
  const run = action.fold(state.run);
  return run === state.run ? state : { run, devUsed: true };
}

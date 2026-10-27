import { advanceShortfall, DEFAULT_CRACK_CONFIG, hasLatched } from "@/game/crackDetector";
import { COOLDOWN_GRADE_PCT, WARMUP_GRADE_PCT, WARMUP_SEC } from "@/game/runFormat";
import { accruePoints, crackFloorWatts, roomCommand, roomDurationSec } from "@/game/runRooms";
import type { RunAction, RunPhase, RunState, TrainerCommand } from "@/utilities/types";

/**
 * A run: warmup, then rooms, then a cooldown that lasts until the rider taps
 * Done. Pure and seeded, so a seed and a tick stream replay the same run.
 */
export function initRunState(input: { seed: number; ftp: number }): RunState {
  return {
    seed: input.seed,
    ftp: input.ftp,
    status: "running",
    paused: false,
    phase: { kind: "warmup", elapsedSec: 0 },
    elapsedSec: 0,
    pausedSec: 0,
    rooms: [],
    score: 0,
  };
}

export function runReducer(state: RunState, action: RunAction): RunState {
  switch (action.type) {
    case "pause":
      return { ...state, paused: true };
    case "resume":
      return { ...state, paused: false };
    case "done":
      return state.phase.kind === "cooldown" ? { ...state, status: "ended" } : state;
    case "tick":
      if (state.status === "ended") return state;
      if (state.paused) return { ...state, pausedSec: state.pausedSec + action.dtSec };
      return tick(state, action.watts, action.dtSec);
  }
}

/** What the trainer should hold right now. */
export function trainerCommand(state: RunState): TrainerCommand {
  const { phase } = state;
  switch (phase.kind) {
    case "warmup":
      return { mode: "sim", gradePct: WARMUP_GRADE_PCT };
    case "room":
      return roomCommand(phase.roomKind, phase.elapsedSec, { ftp: state.ftp });
    case "cooldown":
      return { mode: "sim", gradePct: COOLDOWN_GRADE_PCT };
  }
}

/** Seconds left in the current phase; null in the cooldown, which runs until Done. */
export function phaseRemainingSec(state: RunState): number | null {
  const { phase } = state;
  switch (phase.kind) {
    case "warmup":
      return WARMUP_SEC - phase.elapsedSec;
    case "room":
      return roomDurationSec(phase.roomKind) - phase.elapsedSec;
    case "cooldown":
      return null;
  }
}

function startRoom(index: number): RunPhase {
  return {
    kind: "room",
    index,
    roomKind: "hold",
    elapsedSec: 0,
    basePoints: 0,
    shortfallSec: 0,
    shortfallTotalSec: 0,
  };
}

/**
 * Advances by `dtSec`, splitting a tick that crosses a phase boundary so the
 * boundary lands exactly rather than on a whole tick. The remainder carries
 * into the next phase with the same watts.
 */
function tick(state: RunState, watts: number, dtSec: number): RunState {
  if (dtSec <= 0) return state;
  const { phase } = state;

  switch (phase.kind) {
    case "warmup": {
      const remaining = WARMUP_SEC - phase.elapsedSec;
      const step = Math.min(dtSec, remaining);
      const advanced = { ...state, elapsedSec: state.elapsedSec + step };
      if (step < remaining) {
        return { ...advanced, phase: { ...phase, elapsedSec: phase.elapsedSec + step } };
      }
      return tick({ ...advanced, phase: startRoom(1) }, watts, dtSec - step);
    }

    case "room": {
      const ctx = { ftp: state.ftp };
      const remaining = roomDurationSec(phase.roomKind) - phase.elapsedSec;
      const step = Math.min(dtSec, remaining);
      const floor = crackFloorWatts(phase.roomKind, phase.elapsedSec, ctx);
      const shortfallSec = advanceShortfall(
        phase.shortfallSec,
        watts,
        floor,
        step,
        DEFAULT_CRACK_CONFIG,
      );
      const room = {
        ...phase,
        elapsedSec: phase.elapsedSec + step,
        basePoints: phase.basePoints + accruePoints(phase.roomKind, watts, step, ctx),
        shortfallSec,
        shortfallTotalSec: phase.shortfallTotalSec + (shortfallSec > 0 ? step : 0),
      };
      const advanced = { ...state, elapsedSec: state.elapsedSec + step };
      // A latch takes the whole tick that crossed it; only a room's own end splits a tick.
      const latched = hasLatched(shortfallSec, DEFAULT_CRACK_CONFIG);
      if (step < remaining && !latched) return { ...advanced, phase: room };
      return tick(closeRoom(advanced, room, !latched), watts, dtSec - step);
    }

    case "cooldown":
      return { ...state, elapsedSec: state.elapsedSec + dtSec };
  }
}

/**
 * Banks a room, cleared or cut short by a crack, and moves past it. A crack is
 * never fatal here: the run goes on exactly as it would after a cleared room.
 */
function closeRoom(
  state: RunState,
  room: Extract<RunPhase, { kind: "room" }>,
  cleared: boolean,
): RunState {
  const score = Math.round(room.basePoints);
  return {
    ...state,
    rooms: [
      ...state.rooms,
      {
        index: room.index,
        kind: room.roomKind,
        basePoints: room.basePoints,
        score,
        cleared,
        shortfallSec: room.shortfallTotalSec,
      },
    ],
    score: state.score + score,
    phase: { kind: "cooldown" },
  };
}

import { COOLDOWN_GRADE_PCT, WARMUP_GRADE_PCT, WARMUP_SEC } from "@/game/runFormat";
import { HOLD_BAND_PCT, HOLD_GRADE_PCT, HOLD_SEC } from "@/game/runRooms";
import {
  initRunState,
  phaseRemainingSec,
  runReducer,
  trainerCommand,
} from "@/game/runReducer";
import { FTP, makeRunState, rideRun } from "@/game/testing/helpers";
import type { RunState } from "@/utilities/types";

/** Inside the Hold band at FTP 250: 220–235 W. */
const IN_BAND = 230;
/** Below the Hold band at FTP 250. */
const BELOW_BAND = 200;

/** A state at the first second of room 1. */
function atRoomStart(): RunState {
  return rideRun(makeRunState(), 0, WARMUP_SEC);
}

describe("run format constants", () => {
  it("pins the warmup and cooldown", () => {
    expect(WARMUP_SEC).toBe(180);
    expect(WARMUP_GRADE_PCT).toBe(0);
    expect(COOLDOWN_GRADE_PCT).toBe(0);
  });
});

describe("initRunState", () => {
  it("starts running in a fresh warmup with no score", () => {
    const state = initRunState({ seed: 7, ftp: FTP });
    expect(state).toEqual({
      seed: 7,
      ftp: FTP,
      status: "running",
      paused: false,
      phase: { kind: "warmup", elapsedSec: 0 },
      elapsedSec: 0,
      pausedSec: 0,
      score: 0,
    });
  });
});

describe("warmup", () => {
  it("gives way to the Hold room after exactly WARMUP_SEC", () => {
    const almost = rideRun(makeRunState(), IN_BAND, WARMUP_SEC - 1);
    expect(almost.phase).toEqual({ kind: "warmup", elapsedSec: WARMUP_SEC - 1 });

    const done = rideRun(almost, IN_BAND, 1);
    expect(done.phase).toEqual({
      kind: "room",
      index: 1,
      roomKind: "hold",
      elapsedSec: 0,
      basePoints: 0,
    });
    expect(done.elapsedSec).toBe(WARMUP_SEC);
  });

  it("earns nothing, even ridden inside the band", () => {
    const state = rideRun(makeRunState(), IN_BAND, WARMUP_SEC);
    expect(state.score).toBe(0);
    expect(state.phase.kind === "room" && state.phase.basePoints).toBe(0);
  });

  it("carries a tick that straddles the boundary into the room", () => {
    const state = runReducer(
      makeRunState({ phase: { kind: "warmup", elapsedSec: WARMUP_SEC - 0.5 } }),
      { type: "tick", watts: IN_BAND, dtSec: 1 },
    );
    expect(state.phase).toEqual({
      kind: "room",
      index: 1,
      roomKind: "hold",
      elapsedSec: 0.5,
      basePoints: 0.5,
    });
  });
});

describe("Hold room", () => {
  it("ridden in-band throughout earns exactly HOLD_SEC base points", () => {
    const state = rideRun(atRoomStart(), IN_BAND, HOLD_SEC - 1);
    expect(state.phase).toMatchObject({ kind: "room", basePoints: HOLD_SEC - 1 });

    const closed = rideRun(state, IN_BAND, 1);
    expect(closed.score).toBe(240);
    expect(closed.score).toBe(HOLD_SEC);
  });

  it("earns nothing for out-of-band seconds", () => {
    let state = rideRun(atRoomStart(), IN_BAND, 100);
    state = rideRun(state, BELOW_BAND, 40);
    state = rideRun(state, FTP * HOLD_BAND_PCT[1] + 1, 50);
    state = rideRun(state, IN_BAND, 50);
    expect(state.score).toBe(150);
  });

  it("goes to cooldown once it reaches its duration", () => {
    const state = rideRun(atRoomStart(), IN_BAND, HOLD_SEC);
    expect(state.phase).toEqual({ kind: "cooldown" });
    expect(state.status).toBe("running");
  });

  it("does not credit the part of a tick that runs past the room's end", () => {
    const nearEnd = rideRun(atRoomStart(), IN_BAND, HOLD_SEC - 1);
    const state = runReducer(nearEnd, { type: "tick", watts: IN_BAND, dtSec: 3 });
    expect(state.score).toBe(HOLD_SEC);
    expect(state.elapsedSec).toBe(WARMUP_SEC + HOLD_SEC + 2);
  });

  it("rounds the room's base points into the run score", () => {
    const state = runReducer(rideRun(atRoomStart(), IN_BAND, HOLD_SEC - 1), {
      type: "tick",
      watts: BELOW_BAND,
      dtSec: 1,
    });
    // 239 in band, the last second out.
    expect(state.score).toBe(239);
  });
});

describe("cooldown", () => {
  const cooled = () => rideRun(atRoomStart(), IN_BAND, HOLD_SEC);

  it("keeps counting ride time but earns nothing", () => {
    const state = rideRun(cooled(), IN_BAND, 30);
    expect(state.elapsedSec).toBe(WARMUP_SEC + HOLD_SEC + 30);
    expect(state.score).toBe(HOLD_SEC);
  });

  it("ends the ride on Done", () => {
    const state = runReducer(cooled(), { type: "done" });
    expect(state.status).toBe("ended");
  });

  it("ignores Done before cooldown", () => {
    const state = runReducer(atRoomStart(), { type: "done" });
    expect(state.status).toBe("running");
  });

  it("ignores ticks once ended", () => {
    const ended = runReducer(cooled(), { type: "done" });
    expect(rideRun(ended, IN_BAND, 10)).toBe(ended);
  });
});

describe("pause", () => {
  it("adds only paused time while paused", () => {
    const before = rideRun(atRoomStart(), IN_BAND, 10);
    const paused = runReducer(before, { type: "pause" });
    const after = rideRun(paused, IN_BAND, 30);
    expect(after).toEqual({ ...paused, pausedSec: 30 });
  });

  it("resumes where it left off", () => {
    const paused = runReducer(atRoomStart(), { type: "pause" });
    const resumed = runReducer(paused, { type: "resume" });
    const state = rideRun(resumed, IN_BAND, 5);
    expect(state.paused).toBe(false);
    expect(state.phase).toMatchObject({ kind: "room", elapsedSec: 5, basePoints: 5 });
  });
});

describe("purity", () => {
  it("produces deep-equal state from the same seed and tick stream", () => {
    const stream = [100, 230, 230, 250, 0, 225, 300, 230];
    const play = () => {
      let state = initRunState({ seed: 42, ftp: FTP });
      for (let i = 0; i < 500; i++) {
        state = runReducer(state, {
          type: "tick",
          watts: stream[i % stream.length],
          dtSec: 1 + (i % 3) * 0.25,
        });
      }
      return state;
    };
    expect(play()).toEqual(play());
  });
});

describe("phaseRemainingSec", () => {
  it("counts the warmup down from WARMUP_SEC", () => {
    expect(phaseRemainingSec(makeRunState())).toBe(WARMUP_SEC);
    expect(phaseRemainingSec(rideRun(makeRunState(), 0, 30))).toBe(150);
  });

  it("counts the room down from its duration", () => {
    expect(phaseRemainingSec(atRoomStart())).toBe(HOLD_SEC);
    expect(phaseRemainingSec(rideRun(atRoomStart(), 0, 40))).toBe(200);
  });

  it("is null in the cooldown, which lasts until Done", () => {
    expect(phaseRemainingSec(rideRun(atRoomStart(), 0, HOLD_SEC))).toBeNull();
  });
});

describe("trainerCommand", () => {
  it("is sim WARMUP_GRADE_PCT in the warmup", () => {
    expect(trainerCommand(makeRunState())).toEqual({ mode: "sim", gradePct: WARMUP_GRADE_PCT });
  });

  it("is the Hold grade in the Hold room", () => {
    expect(trainerCommand(atRoomStart())).toEqual({ mode: "sim", gradePct: HOLD_GRADE_PCT });
  });

  it("is sim COOLDOWN_GRADE_PCT in the cooldown", () => {
    const state = rideRun(atRoomStart(), IN_BAND, HOLD_SEC);
    expect(trainerCommand(state)).toEqual({ mode: "sim", gradePct: COOLDOWN_GRADE_PCT });
  });
});

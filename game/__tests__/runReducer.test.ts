import { DEFAULT_CRACK_CONFIG } from "@/game/crackDetector";
import {
  COOLDOWN_GRADE_PCT,
  MAIN_ROOM_COUNT,
  WARMUP_GRADE_PCT,
  WARMUP_SEC,
} from "@/game/runFormat";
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

/** Every room of the main run, ridden in band. */
const MAIN_RUN_SEC = MAIN_ROOM_COUNT * HOLD_SEC;

describe("run format constants", () => {
  it("pins the warmup and cooldown", () => {
    expect(WARMUP_SEC).toBe(180);
    expect(WARMUP_GRADE_PCT).toBe(0);
    expect(COOLDOWN_GRADE_PCT).toBe(0);
  });

  it("pins the main run at six rooms", () => {
    expect(MAIN_ROOM_COUNT).toBe(6);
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
      rooms: [],
      score: 0,
      scoreAtFinish: null,
      endCause: null,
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
      shortfallSec: 0,
      shortfallTotalSec: 0,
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
      shortfallSec: 0,
      shortfallTotalSec: 0,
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

  it("closes as cleared once it reaches its duration, and the next room opens", () => {
    const state = rideRun(atRoomStart(), IN_BAND, HOLD_SEC);
    expect(state.rooms).toEqual([
      {
        index: 1,
        kind: "hold",
        basePoints: HOLD_SEC,
        score: HOLD_SEC,
        cleared: true,
        shortfallSec: 0,
      },
    ]);
    expect(state.phase).toEqual({
      kind: "room",
      index: 2,
      roomKind: "hold",
      elapsedSec: 0,
      basePoints: 0,
      shortfallSec: 0,
      shortfallTotalSec: 0,
    });
    expect(state.status).toBe("running");
  });

  it("carries a tick that straddles the room's end into the next room", () => {
    const nearEnd = rideRun(atRoomStart(), IN_BAND, HOLD_SEC - 1);
    const state = runReducer(nearEnd, { type: "tick", watts: IN_BAND, dtSec: 1.5 });
    expect(state.phase).toEqual({
      kind: "room",
      index: 2,
      roomKind: "hold",
      elapsedSec: 0.5,
      basePoints: 0.5,
      shortfallSec: 0,
      shortfallTotalSec: 0,
    });
    expect(state.score).toBe(HOLD_SEC);
  });

  it("does not credit the room with the part of a tick that runs past its end", () => {
    const nearEnd = rideRun(atRoomStart(), BELOW_BAND, HOLD_SEC - 1);
    const state = runReducer(nearEnd, { type: "tick", watts: IN_BAND, dtSec: 3 });
    expect(state.rooms[0].basePoints).toBe(1);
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

describe("cracks", () => {
  /** Under 90 % of the Hold floor (220 W) at FTP 250: half FTP. */
  const SHORT = FTP * 0.5;

  it("pins the detector config the run uses", () => {
    expect(DEFAULT_CRACK_CONFIG).toEqual({ shortfallPct: 0.1, sustainedSec: 30 });
  });

  it("builds shortfall seconds in the room while the rider is under the floor", () => {
    const state = rideRun(atRoomStart(), SHORT, 10);
    expect(state.phase).toMatchObject({ kind: "room", shortfallSec: 10 });
  });

  it("measures shortfall 10 % under the floor, so riding just below the band never latches", () => {
    // 200 W is under the 220 W floor but above 198 W.
    const state = rideRun(atRoomStart(), BELOW_BAND, HOLD_SEC);
    expect(state.rooms).toEqual([
      { index: 1, kind: "hold", basePoints: 0, score: 0, cleared: true, shortfallSec: 0 },
    ]);
  });

  it("closes the room uncleared on a latch, keeps its points, and the run carries on", () => {
    const earned = rideRun(atRoomStart(), IN_BAND, 100);
    const almost = rideRun(earned, SHORT, DEFAULT_CRACK_CONFIG.sustainedSec - 1);
    expect(almost.phase.kind).toBe("room");

    const latched = rideRun(almost, SHORT, 1);
    expect(latched.rooms).toEqual([
      { index: 1, kind: "hold", basePoints: 100, score: 100, cleared: false, shortfallSec: 30 },
    ]);
    expect(latched.score).toBe(100);
    expect(latched.elapsedSec).toBe(WARMUP_SEC + 130);
    expect(latched.phase).toEqual({
      kind: "room",
      index: 2,
      roomKind: "hold",
      elapsedSec: 0,
      basePoints: 0,
      shortfallSec: 0,
      shortfallTotalSec: 0,
    });
    expect(latched.endCause).toBeNull();
    expect(latched.status).toBe("running");
  });

  it("resets on recovery: a dip shorter than the latch leaves the room to clear", () => {
    let state = rideRun(atRoomStart(), IN_BAND, 100);
    state = rideRun(state, SHORT, 29);
    state = rideRun(state, IN_BAND, 1);
    expect(state.phase).toMatchObject({ kind: "room", shortfallSec: 0 });

    state = rideRun(state, SHORT, 29);
    state = rideRun(state, IN_BAND, HOLD_SEC - 159);
    expect(state.rooms).toEqual([
      // Shortfall seconds are the room's total, not the last unbroken stretch.
      { index: 1, kind: "hold", basePoints: 182, score: 182, cleared: true, shortfallSec: 58 },
    ]);
  });

  it("a latch in room 6 still passes the finish, into cooldown", () => {
    const inLast = rideRun(atRoomStart(), IN_BAND, MAIN_RUN_SEC - HOLD_SEC + 10);
    const state = rideRun(inLast, SHORT, DEFAULT_CRACK_CONFIG.sustainedSec);
    expect(state.rooms[5]).toEqual({
      index: 6,
      kind: "hold",
      basePoints: 10,
      score: 10,
      cleared: false,
      shortfallSec: 30,
    });
    expect(state.phase).toEqual({ kind: "cooldown" });
    expect(state.scoreAtFinish).toBe(5 * HOLD_SEC + 10);
    expect(state.endCause).toBeNull();
  });
});

describe("main run", () => {
  it("is six Hold rooms back to back", () => {
    const state = rideRun(atRoomStart(), IN_BAND, MAIN_RUN_SEC - 1);
    expect(state.rooms.map((r) => r.index)).toEqual([1, 2, 3, 4, 5]);
    expect(state.rooms.every((r) => r.kind === "hold")).toBe(true);
    expect(state.phase).toMatchObject({ kind: "room", index: 6 });
  });

  it("is short of the finish until room 6 closes", () => {
    const state = rideRun(atRoomStart(), IN_BAND, MAIN_RUN_SEC - 1);
    expect(state.scoreAtFinish).toBeNull();
  });

  it("passes the finish when room 6 closes and goes to cooldown", () => {
    const state = rideRun(atRoomStart(), IN_BAND, MAIN_RUN_SEC);
    expect(state.phase).toEqual({ kind: "cooldown" });
    expect(state.rooms).toHaveLength(6);
    expect(state.rooms.every((r) => r.cleared)).toBe(true);
    expect(state.scoreAtFinish).toBe(1440);
    expect(state.endCause).toBeNull();
    expect(state.status).toBe("running");
  });

  it("scores the run as the sum of its room scores", () => {
    // Rooms 1–6 ridden in band for 240, 200, 160, 120, 80 and 40 s.
    let state = atRoomStart();
    for (let i = 0; i < MAIN_ROOM_COUNT; i++) {
      state = rideRun(state, IN_BAND, HOLD_SEC - 40 * i);
      state = rideRun(state, BELOW_BAND, 40 * i);
    }
    expect(state.rooms.map((r) => r.score)).toEqual([240, 200, 160, 120, 80, 40]);
    expect(state.score).toBe(840);
    expect(state.scoreAtFinish).toBe(840);
  });
});

describe("end", () => {
  it("banks the room's points so far, uncleared, and goes to cooldown", () => {
    const mid = rideRun(rideRun(atRoomStart(), IN_BAND, HOLD_SEC), IN_BAND, 90);
    const state = runReducer(mid, { type: "end" });
    expect(state.rooms[1]).toEqual({
      index: 2,
      kind: "hold",
      basePoints: 90,
      score: 90,
      cleared: false,
      shortfallSec: 0,
    });
    expect(state.score).toBe(HOLD_SEC + 90);
    expect(state.phase).toEqual({ kind: "cooldown" });
    expect(state.endCause).toBe("rider-ended");
    expect(state.status).toBe("running");
  });

  it("from the warmup goes to cooldown with no rooms", () => {
    const state = runReducer(rideRun(makeRunState(), IN_BAND, 60), { type: "end" });
    expect(state.rooms).toEqual([]);
    expect(state.phase).toEqual({ kind: "cooldown" });
    expect(state.endCause).toBe("rider-ended");
  });

  it("in room 6 stops short of the finish", () => {
    const inLast = rideRun(atRoomStart(), IN_BAND, MAIN_RUN_SEC - 1);
    const state = runReducer(inLast, { type: "end" });
    expect(state.rooms[5].cleared).toBe(false);
    expect(state.scoreAtFinish).toBeNull();
  });

  it("is ignored in the cooldown", () => {
    const cooled = rideRun(atRoomStart(), IN_BAND, MAIN_RUN_SEC);
    expect(runReducer(cooled, { type: "end" })).toBe(cooled);
  });
});

describe("cooldown", () => {
  const cooled = () => rideRun(atRoomStart(), IN_BAND, MAIN_RUN_SEC);

  it("keeps counting ride time but earns nothing", () => {
    const state = rideRun(cooled(), IN_BAND, 30);
    expect(state.elapsedSec).toBe(WARMUP_SEC + MAIN_RUN_SEC + 30);
    expect(state.score).toBe(MAIN_RUN_SEC);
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
    expect(phaseRemainingSec(rideRun(atRoomStart(), IN_BAND, 40))).toBe(200);
  });

  it("is null in the cooldown, which lasts until Done", () => {
    expect(phaseRemainingSec(rideRun(atRoomStart(), IN_BAND, MAIN_RUN_SEC))).toBeNull();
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
    const state = rideRun(atRoomStart(), IN_BAND, MAIN_RUN_SEC);
    expect(trainerCommand(state)).toEqual({ mode: "sim", gradePct: COOLDOWN_GRADE_PCT });
  });
});

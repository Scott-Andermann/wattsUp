import { DEFAULT_CRACK_CONFIG } from "@/game/crackDetector";
import { isOneShot, offerCards } from "@/game/runCards";
import { DRAFT_WINDOW_SEC, MAIN_ROOM_COUNT, roomKindAt, WARMUP_SEC } from "@/game/runFormat";
import {
  DEV_MAX_STEP_SEC,
  DEV_START_ROOMS,
  DEV_TIME_WARPS,
  fastForwardToRoom,
  forceCrack,
  skipPhase,
  warpTicks,
} from "@/game/runDev";
import { initRunState, roomContext, runReducer } from "@/game/runReducer";
import { HOLD_SEC } from "@/game/runRooms";
import { FTP, MASS_KG, makeRunState, rideRun, seedWhere } from "@/game/testing/helpers";
import type { RunAction, RunState } from "@/utilities/types";

/** A fresh run whose room 1 is a Hold: 240 s, with a crack floor. */
const HOLD_FIRST_SEED = seedWhere(
  // Untapped, its first window takes a card the hand keeps rather than a one-shot.
  (s) => roomKindAt(s, 1) === "hold" && !isOneShot(offerCards(s, 0, false)[0]),
);
const holdFirstRun = () => makeRunState({ seed: HOLD_FIRST_SEED });

const stepsOf = (actions: RunAction[]) =>
  actions.map((a) => (a.type === "tick" ? a.dtSec : NaN));
const totalOf = (actions: RunAction[]) => stepsOf(actions).reduce((sum, dt) => sum + dt, 0);

describe("warpTicks", () => {
  it("pins the warp choices and the step size", () => {
    expect(DEV_TIME_WARPS).toEqual([1, 10, 30]);
    expect(DEV_MAX_STEP_SEC).toBe(1);
  });

  it("splits one tick at ×30 into thirty 1 s steps at the same watts", () => {
    const actions = warpTicks(200, 1, 30);

    expect(actions).toHaveLength(30);
    expect(actions.every((a) => a.type === "tick" && a.watts === 200 && a.dtSec === 1)).toBe(true);
  });

  it("splits a 1.5 s tick at ×1 into 1 s then 0.5 s", () => {
    expect(warpTicks(200, 1.5, 1)).toEqual([
      { type: "tick", watts: 200, dtSec: 1 },
      { type: "tick", watts: 200, dtSec: 0.5 },
    ]);
  });

  it.each([
    [1, 1, 1],
    [1.5, 1, 1.5],
    [1.5, 10, 15],
    [0.75, 1, 0.75],
    [2.25, 30, 67.5],
  ])("a %s s tick at ×%s totals %s s in steps of at most 1 s", (dtSec, warp, total) => {
    const actions = warpTicks(180, dtSec, warp);

    expect(totalOf(actions)).toBe(total);
    expect(stepsOf(actions).every((dt) => dt > 0 && dt <= DEV_MAX_STEP_SEC)).toBe(true);
  });

  it("gives nothing for a zero-length tick", () => {
    expect(warpTicks(200, 0, 30)).toEqual([]);
  });

  it("folds to exactly what the same 1 s ticks fold to, across the warmup into room 1", () => {
    const start = rideRun(holdFirstRun(), 0, WARMUP_SEC - 20);
    // Three clock ticks at ×30: 90 s, crossing the warmup's end 20 s in.
    const warped = [210, 230, 220]
      .flatMap((watts) => warpTicks(watts, 1, 30))
      .reduce(runReducer, start);

    const direct = rideRun(rideRun(rideRun(start, 210, 30), 230, 30), 220, 30);

    expect(warped).toEqual(direct);
    expect(warped.phase).toMatchObject({ kind: "room", index: 1 });
  });
});

/** Room 1 cracked out at 0 W: the first draft window, before room 2, untouched. */
const inFirstDraft = (): RunState =>
  rideRun(holdFirstRun(), 0, WARMUP_SEC + DEFAULT_CRACK_CONFIG.sustainedSec);

describe("skipPhase", () => {
  it("rides the warmup out to the start of room 1", () => {
    const state = skipPhase(holdFirstRun());

    expect(state.phase).toMatchObject({ kind: "room", index: 1, elapsedSec: 0 });
    expect(state.elapsedSec).toBe(WARMUP_SEC);
  });

  it("clears a Hold room part-way through and opens the draft window", () => {
    const midRoom = rideRun(holdFirstRun(), 0, WARMUP_SEC + 10);

    const state = skipPhase(midRoom);

    expect(state.rooms).toHaveLength(1);
    expect(state.rooms[0]).toMatchObject({ index: 1, cleared: true });
    expect(state.phase).toMatchObject({ kind: "draft", nextIndex: 2 });
    expect(state.elapsedSec).toBe(WARMUP_SEC + HOLD_SEC);
  });

  it("runs out a draft window with nothing picked, taking the first offer, and starts the next room", () => {
    const draft = inFirstDraft();
    if (draft.phase.kind !== "draft") throw new Error("expected a draft window");
    const [first] = draft.phase.offer;

    const state = skipPhase(draft);

    expect(state.cards).toEqual([{ id: first, consumed: false }]);
    expect(state.phase).toMatchObject({ kind: "room", index: 2, elapsedSec: 0 });
    expect(state.elapsedSec).toBe(draft.elapsedSec + DRAFT_WINDOW_SEC);
  });

  it("keeps the rider's pick when skipping a draft window", () => {
    const draft = inFirstDraft();
    if (draft.phase.kind !== "draft") throw new Error("expected a draft window");
    const third = draft.phase.offer[2];
    const picked = runReducer(draft, { type: "pick", card: third });

    const state = skipPhase(picked);

    expect(state.cards).toEqual([{ id: third, consumed: false }]);
    expect(state.phase).toMatchObject({ kind: "room", index: 2 });
  });

  it("leaves a cooldown, a paused run and an ended run unchanged", () => {
    const cooldown = makeRunState({ phase: { kind: "cooldown" } });
    const paused = makeRunState({ paused: true });
    const ended = makeRunState({ phase: { kind: "cooldown" }, status: "ended" });

    expect(skipPhase(cooldown)).toBe(cooldown);
    expect(skipPhase(paused)).toBe(paused);
    expect(skipPhase(ended)).toBe(ended);
  });
});

describe("fastForwardToRoom", () => {
  it("pins the start-room choices", () => {
    expect(DEV_START_ROOMS).toEqual([1, 6, 7, 13]);
  });

  it("lands at the start of room 1 from a fresh run", () => {
    const state = fastForwardToRoom(holdFirstRun(), 1);

    expect(state.phase).toMatchObject({ kind: "room", index: 1, elapsedSec: 0 });
    expect(state.elapsedSec).toBe(WARMUP_SEC);
    expect(state.rooms).toEqual([]);
  });

  it("lands at the start of room 7 with the finish passed, at intensity 1.04", () => {
    const state = fastForwardToRoom(makeRunState(), 7);

    expect(state.phase).toMatchObject({ kind: "room", index: 7, elapsedSec: 0 });
    expect(state.rooms).toHaveLength(MAIN_ROOM_COUNT);
    expect(state.rooms.every((r) => r.cleared)).toBe(true);
    expect(state.scoreAtFinish).toBe(state.score);
    expect(roomContext(state).intensity).toBe(1.04);
    expect(state.status).toBe("running");
  });

  it.each(DEV_START_ROOMS)("reaches start room %i on the competent rider", (startRoom) => {
    const state = fastForwardToRoom(makeRunState(), startRoom);

    expect(state.phase).toMatchObject({ kind: "room", index: startRoom, elapsedSec: 0 });
  });

  it("keeps the starting cards ahead of those auto-picked on the way", () => {
    const start = initRunState({
      seed: 1,
      ftp: FTP,
      massKg: MASS_KG,
      startingCards: ["metronome", "metronome"],
    });

    const state = fastForwardToRoom(start, 7);

    expect(state.cards.slice(0, 2)).toEqual([
      { id: "metronome", consumed: false },
      { id: "metronome", consumed: false },
    ]);
  });
});

describe("forceCrack", () => {
  it("latches a main-run room, closing it uncleared, into the draft window", () => {
    const inRoom = skipPhase(holdFirstRun());

    const state = forceCrack(inRoom);

    expect(state.rooms).toHaveLength(1);
    expect(state.rooms[0]).toMatchObject({
      index: 1,
      cleared: false,
      shortfallSec: DEFAULT_CRACK_CONFIG.sustainedSec,
    });
    expect(state.phase).toMatchObject({ kind: "draft", nextIndex: 2 });
    expect(state.elapsedSec).toBe(WARMUP_SEC + DEFAULT_CRACK_CONFIG.sustainedSec);
    expect(state.endCause).toBeNull();
  });

  describe("in endless", () => {
    /** Room 7 is a room with a crack floor: anything but a Sprint. */
    const FLOORED_SEVEN_SEED = seedWhere((s) => roomKindAt(s, MAIN_ROOM_COUNT + 1) !== "sprint");
    /** Room 7's first second, reached by skips, holding `cards` in place of those drafted. */
    const inRoomSeven = (cards: RunState["cards"]): RunState => {
      let state = makeRunState({ seed: FLOORED_SEVEN_SEED });
      while (!(state.phase.kind === "room" && state.phase.index === MAIN_ROOM_COUNT + 1)) {
        state = skipPhase(state);
      }
      return { ...state, cards };
    };

    it("ends the run: the room closes uncleared, into cooldown, with endless-crack", () => {
      const state = forceCrack(inRoomSeven([]));

      expect(state.rooms[MAIN_ROOM_COUNT]).toMatchObject({ index: 7, cleared: false });
      expect(state.phase).toEqual({ kind: "cooldown" });
      expect(state.endCause).toBe("endless-crack");
    });

    it("spends a held Second Wind first, then cracks out", () => {
      const state = forceCrack(inRoomSeven([{ id: "secondWind", consumed: false }]));

      expect(state.cards).toEqual([{ id: "secondWind", consumed: true }]);
      expect(state.rooms[MAIN_ROOM_COUNT]).toMatchObject({
        index: 7,
        cleared: false,
        shortfallSec: 2 * DEFAULT_CRACK_CONFIG.sustainedSec,
      });
      expect(state.endCause).toBe("endless-crack");
    });
  });

  it("leaves a Sprint unchanged: it has no crack floor to latch against", () => {
    const sprintFirst = makeRunState({ seed: seedWhere((s) => roomKindAt(s, 1) === "sprint") });
    const inSprint = rideRun(skipPhase(sprintFirst), 400, 2);

    expect(forceCrack(inSprint)).toBe(inSprint);
  });

  it("leaves a room unchanged when less time is left than the latch needs", () => {
    const inRoom = skipPhase(holdFirstRun());
    const late = rideRun(inRoom, FTP * 0.9, HOLD_SEC - DEFAULT_CRACK_CONFIG.sustainedSec + 1);

    expect(forceCrack(late)).toBe(late);
  });

  it("leaves the run unchanged outside a room: warmup, draft window, cooldown", () => {
    const warmup = holdFirstRun();
    const draft = inFirstDraft();
    const cooldown = makeRunState({ phase: { kind: "cooldown" } });

    expect(forceCrack(warmup)).toBe(warmup);
    expect(forceCrack(draft)).toBe(draft);
    expect(forceCrack(cooldown)).toBe(cooldown);
  });
});

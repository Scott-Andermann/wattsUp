import { DEFAULT_CRACK_CONFIG } from "@/game/crackDetector";
import { DRAFT_WINDOW_SEC, WARMUP_SEC } from "@/game/runFormat";
import { forceCrack, skipPhase } from "@/game/runDev";
import { runReducer } from "@/game/runReducer";
import { HOLD_SEC } from "@/game/runRooms";
import { makeRunState, rideRun } from "@/game/testing/helpers";
import type { RunState } from "@/utilities/types";

/** Seed 2 opens on a Hold. */
const holdFirst = () => makeRunState({ seed: 2 });

/** Room 1 cracked out at 0 W: the first draft window, before room 2, untouched. */
const inFirstDraft = (): RunState =>
  rideRun(holdFirst(), 0, WARMUP_SEC + DEFAULT_CRACK_CONFIG.sustainedSec);

describe("skipPhase", () => {
  it("rides the warmup out to the start of room 1", () => {
    const state = skipPhase(holdFirst());

    expect(state.phase).toMatchObject({ kind: "room", index: 1, elapsedSec: 0 });
    expect(state.elapsedSec).toBe(WARMUP_SEC);
  });

  it("clears a Hold room part-way through and opens the draft window", () => {
    const midRoom = rideRun(holdFirst(), 0, WARMUP_SEC + 10);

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

describe("forceCrack", () => {
  it("latches a main-run room, closing it uncleared, into the draft window", () => {
    const inRoom = skipPhase(holdFirst());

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

  it("leaves the run unchanged outside a room: warmup, draft window, cooldown", () => {
    const warmup = makeRunState();
    const draft = inFirstDraft();
    const cooldown = makeRunState({ phase: { kind: "cooldown" } });

    expect(forceCrack(warmup)).toBe(warmup);
    expect(forceCrack(draft)).toBe(draft);
    expect(forceCrack(cooldown)).toBe(cooldown);
  });
});

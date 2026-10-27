import { DEFAULT_CRACK_CONFIG } from "@/game/crackDetector";
import { WARMUP_SEC } from "@/game/runFormat";
import { forceCrack, skipPhase } from "@/game/runDev";
import { HOLD_SEC } from "@/game/runRooms";
import { makeRunState, rideRun } from "@/game/testing/helpers";

describe("skipPhase", () => {
  it("rides the warmup out to the start of room 1", () => {
    const state = skipPhase(makeRunState());

    expect(state.phase).toMatchObject({ kind: "room", index: 1, elapsedSec: 0 });
    expect(state.elapsedSec).toBe(WARMUP_SEC);
  });

  it("clears a Hold room part-way through and starts the next", () => {
    const midRoom = rideRun(makeRunState(), 0, WARMUP_SEC + 10);

    const state = skipPhase(midRoom);

    expect(state.rooms).toHaveLength(1);
    expect(state.rooms[0]).toMatchObject({ index: 1, cleared: true });
    expect(state.phase).toMatchObject({ kind: "room", index: 2, elapsedSec: 0 });
    expect(state.elapsedSec).toBe(WARMUP_SEC + HOLD_SEC);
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
  it("latches a main-run room, closing it uncleared, and starts the next", () => {
    const inRoom = skipPhase(makeRunState());

    const state = forceCrack(inRoom);

    expect(state.rooms).toHaveLength(1);
    expect(state.rooms[0]).toMatchObject({
      index: 1,
      cleared: false,
      shortfallSec: DEFAULT_CRACK_CONFIG.sustainedSec,
    });
    expect(state.phase).toMatchObject({ kind: "room", index: 2, elapsedSec: 0 });
    expect(state.elapsedSec).toBe(WARMUP_SEC + DEFAULT_CRACK_CONFIG.sustainedSec);
    expect(state.endCause).toBeNull();
  });

  it("leaves the run unchanged outside a room", () => {
    const warmup = makeRunState();
    const cooldown = makeRunState({ phase: { kind: "cooldown" } });

    expect(forceCrack(warmup)).toBe(warmup);
    expect(forceCrack(cooldown)).toBe(cooldown);
  });
});

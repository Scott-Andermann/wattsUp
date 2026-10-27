import { DEFAULT_CRACK_CONFIG } from "@/game/crackDetector";
import { offerCards } from "@/game/runCards";
import { DRAFT_WINDOW_SEC, MAIN_ROOM_COUNT, WARMUP_SEC } from "@/game/runFormat";
import { competentRunWatts, EASY_SPIN_PCT, simulateRun } from "@/game/runHarness";
import { HOLD_SEC } from "@/game/runRooms";
import { FTP, makeRunState, rideRun } from "@/game/testing/helpers";

describe("competentRunWatts", () => {
  it("rides a Hold room at the middle of its band", () => {
    const inRoom = rideRun(makeRunState(), 0, WARMUP_SEC);
    // FTP 250, band 88–94 %.
    expect(competentRunWatts(inRoom)).toBe(227.5);
  });

  it("spins easy outside a room", () => {
    expect(EASY_SPIN_PCT).toBe(0.55);
    expect(competentRunWatts(makeRunState())).toBe(137.5);
  });
});

describe("simulateRun", () => {
  it("takes a competent rider to the finish with all six rooms cleared", () => {
    const state = simulateRun({ seed: 1, ftp: FTP });

    expect(state.phase).toEqual({ kind: "cooldown" });
    expect(state.rooms).toHaveLength(MAIN_ROOM_COUNT);
    expect(state.rooms.every((r) => r.cleared)).toBe(true);
    expect(state.scoreAtFinish).toBe(1440);
    expect(state.score).toBe(MAIN_ROOM_COUNT * HOLD_SEC);
    expect(state.elapsedSec).toBe(
      WARMUP_SEC + MAIN_ROOM_COUNT * HOLD_SEC + (MAIN_ROOM_COUNT - 1) * DRAFT_WINDOW_SEC,
    );
  });

  it("takes a rider at 50 % FTP to the finish, though every room cracks", () => {
    // A seed whose untapped drafts never auto-pick a card that changes crack timing.
    let seed = 1;
    const changesCracks = (id: string) => id === "secondWind" || id === "glassLegs";
    while (
      Array.from({ length: MAIN_ROOM_COUNT - 1 }, (_, i) => offerCards(seed, i, false)[0]).some(
        changesCracks,
      )
    ) {
      seed++;
    }
    const state = simulateRun({ seed, ftp: FTP, watts: (s) => s.ftp * 0.5 });

    expect(state.phase).toEqual({ kind: "cooldown" });
    expect(state.rooms).toHaveLength(MAIN_ROOM_COUNT);
    expect(state.rooms.every((r) => !r.cleared)).toBe(true);
    expect(state.rooms.every((r) => r.shortfallSec === DEFAULT_CRACK_CONFIG.sustainedSec)).toBe(
      true,
    );
    expect(state.scoreAtFinish).toBe(0);
    expect(state.endCause).toBeNull();
    expect(state.status).toBe("running");
  });

  it("rides whatever watts it is given", () => {
    const state = simulateRun({ seed: 1, ftp: FTP, watts: () => 0 });

    expect(state.scoreAtFinish).toBe(0);
  });
});

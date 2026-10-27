import { DEFAULT_CRACK_CONFIG } from "@/game/crackDetector";
import { offerCards } from "@/game/runCards";
import { DRAFT_WINDOW_SEC, MAIN_ROOM_COUNT, WARMUP_SEC } from "@/game/runFormat";
import { competentRunWatts, EASY_SPIN_PCT, simulateRun } from "@/game/runHarness";
import { CLIMB_PAR_PCT, CLIMB_SEC, climbParSpeedMps, HOLD_SEC } from "@/game/runRooms";
import { FTP, MASS_KG, makeRunState, rideRun } from "@/game/testing/helpers";

describe("competentRunWatts", () => {
  it("rides a Hold room at the middle of its band", () => {
    // Seed 2 opens on a Hold.
    const inRoom = rideRun(makeRunState({ seed: 2 }), 0, WARMUP_SEC);
    expect(inRoom.phase).toMatchObject({ kind: "room", roomKind: "hold" });
    // FTP 250, band 88–94 %.
    expect(competentRunWatts(inRoom)).toBe(227.5);
  });

  it("rides a Climb at par", () => {
    const inClimb = makeRunState({
      phase: {
        kind: "room",
        index: 1,
        roomKind: "climb",
        elapsedSec: 0,
        basePoints: 0,
        speedMps: climbParSpeedMps({ ftp: FTP, massKg: MASS_KG }),
        shortfallSec: 0,
        shortfallTotalSec: 0,
      },
    });
    // FTP 250 at 90 %.
    expect(competentRunWatts(inClimb)).toBe(225);
    expect(competentRunWatts(inClimb)).toBe(FTP * CLIMB_PAR_PCT);
  });

  it("spins easy outside a room", () => {
    expect(EASY_SPIN_PCT).toBe(0.55);
    expect(competentRunWatts(makeRunState())).toBe(137.5);
  });
});

describe("simulateRun", () => {
  it("takes a competent rider to the finish with all six rooms cleared", () => {
    const state = simulateRun({ seed: 1, ftp: FTP, massKg: MASS_KG });

    expect(state.phase).toEqual({ kind: "cooldown" });
    expect(state.rooms).toHaveLength(MAIN_ROOM_COUNT);
    expect(state.rooms.every((r) => r.cleared)).toBe(true);
    expect(state.scoreAtFinish).toBe(1440);
    expect(state.score).toBe(MAIN_ROOM_COUNT * HOLD_SEC);
    expect(state.elapsedSec).toBe(
      WARMUP_SEC + MAIN_ROOM_COUNT * HOLD_SEC + (MAIN_ROOM_COUNT - 1) * DRAFT_WINDOW_SEC,
    );
  });

  it("climbs at par, so every Climb pays CLIMB_SEC like a Hold ridden in band", () => {
    const state = simulateRun({ seed: 1, ftp: FTP, massKg: MASS_KG });
    const climbs = state.rooms.filter((r) => r.kind === "climb");

    expect(climbs).toHaveLength(3);
    expect(climbs.map((r) => r.score)).toEqual([CLIMB_SEC, CLIMB_SEC, CLIMB_SEC]);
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
    const state = simulateRun({ seed, ftp: FTP, massKg: MASS_KG, watts: (s) => s.ftp * 0.5 });

    expect(state.phase).toEqual({ kind: "cooldown" });
    expect(state.rooms).toHaveLength(MAIN_ROOM_COUNT);
    expect(state.rooms.every((r) => !r.cleared)).toBe(true);
    expect(state.rooms.every((r) => r.shortfallSec === DEFAULT_CRACK_CONFIG.sustainedSec)).toBe(
      true,
    );
    // Holds pay nothing out of band; a Climb pays its fading speed until the crack.
    expect(state.rooms.filter((r) => r.kind === "hold").map((r) => r.score)).toEqual([0, 0, 0]);
    expect(state.scoreAtFinish).toBe(state.rooms.reduce((a, r) => a + r.score, 0));
    expect(state.endCause).toBeNull();
    expect(state.status).toBe("running");
  });

  it("rides whatever watts it is given", () => {
    const state = simulateRun({ seed: 1, ftp: FTP, massKg: MASS_KG, watts: () => 0 });

    // Nothing in a Hold; in a Climb only the coast from par to a stall.
    expect(state.rooms.map((r) => r.score)).toEqual([3, 0, 3, 0, 3, 0]);
  });
});

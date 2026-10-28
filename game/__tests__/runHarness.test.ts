import { DEFAULT_CRACK_CONFIG } from "@/game/crackDetector";
import { offerCards } from "@/game/runCards";
import {
  DRAFT_WINDOW_SEC,
  MAIN_ROOM_COUNT,
  roomBlock,
  roomKindAt,
  WARMUP_SEC,
} from "@/game/runFormat";
import {
  competentRunWatts,
  EASY_SPIN_PCT,
  simulateRun,
  SPRINT_FTP_MULT,
} from "@/game/runHarness";
import {
  CLIMB_PAR_PCT,
  CLIMB_SEC,
  climbParSpeedMps,
  ERG_SETTLE_SEC,
  GRIND_PCT,
  GRIND_SEC,
  HOLD_SEC,
} from "@/game/runRooms";
import {
  drawsRooms,
  FTP,
  MASS_KG,
  makeRunState,
  rideRun,
  seedWhere,
} from "@/game/testing/helpers";
import type { RunCardId } from "@/utilities/types";

describe("competentRunWatts", () => {
  it("rides a Hold room at the middle of its band", () => {
    const holdFirst = seedWhere((s) => roomKindAt(s, 1) === "hold");
    const inRoom = rideRun(makeRunState({ seed: holdFirst }), 0, WARMUP_SEC);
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
        recent: [],
      },
    });
    // FTP 250 at 90 %.
    expect(competentRunWatts(inClimb)).toBe(225);
    expect(competentRunWatts(inClimb)).toBe(FTP * CLIMB_PAR_PCT);
  });

  it("sprints at twice FTP", () => {
    const inSprint = makeRunState({
      phase: {
        kind: "room",
        index: 1,
        roomKind: "sprint",
        elapsedSec: 0,
        basePoints: 0,
        speedMps: 0,
        shortfallSec: 0,
        shortfallTotalSec: 0,
        recent: [],
      },
    });
    expect(SPRINT_FTP_MULT).toBe(2);
    expect(competentRunWatts(inSprint)).toBe(500);
  });

  it("holds a Grind's ERG target", () => {
    const inGrind = makeRunState({
      phase: {
        kind: "room",
        index: 1,
        roomKind: "grind",
        elapsedSec: 0,
        basePoints: 0,
        speedMps: 0,
        shortfallSec: 0,
        shortfallTotalSec: 0,
        recent: [],
      },
    });
    // FTP 250 at 100 %.
    expect(competentRunWatts(inGrind)).toBe(250);
    expect(competentRunWatts(inGrind)).toBe(FTP * GRIND_PCT);
  });

  it("spins easy outside a room", () => {
    expect(EASY_SPIN_PCT).toBe(0.55);
    expect(competentRunWatts(makeRunState())).toBe(137.5);
  });
});

describe("simulateRun", () => {
  /** Cards with no rule yet, so they change neither a score nor a crack. */
  const INERT: readonly RunCardId[] = ["tailwind", "deepBreath", "allIn"];
  /** Untapped drafts only ever auto-pick an inert card. */
  const plainPicks = (seed: number) =>
    Array.from({ length: MAIN_ROOM_COUNT - 1 }, (_, i) => offerCards(seed, i, false)[0]).every(
      (id) => INERT.includes(id),
    );
  /** Climb, Hold, alternating, with plain picks. */
  const PLAIN_SEED = seedWhere(
    (s) => drawsRooms(s, ["climb", "hold", "climb", "hold", "climb", "hold"]) && plainPicks(s),
  );

  it("takes a competent rider to the finish with all six rooms cleared", () => {
    const state = simulateRun({ seed: PLAIN_SEED, ftp: FTP, massKg: MASS_KG });

    expect(state.phase).toEqual({ kind: "cooldown" });
    expect(state.rooms).toHaveLength(MAIN_ROOM_COUNT);
    expect(state.rooms.every((r) => r.cleared)).toBe(true);
    expect(state.scoreAtFinish).toBe(1440);
    expect(state.score).toBe(MAIN_ROOM_COUNT * HOLD_SEC);
    expect(state.elapsedSec).toBe(
      WARMUP_SEC + MAIN_ROOM_COUNT * HOLD_SEC + (MAIN_ROOM_COUNT - 1) * DRAFT_WINDOW_SEC,
    );
  });

  it("sprints at twice FTP, so every Sprint clears and pays 200", () => {
    const seed = seedWhere((s) => roomBlock(s, 0).includes("sprint") && plainPicks(s));
    const state = simulateRun({ seed, ftp: FTP, massKg: MASS_KG });
    const sprints = state.rooms.filter((r) => r.kind === "sprint");

    expect(sprints.length).toBeGreaterThan(0);
    // 100 × 500 / 250.
    expect(sprints.every((r) => r.cleared && r.score === 200)).toBe(true);
    expect(state.rooms.every((r) => r.cleared)).toBe(true);
  });

  it("holds every Grind's ERG target to the end, scoring each second after the settle", () => {
    const seed = seedWhere((s) => roomBlock(s, 0).includes("grind") && plainPicks(s));
    const state = simulateRun({ seed, ftp: FTP, massKg: MASS_KG });
    const grinds = state.rooms.filter((r) => r.kind === "grind");

    expect(grinds.length).toBeGreaterThan(0);
    // 180 s less the 3 s settle.
    expect(grinds.every((r) => r.cleared && r.score === 177 && r.shortfallSec === 0)).toBe(true);
    expect(GRIND_SEC - ERG_SETTLE_SEC).toBe(177);
    expect(state.rooms.every((r) => r.cleared)).toBe(true);
  });

  it("climbs at par, so every Climb pays CLIMB_SEC like a Hold ridden in band", () => {
    const state = simulateRun({ seed: PLAIN_SEED, ftp: FTP, massKg: MASS_KG });
    const climbs = state.rooms.filter((r) => r.kind === "climb");

    expect(climbs).toHaveLength(3);
    expect(climbs.map((r) => r.score)).toEqual([CLIMB_SEC, CLIMB_SEC, CLIMB_SEC]);
  });

  it("takes a rider at 50 % FTP to the finish, though every room cracks", () => {
    const state = simulateRun({
      seed: PLAIN_SEED,
      ftp: FTP,
      massKg: MASS_KG,
      watts: (s) => s.ftp * 0.5,
    });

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
    const state = simulateRun({ seed: PLAIN_SEED, ftp: FTP, massKg: MASS_KG, watts: () => 0 });

    // Nothing in a Hold; in a Climb only the coast from par to a stall.
    expect(state.rooms.map((r) => r.score)).toEqual([3, 0, 3, 0, 3, 0]);
  });
});

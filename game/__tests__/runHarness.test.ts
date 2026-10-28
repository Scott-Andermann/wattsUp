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
  RAMP_CAP_PCT,
  RAMP_POINTS_PER_STEP,
  roomDurationSec,
  SPRINT_SEC,
} from "@/game/runRooms";
import {
  drawsRooms,
  FTP,
  MASS_KG,
  makeRunState,
  rideRun,
  seedWhere,
} from "@/game/testing/helpers";
import type { RunPhase } from "@/utilities/types";

/** The Ramp, room MAIN_ROOM_COUNT, `elapsedSec` in. */
const rampPhase = (elapsedSec: number): Extract<RunPhase, { kind: "room" }> => ({
  kind: "room",
  index: MAIN_ROOM_COUNT,
  roomKind: "ramp",
  elapsedSec,
  basePoints: 0,
  speedMps: 0,
  shortfallSec: 0,
  shortfallTotalSec: 0,
  recent: [],
});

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

  it("holds the Ramp's ERG target, step by step", () => {
    expect(competentRunWatts(makeRunState({ phase: rampPhase(0) }))).toBe(225);
    expect(competentRunWatts(makeRunState({ phase: rampPhase(30) }))).toBe(237.5);
    expect(competentRunWatts(makeRunState({ phase: rampPhase(200) }))).toBe(
      FTP * RAMP_CAP_PCT,
    );
  });
});

describe("simulateRun", () => {
  /** Untapped drafts never auto-pick a card that changes a score or a crack. */
  const plainPicks = (seed: number) =>
    !Array.from({ length: MAIN_ROOM_COUNT - 1 }, (_, i) => offerCards(seed, i, false)[0]).some(
      (id) => id === "metronome" || id === "secondWind" || id === "glassLegs",
    );
  const ROOMS = ["hold", "climb", "sprint", "grind", "hold", "ramp"] as const;
  /** A Hold twice, every other kind once, then the Ramp, with plain picks. */
  const PLAIN_SEED = seedWhere((s) => drawsRooms(s, [...ROOMS]) && plainPicks(s));

  it("takes a competent rider to the finish, every room cleared, in about 30 minutes", () => {
    const state = simulateRun({ seed: PLAIN_SEED, ftp: FTP, massKg: MASS_KG });

    expect(state.phase).toEqual({ kind: "cooldown" });
    expect(state.rooms.map((r) => r.kind)).toEqual(ROOMS);
    expect(state.rooms.every((r) => r.cleared)).toBe(true);
    // Hold 240, Climb 240, Sprint 200, Grind 177, Hold 240, Ramp 210.
    expect(state.scoreAtFinish).toBe(1307);
    // 180 warmup + 1130 of rooms + 5 × 90 of drafts: 29:20.
    expect(state.elapsedSec).toBe(1760);
    expect(state.elapsedSec).toBe(
      WARMUP_SEC +
        ROOMS.reduce((sum, kind) => sum + roomDurationSec(kind), 0) +
        (MAIN_ROOM_COUNT - 1) * DRAFT_WINDOW_SEC,
    );
  });

  it("finishes every main run, all rooms cleared, in 27 to 31 minutes, over 50 seeds", () => {
    for (let seed = 1; seed <= 50; seed++) {
      const state = simulateRun({ seed, ftp: FTP, massKg: MASS_KG });
      expect(state.phase).toEqual({ kind: "cooldown" });
      expect(state.rooms).toHaveLength(MAIN_ROOM_COUNT);
      expect(state.rooms.every((r) => r.cleared)).toBe(true);
      expect(state.scoreAtFinish).not.toBeNull();
      expect(state.elapsedSec).toBeGreaterThanOrEqual(27 * 60);
      expect(state.elapsedSec).toBeLessThanOrEqual(31 * 60);
    }
  });

  it("survives every Ramp step, paying RAMP_POINTS_PER_STEP for each of the seven", () => {
    const state = simulateRun({ seed: PLAIN_SEED, ftp: FTP, massKg: MASS_KG });
    const ramp = state.rooms[MAIN_ROOM_COUNT - 1];

    expect(ramp).toMatchObject({ kind: "ramp", cleared: true, score: 210, shortfallSec: 0 });
    expect(ramp.score).toBe(7 * RAMP_POINTS_PER_STEP);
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
    const seed = seedWhere(
      (s) => roomBlock(s, 0).filter((k) => k === "climb").length === 2 && plainPicks(s),
    );
    const state = simulateRun({ seed, ftp: FTP, massKg: MASS_KG });
    const climbs = state.rooms.filter((r) => r.kind === "climb");

    expect(climbs.map((r) => r.score)).toEqual([CLIMB_SEC, CLIMB_SEC]);
    expect(HOLD_SEC).toBe(CLIMB_SEC);
  });

  it("takes a rider at 50 % FTP to the finish, though every room but the Sprint cracks", () => {
    const state = simulateRun({
      seed: PLAIN_SEED,
      ftp: FTP,
      massKg: MASS_KG,
      watts: (s) => s.ftp * 0.5,
    });
    const [hold1, climb, sprint, grind, hold2, ramp] = state.rooms;

    expect(state.phase).toEqual({ kind: "cooldown" });
    expect(state.rooms).toHaveLength(MAIN_ROOM_COUNT);
    for (const room of [hold1, climb, grind, hold2, ramp]) {
      expect(room.cleared).toBe(false);
      expect(room.shortfallSec).toBe(DEFAULT_CRACK_CONFIG.sustainedSec);
    }
    // A Sprint has no crack floor: it rides out its SPRINT_SEC and scores 100 × 125 / 250.
    expect(SPRINT_SEC).toBe(20);
    expect(sprint).toMatchObject({ cleared: true, score: 50 });
    // Holds pay nothing out of band; the Ramp latches 30 s after its settle, one step in.
    expect([hold1.score, hold2.score]).toEqual([0, 0]);
    expect(ramp.score).toBe(RAMP_POINTS_PER_STEP);
    expect(state.scoreAtFinish).toBe(state.rooms.reduce((a, r) => a + r.score, 0));
    expect(state.endCause).toBeNull();
    expect(state.status).toBe("running");
  });

  it("rides whatever watts it is given", () => {
    const state = simulateRun({ seed: PLAIN_SEED, ftp: FTP, massKg: MASS_KG, watts: () => 0 });

    // Nothing in a Hold or Sprint; in a Climb only the coast from par to a stall.
    // The ERG rooms latch 30 s after their settle: the Grind pays those 30 s,
    // the Ramp the one step they complete.
    expect(state.rooms.map((r) => r.score)).toEqual([0, 3, 0, 30, 0, 30]);
  });
});

import { DEFAULT_CRACK_CONFIG } from "@/game/crackDetector";
import { DEFAULT_REGEN_FACTOR, defaultBudgetConfig } from "@/game/effortBudget";
import { DEEP_BREATH_SEC, isOneShot, offerCards } from "@/game/runCards";
import {
  COOLDOWN_GRADE_PCT,
  DRAFT_GRADE_PCT,
  DRAFT_SKIP_LEAD_SEC,
  DRAFT_WINDOW_SEC,
  MAIN_ROOM_COUNT,
  roomBlock,
  roomKindAt,
  WARMUP_GRADE_PCT,
  WARMUP_SEC,
} from "@/game/runFormat";
import { competentRunWatts } from "@/game/runHarness";
import {
  CLIMB_GRADE_PCT,
  CLIMB_PAR_PCT,
  CLIMB_SEC,
  climbParSpeedMps,
  ERG_SETTLE_SEC,
  GRIND_SEC,
  HOLD_BAND_PCT,
  HOLD_GRADE_PCT,
  HOLD_SEC,
  RAMP_STEP_SEC,
  roomCommand,
  roomDurationSec,
  SPRINT_GRADE_PCT,
  SPRINT_PEAK_WINDOW_SEC,
  SPRINT_SEC,
} from "@/game/runRooms";
import {
  finishBannerScore,
  initRunState,
  liveRoomMult,
  phaseRemainingSec,
  roomContext,
  runReducer,
  trainerCommand,
} from "@/game/runReducer";
import {
  drawsRooms,
  FTP,
  MASS_KG,
  makeRunState,
  rideRun,
  seedWhere,
} from "@/game/testing/helpers";
import type { RunCardId, RunRoomResult, RunState } from "@/utilities/types";

/** Inside the Hold band at FTP 250: 220–235 W. */
const IN_BAND = 230;
/** Below the Hold band at FTP 250. */
const BELOW_BAND = 200;

/**
 * Cards that change a Hold's score, ridden in band: Steady counts, since 200 W
 * is under the band but over the crack floor, so these Holds have no shortfall.
 */
const HOLD_SCORERS: readonly RunCardId[] = ["metronome", "glassLegs", "snowball", "steady", "pyro"];

/**
 * Draws Hold, Climb, Hold, Sprint, Grind, then the Ramp, and offers Metronome
 * before room 3. Left untapped, the window before room 2 takes a card that
 * changes no score, and no window takes a one-shot or a Second Wind (which
 * would filter later offers). The window before room 3 also offers a card that
 * leaves a Hold's score alone.
 */
const SEED = seedWhere(
  (s) =>
    drawsRooms(s, ["hold", "climb", "hold", "sprint", "grind", "ramp"]) &&
    offerCards(s, 1, false).includes("metronome") &&
    offerCards(s, 1, false).some((id) => !HOLD_SCORERS.includes(id) && !isOneShot(id)) &&
    !HOLD_SCORERS.includes(offerCards(s, 0, false)[0]) &&
    [0, 1, 2, 3, 4].every((draft) => {
      const untapped = offerCards(s, draft, false)[0];
      return !isOneShot(untapped) && untapped !== "secondWind";
    }),
);
/** Opens on a Climb, a 240 s room like SEED's Hold. */
const CLIMB_FIRST_SEED = seedWhere((s) => roomKindAt(s, 1) === "climb");
const ctx = { ftp: FTP, massKg: MASS_KG, intensity: 1, tailwind: false, allIn: false };
const par = climbParSpeedMps(ctx);

/** A fresh run on SEED. */
const freshRun = () => makeRunState({ seed: SEED });

/** A state at the first second of room 1, a Hold. */
function atRoomStart(): RunState {
  return rideRun(freshRun(), 0, WARMUP_SEC);
}

/** Every room of the main run ridden in full, with a draft window between each. */
const MAIN_RUN_SEC =
  Array.from({ length: MAIN_ROOM_COUNT }, (_, i) => roomDurationSec(roomKindAt(SEED, i + 1))).reduce(
    (a, b) => a + b,
    0,
  ) +
  (MAIN_ROOM_COUNT - 1) * DRAFT_WINDOW_SEC;

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/**
 * Folds `seconds` one-second ticks of the harness's competent rider, who
 * clears every room, the Ramp's top steps included, where no one constant
 * wattage can.
 */
function rideClean(state: RunState, seconds: number): RunState {
  let next = state;
  for (let i = 0; i < seconds; i++) {
    next = runReducer(next, { type: "tick", watts: competentRunWatts(next), dtSec: 1 });
  }
  return next;
}

/** A state at the first second of the draft window after room 1. */
function atFirstDraft(): RunState {
  return rideRun(atRoomStart(), IN_BAND, HOLD_SEC);
}

it("rides a seed that opens Hold, Climb, Hold and closes on the Ramp", () => {
  expect(Array.from({ length: MAIN_ROOM_COUNT }, (_, i) => roomKindAt(SEED, i + 1))).toEqual([
    "hold",
    "climb",
    "hold",
    "sprint",
    "grind",
    "ramp",
  ]);
});

describe("run format constants", () => {
  it("pins the warmup and cooldown", () => {
    expect(WARMUP_SEC).toBe(180);
    expect(WARMUP_GRADE_PCT).toBe(0);
    expect(COOLDOWN_GRADE_PCT).toBe(0);
  });

  it("pins the main run at six rooms", () => {
    expect(MAIN_ROOM_COUNT).toBe(6);
  });

  it("pins the draft window at 90 s of flat road", () => {
    expect(DRAFT_WINDOW_SEC).toBe(90);
    expect(DRAFT_GRADE_PCT).toBe(0);
  });
});

describe("initRunState", () => {
  it("starts running in a fresh warmup with no score", () => {
    const state = initRunState({ seed: 7, ftp: FTP, massKg: MASS_KG });
    expect(state).toEqual({
      seed: 7,
      ftp: FTP,
      massKg: MASS_KG,
      status: "running",
      paused: false,
      phase: { kind: "warmup", elapsedSec: 0 },
      elapsedSec: 0,
      pausedSec: 0,
      cards: [],
      pending: { tailwind: false, allIn: false, deepBreath: false },
      rooms: [],
      score: 0,
      scoreAtFinish: null,
      endCause: null,
      effort: { burnedJ: 0, peakBurnedJ: 0 },
    });
  });

  it("holds starting cards, duplicates kept, and drops any Second Wind beyond the first", () => {
    const state = initRunState({
      seed: 7,
      ftp: FTP,
      massKg: MASS_KG,
      startingCards: ["metronome", "secondWind", "metronome", "secondWind"],
    });

    expect(state.cards).toEqual([
      { id: "metronome", consumed: false },
      { id: "secondWind", consumed: false },
      { id: "metronome", consumed: false },
    ]);
  });

  it("sets starting one-shots pending, as a drafted one-shot is, for the first room and window", () => {
    const state = initRunState({
      seed: 7,
      ftp: FTP,
      massKg: MASS_KG,
      startingCards: ["tailwind", "deepBreath", "allIn"],
    });

    expect(state.cards).toEqual([]);
    expect(state.pending).toEqual({ tailwind: true, allIn: true, deepBreath: true });
  });
});

describe("burn", () => {
  /** 50 W over FTP 250. */
  const OVER = FTP + 50;

  it("does not accrue in the warmup, however hard it is ridden", () => {
    const state = rideRun(freshRun(), OVER, WARMUP_SEC - 1);
    expect(state.effort).toEqual({ burnedJ: 0, peakBurnedJ: 0 });
  });

  it("accrues in a room off FTP: 50 W over for 10 s is 500 J", () => {
    expect(defaultBudgetConfig(FTP).thresholdWatts).toBe(FTP);
    const state = rideRun(atRoomStart(), OVER, 10);
    expect(state.effort).toEqual({ burnedJ: 500, peakBurnedJ: 500 });
  });

  it("claws back below FTP but keeps the peak", () => {
    const dug = rideRun(atRoomStart(), OVER, 10);
    const eased = rideRun(dug, FTP - 100, 10);
    expect(eased.effort).toEqual({ burnedJ: 500 - 100 * 10 * DEFAULT_REGEN_FACTOR, peakBurnedJ: 500 });
  });

  it("accrues in a draft window and in the cooldown", () => {
    const drafting = rideRun(atFirstDraft(), OVER, 10);
    expect(drafting.phase.kind).toBe("draft");
    expect(drafting.effort.peakBurnedJ).toBe(500);

    const cooling = rideRun(runReducer(atRoomStart(), { type: "end" }), OVER, 10);
    expect(cooling.phase.kind).toBe("cooldown");
    expect(cooling.effort.peakBurnedJ).toBe(500);
  });

  it("splits a tick that straddles the warmup's end, burning only the room's part", () => {
    const state = runReducer(
      makeRunState({ seed: SEED, phase: { kind: "warmup", elapsedSec: WARMUP_SEC - 0.5 } }),
      { type: "tick", watts: OVER, dtSec: 1 },
    );
    expect(state.effort.burnedJ).toBe(25);
  });

  it("does not accrue while paused", () => {
    const paused = runReducer(atRoomStart(), { type: "pause" });
    expect(rideRun(paused, OVER, 10).effort).toEqual({ burnedJ: 0, peakBurnedJ: 0 });
  });
});

describe("score cards in the fold", () => {
  const holding = (...ids: RunCardId[]): RunState => ({
    ...atRoomStart(),
    cards: ids.map((id) => ({ id, consumed: false })),
  });
  const result = (index: number, cleared: boolean): RunRoomResult => ({
    index,
    kind: "hold",
    intensity: 1,
    basePoints: 0,
    score: 0,
    cleared,
    shortfallSec: 0,
  });

  it("Pyro counts the run's peak burn in matches: 3 matches take a full Hold from 240 to 600", () => {
    const joules = defaultBudgetConfig(FTP).joulesPerMatch;
    const start = { ...holding("pyro"), effort: { burnedJ: 0, peakBurnedJ: 3 * joules + joules / 2 } };
    const state = rideRun(start, IN_BAND, HOLD_SEC);
    expect(state.rooms[0]).toMatchObject({ basePoints: 240, score: 600 });
  });

  it("Snowball counts only the rooms cleared before this one", () => {
    const start = { ...holding("snowball"), rooms: [result(1, true), result(2, false), result(3, true)] };
    const state = rideRun(start, IN_BAND, HOLD_SEC);
    expect(state.rooms[3]).toMatchObject({ basePoints: 240, score: 360 });
  });

  it("Steady pays on a clean room and not on one with any shortfall seconds", () => {
    const clean = rideRun(holding("steady"), IN_BAND, HOLD_SEC);
    expect(clean.rooms[0]).toMatchObject({ basePoints: 240, score: 360 });

    const dipped = rideRun(rideRun(holding("steady"), 0, 1), IN_BAND, HOLD_SEC - 1);
    expect(dipped.rooms[0]).toMatchObject({ basePoints: 239, score: 239, shortfallSec: 1 });
  });

  it("picking a card already owned adds a second copy, and both apply", () => {
    const seed = seedWhere(
      (s) =>
        roomKindAt(s, 1) === "climb" &&
        roomKindAt(s, 2) === "hold" &&
        offerCards(s, 0, false).includes("metronome"),
    );
    const start = {
      ...rideRun(makeRunState({ seed }), IN_BAND, WARMUP_SEC + CLIMB_SEC),
      cards: [{ id: "metronome" as const, consumed: false }],
    };
    const picked = runReducer(runReducer(start, { type: "pick", card: "metronome" }), { type: "ready" });
    expect(picked.cards.map((c) => c.id)).toEqual(["metronome", "metronome"]);

    const left = phaseRemainingSec(picked)!;
    const state = rideRun(picked, IN_BAND, left + HOLD_SEC);
    expect(state.rooms[1]).toMatchObject({ kind: "hold", basePoints: 240, score: 1200 });
  });
});

describe("liveRoomMult", () => {
  it("is null outside a room", () => {
    expect(liveRoomMult(freshRun())).toBeNull();
    expect(liveRoomMult(atFirstDraft())).toBeNull();
  });

  it("is the mult the room would bank at now: Steady holds until the first shortfall second", () => {
    const start = { ...atRoomStart(), cards: [{ id: "steady" as const, consumed: false }] };
    expect(liveRoomMult(rideRun(start, IN_BAND, 10))).toBe(1.5);
    expect(liveRoomMult(rideRun(start, 0, 1))).toBe(1);
  });
});

describe("warmup", () => {
  it("gives way to the Hold room after exactly WARMUP_SEC", () => {
    const almost = rideRun(freshRun(), IN_BAND, WARMUP_SEC - 1);
    expect(almost.phase).toEqual({ kind: "warmup", elapsedSec: WARMUP_SEC - 1 });

    const done = rideRun(almost, IN_BAND, 1);
    expect(done.phase).toEqual({
      kind: "room",
      index: 1,
      roomKind: "hold",
      elapsedSec: 0,
      basePoints: 0,
      speedMps: 0,
      parSpeedMps: 0,
      shortfallSec: 0,
      shortfallTotalSec: 0,
      recent: [],
      tailwind: false,
      allIn: false,
    });
    expect(done.elapsedSec).toBe(WARMUP_SEC);
  });

  it("earns nothing, even ridden inside the band", () => {
    const state = rideRun(freshRun(), IN_BAND, WARMUP_SEC);
    expect(state.score).toBe(0);
    expect(state.phase.kind === "room" && state.phase.basePoints).toBe(0);
  });

  it("carries a tick that straddles the boundary into the room", () => {
    const state = runReducer(
      makeRunState({ seed: SEED, phase: { kind: "warmup", elapsedSec: WARMUP_SEC - 0.5 } }),
      { type: "tick", watts: IN_BAND, dtSec: 1 },
    );
    expect(state.phase).toEqual({
      kind: "room",
      index: 1,
      roomKind: "hold",
      elapsedSec: 0.5,
      basePoints: 0.5,
      speedMps: 0,
      parSpeedMps: 0,
      shortfallSec: 0,
      shortfallTotalSec: 0,
      recent: [],
      tailwind: false,
      allIn: false,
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

  it("closes as cleared once it reaches its duration, and a draft window opens", () => {
    const state = rideRun(atRoomStart(), IN_BAND, HOLD_SEC);
    expect(state.rooms).toEqual([
      {
        index: 1,
        kind: "hold",
        intensity: 1,
        basePoints: HOLD_SEC,
        score: HOLD_SEC,
        cleared: true,
        shortfallSec: 0,
      },
    ]);
    expect(state.phase).toEqual({
      kind: "draft",
      nextIndex: 2,
      offer: offerCards(SEED, 0, false),
      picked: null,
      locked: false,
      remainingSec: DRAFT_WINDOW_SEC,
    });
    expect(state.status).toBe("running");
  });

  it("carries a tick that straddles the room's end into the draft window", () => {
    const nearEnd = rideRun(atRoomStart(), IN_BAND, HOLD_SEC - 1);
    const state = runReducer(nearEnd, { type: "tick", watts: IN_BAND, dtSec: 1.5 });
    expect(state.phase).toMatchObject({ kind: "draft", remainingSec: DRAFT_WINDOW_SEC - 0.5 });
    expect(state.score).toBe(HOLD_SEC);
  });

  it("does not credit the room with the part of a tick that runs past its end", () => {
    const nearEnd = rideRun(atRoomStart(), BELOW_BAND, HOLD_SEC - 1);
    const state = runReducer(nearEnd, { type: "tick", watts: IN_BAND, dtSec: 3 });
    expect(state.rooms[0].basePoints).toBe(1);
    expect(state.elapsedSec).toBe(WARMUP_SEC + HOLD_SEC + 2);
  });

  it("scores with the drafted cards: Metronome takes a full Hold from 240 to 720", () => {
    const start = { ...atRoomStart(), cards: [{ id: "metronome" as const, consumed: false }] };
    const state = rideRun(start, IN_BAND, HOLD_SEC);
    expect(state.rooms[0]).toMatchObject({ basePoints: 240, score: 720 });
    expect(state.score).toBe(720);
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

describe("Climb room", () => {
  const PAR_WATTS = FTP * CLIMB_PAR_PCT;

  /** The first second of a Climb as room 1, opening at par. */
  function atClimbStart(): RunState {
    return makeRunState({
      phase: {
        kind: "room",
        index: 1,
        roomKind: "climb",
        elapsedSec: 0,
        basePoints: 0,
        speedMps: par,
        parSpeedMps: par,
        shortfallSec: 0,
        shortfallTotalSec: 0,
        recent: [],
        tailwind: false,
        allIn: false,
      },
    });
  }

  it("holds the climb grade", () => {
    expect(trainerCommand(atClimbStart())).toEqual({ mode: "sim", gradePct: CLIMB_GRADE_PCT });
  });

  it("ridden at par watts throughout scores CLIMB_SEC", () => {
    const state = rideRun(atClimbStart(), PAR_WATTS, CLIMB_SEC);
    expect(state.rooms[0]).toMatchObject({ index: 1, kind: "climb", score: 240, cleared: true });
    expect(state.rooms[0].score).toBe(CLIMB_SEC);
  });

  it("is untouched by Metronome", () => {
    const start = { ...atClimbStart(), cards: [{ id: "metronome" as const, consumed: false }] };
    const state = rideRun(start, PAR_WATTS, CLIMB_SEC);
    expect(state.rooms[0]).toMatchObject({ kind: "climb", score: CLIMB_SEC });
  });

  it("pays more for going faster than par", () => {
    const state = rideRun(atClimbStart(), FTP * 1.2, CLIMB_SEC);
    expect(state.rooms[0].score).toBeGreaterThan(CLIMB_SEC);
  });

  it("pays speed over the par the room fixed when it opened", () => {
    const start = atClimbStart();
    if (start.phase.kind !== "room") throw new Error("expected a room");
    const halfPar = { ...start, phase: { ...start.phase, parSpeedMps: par / 2 } };

    const state = rideRun(halfPar, PAR_WATTS, 1);

    if (state.phase.kind !== "room") throw new Error("expected a room");
    expect(state.phase.parSpeedMps).toBe(par / 2);
    expect(state.phase.basePoints).toBeCloseTo(2, 6);
  });

  it("carries virtual speed through the room off the rider's watts", () => {
    const state = rideRun(atClimbStart(), 0, 5);
    if (state.phase.kind !== "room") throw new Error("expected a room");
    expect(state.phase.speedMps).toBeLessThan(par);
    expect(state.phase.basePoints).toBeLessThan(5);
  });

  it("cracks 10 % under CLIMB_FLOOR_PCT of FTP, not above it", () => {
    // Floor 212.5 W at FTP 250; shortfall starts under 191.25 W.
    const held = rideRun(atClimbStart(), 195, DEFAULT_CRACK_CONFIG.sustainedSec);
    expect(held.phase).toMatchObject({ kind: "room", index: 1, shortfallSec: 0 });

    const cracked = rideRun(atClimbStart(), 190, DEFAULT_CRACK_CONFIG.sustainedSec);
    expect(cracked.rooms[0]).toMatchObject({ index: 1, kind: "climb", cleared: false });
  });
});

describe("Sprint room", () => {
  /** The first second of a Sprint as room 1. */
  function atSprintStart(): RunState {
    return makeRunState({
      phase: {
        kind: "room",
        index: 1,
        roomKind: "sprint",
        elapsedSec: 0,
        basePoints: 0,
        speedMps: 0,
        parSpeedMps: 0,
        shortfallSec: 0,
        shortfallTotalSec: 0,
        recent: [],
        tailwind: false,
        allIn: false,
      },
    });
  }

  it("holds the sprint grade for SPRINT_SEC", () => {
    expect(trainerCommand(atSprintStart())).toEqual({ mode: "sim", gradePct: SPRINT_GRADE_PCT });
    expect(phaseRemainingSec(atSprintStart())).toBe(SPRINT_SEC);
  });

  it("scores a constant 500 W at 250 W FTP as 200", () => {
    const state = rideRun(atSprintStart(), 500, SPRINT_SEC);
    expect(state.rooms[0]).toMatchObject({
      index: 1,
      kind: "sprint",
      basePoints: 200,
      score: 200,
      cleared: true,
    });
    expect(state.phase).toMatchObject({ kind: "draft", nextIndex: 2 });
  });

  it("keeps its best 5 s though the rider fades after it", () => {
    const peaked = rideRun(atSprintStart(), 750, SPRINT_PEAK_WINDOW_SEC);
    const state = rideRun(peaked, FTP, SPRINT_SEC - SPRINT_PEAK_WINDOW_SEC);
    // 100 × 750 / 250.
    expect(state.rooms[0]).toMatchObject({ kind: "sprint", score: 300 });
  });

  it("never latches, nor counts shortfall, even at 0 W", () => {
    const state = rideRun(atSprintStart(), 0, SPRINT_SEC);
    expect(state.rooms[0]).toMatchObject({
      kind: "sprint",
      score: 0,
      cleared: true,
      shortfallSec: 0,
    });
  });

  it("banks its best so far when the rider ends mid-sprint", () => {
    const partway = rideRun(atSprintStart(), 500, 8);
    const state = runReducer(partway, { type: "end" });
    expect(state.rooms[0]).toMatchObject({ kind: "sprint", score: 200, cleared: false });
  });
});

describe("Grind room", () => {
  /** The first second of a Grind as room 1. */
  function atGrindStart(): RunState {
    return makeRunState({
      phase: {
        kind: "room",
        index: 1,
        roomKind: "grind",
        elapsedSec: 0,
        basePoints: 0,
        speedMps: 0,
        parSpeedMps: 0,
        shortfallSec: 0,
        shortfallTotalSec: 0,
        recent: [],
        tailwind: false,
        allIn: false,
      },
    });
  }

  it("holds ERG at FTP", () => {
    expect(trainerCommand(atGrindStart())).toEqual({ mode: "erg", watts: 250 });
  });

  it("held at the target throughout, clears with a point per second after the settle", () => {
    const state = rideRun(atGrindStart(), 250, GRIND_SEC);
    expect(state.rooms[0]).toMatchObject({ index: 1, kind: "grind", basePoints: 177, cleared: true });
    expect(state.rooms[0].basePoints).toBe(GRIND_SEC - ERG_SETTLE_SEC);
  });

  it("checks no crack while the trainer settles", () => {
    const settling = rideRun(atGrindStart(), 0, ERG_SETTLE_SEC);
    expect(settling.phase).toMatchObject({ kind: "room", shortfallSec: 0, basePoints: 0 });
  });

  it("cracks 10 % under the target once settled, keeping the seconds survived", () => {
    // Target 250 W; shortfall starts under 225 W.
    const held = rideRun(atGrindStart(), 226, ERG_SETTLE_SEC + DEFAULT_CRACK_CONFIG.sustainedSec);
    expect(held.phase).toMatchObject({ kind: "room", shortfallSec: 0 });

    const cracked = rideRun(atGrindStart(), 0, ERG_SETTLE_SEC + DEFAULT_CRACK_CONFIG.sustainedSec);
    expect(cracked.rooms[0]).toMatchObject({ kind: "grind", cleared: false, basePoints: 30 });
    expect(cracked.phase).toMatchObject({ kind: "draft", nextIndex: 2 });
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
      { index: 1, kind: "hold", intensity: 1, basePoints: 0, score: 0, cleared: true, shortfallSec: 0 },
    ]);
  });

  it("closes the room uncleared on a latch, keeps its points, and the run carries on to a draft", () => {
    const earned = rideRun(atRoomStart(), IN_BAND, 100);
    const almost = rideRun(earned, SHORT, DEFAULT_CRACK_CONFIG.sustainedSec - 1);
    expect(almost.phase.kind).toBe("room");

    const latched = rideRun(almost, SHORT, 1);
    expect(latched.rooms).toEqual([
      { index: 1, kind: "hold", intensity: 1, basePoints: 100, score: 100, cleared: false, shortfallSec: 30 },
    ]);
    expect(latched.score).toBe(100);
    expect(latched.elapsedSec).toBe(WARMUP_SEC + 130);
    expect(latched.phase).toMatchObject({
      kind: "draft",
      nextIndex: 2,
      remainingSec: DRAFT_WINDOW_SEC,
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
      { index: 1, kind: "hold", intensity: 1, basePoints: 182, score: 182, cleared: true, shortfallSec: 58 },
    ]);
  });

  it("latches at 15 s with one Glass Legs and 7.5 s with two", () => {
    const withLegs = (n: number) => ({
      ...atRoomStart(),
      cards: Array.from({ length: n }, () => ({ id: "glassLegs" as const, consumed: false })),
    });

    expect(rideRun(withLegs(1), SHORT, 14).phase.kind).toBe("room");
    expect(rideRun(withLegs(1), SHORT, 15).rooms[0]).toMatchObject({
      cleared: false,
      shortfallSec: 15,
    });

    const twoAlmost = runReducer(rideRun(withLegs(2), SHORT, 7), {
      type: "tick",
      watts: SHORT,
      dtSec: 0.25,
    });
    expect(twoAlmost.phase.kind).toBe("room");
    const twoLatched = runReducer(twoAlmost, { type: "tick", watts: SHORT, dtSec: 0.25 });
    expect(twoLatched.rooms[0]).toMatchObject({ cleared: false, shortfallSec: 7.5 });
  });

  describe("Second Wind", () => {
    const unused = { id: "secondWind" as const, consumed: false };
    const used = { id: "secondWind" as const, consumed: true };
    /**
     * The first seed whose first offer can include Second Wind and whose first
     * two rooms are 240 s sim rooms that crack from their first second.
     */
    const SW_SEED = seedWhere(
      (s) =>
        offerCards(s, 0, false).includes("secondWind") &&
        roomBlock(s, 0)
          .slice(0, 2)
          .every((kind) => kind === "hold" || kind === "climb"),
    );
    const roomStartHolding = () =>
      rideRun(makeRunState({ seed: SW_SEED, cards: [unused] }), 0, WARMUP_SEC);

    it("absorbs the first latch and is consumed; the next latch behaves normally", () => {
      const forgiven = rideRun(roomStartHolding(), SHORT, DEFAULT_CRACK_CONFIG.sustainedSec);
      expect(forgiven.phase).toMatchObject({ kind: "room", index: 1, shortfallSec: 0 });
      expect(forgiven.rooms).toEqual([]);
      expect(forgiven.cards).toEqual([used]);

      const latched = rideRun(forgiven, SHORT, DEFAULT_CRACK_CONFIG.sustainedSec);
      expect(latched.rooms[0]).toMatchObject({ index: 1, cleared: false, shortfallSec: 60 });
      expect(latched.phase).toMatchObject({ kind: "draft", nextIndex: 2 });
    });

    it("is not offered while an unused one is held", () => {
      const draft = rideRun(roomStartHolding(), IN_BAND, HOLD_SEC);
      expect(draft.phase).toMatchObject({ kind: "draft", offer: offerCards(SW_SEED, 0, true) });
      expect(draft.phase.kind === "draft" && draft.phase.offer).not.toContain("secondWind");
    });

    it("once consumed can be offered again, and re-picking it forgives the next latch", () => {
      const consumed = rideRun(roomStartHolding(), SHORT, DEFAULT_CRACK_CONFIG.sustainedSec);
      const draft = rideRun(consumed, IN_BAND, HOLD_SEC - DEFAULT_CRACK_CONFIG.sustainedSec);
      expect(draft.phase).toMatchObject({ kind: "draft", offer: offerCards(SW_SEED, 0, false) });

      const picked = runReducer(draft, { type: "pick", card: "secondWind" });
      expect(picked.cards).toEqual([used]);

      const inRoom2 = rideRun(picked, 0, DRAFT_WINDOW_SEC);
      expect(inRoom2.cards).toEqual([used, unused]);
      const forgiven = rideRun(inRoom2, SHORT, DEFAULT_CRACK_CONFIG.sustainedSec);
      expect(forgiven.phase).toMatchObject({ kind: "room", index: 2, shortfallSec: 0 });
      expect(forgiven.cards).toEqual([used, used]);
    });
  });

  it("a latch in room 6 still passes the finish, riding on to room 7", () => {
    const inLast = rideClean(atRoomStart(), MAIN_RUN_SEC - roomDurationSec("ramp") + 10);
    // Drop the auto-picked cards so no Second Wind forgives this latch.
    const state = rideRun({ ...inLast, cards: [] }, SHORT, DEFAULT_CRACK_CONFIG.sustainedSec);
    expect(state.rooms[5]).toMatchObject({
      index: 6,
      kind: "ramp",
      cleared: false,
      shortfallSec: 30,
    });
    expect(state.phase).toMatchObject({ kind: "draft", nextIndex: 7 });
    expect(state.scoreAtFinish).toBe(sum(state.rooms.map((r) => r.score)));
    expect(state.endCause).toBeNull();
  });
});

describe("main run", () => {
  it("rides the rooms the seed draws, with a draft window between each", () => {
    const state = rideClean(atRoomStart(), MAIN_RUN_SEC - 1);
    expect(state.rooms.map((r) => r.index)).toEqual([1, 2, 3, 4, 5]);
    expect(state.rooms.map((r) => r.kind)).toEqual(["hold", "climb", "hold", "sprint", "grind"]);
    expect(state.phase).toMatchObject({ kind: "room", index: 6, roomKind: "ramp" });
  });

  it("opens room 1 as whatever the seed draws, a Sprint included", () => {
    const sprintFirst = seedWhere((s) => roomKindAt(s, 1) === "sprint");
    const state = rideRun(makeRunState({ seed: sprintFirst }), 0, WARMUP_SEC);
    expect(state.phase).toMatchObject({ kind: "room", index: 1, roomKind: "sprint" });
  });

  it("is short of the finish until room 6 closes", () => {
    const state = rideClean(atRoomStart(), MAIN_RUN_SEC - 1);
    expect(state.scoreAtFinish).toBeNull();
  });

  it("passes the finish when room 6 closes and rides on into a draft window before room 7", () => {
    const state = rideClean(atRoomStart(), MAIN_RUN_SEC);
    expect(state.phase).toMatchObject({
      kind: "draft",
      nextIndex: 7,
      offer: offerCards(SEED, 5, false),
      remainingSec: DRAFT_WINDOW_SEC,
    });
    expect(state.rooms).toHaveLength(6);
    expect(state.rooms.every((r) => r.cleared)).toBe(true);
    expect(state.scoreAtFinish).toBe(sum(state.rooms.map((r) => r.score)));
    expect(state.endCause).toBeNull();
    expect(state.status).toBe("running");
  });

  it("scores the run as the sum of its room scores", () => {
    // The Holds, rooms 1 and 3, ridden in band for 240 and 160 s; the rest ridden clean.
    let state = atRoomStart();
    for (let i = 0; i < MAIN_ROOM_COUNT; i++) {
      const kind = roomKindAt(SEED, i + 1);
      if (kind === "hold") {
        state = rideRun(state, IN_BAND, HOLD_SEC - 40 * i);
        state = rideRun(state, BELOW_BAND, 40 * i);
      } else {
        state = rideClean(state, roomDurationSec(kind));
      }
      if (state.phase.kind === "draft") {
        // Pass on the cards that would score these Holds, and the one-shots, which
        // change a room. Past room 3 no pick reaches a Hold, so none may be inert.
        const inert = state.phase.offer.find((id) => !HOLD_SCORERS.includes(id) && !isOneShot(id));
        if (inert) state = runReducer(state, { type: "pick", card: inert });
        state = rideRun(state, 0, DRAFT_WINDOW_SEC);
      }
    }
    const scores = state.rooms.map((r) => r.score);
    expect([scores[0], scores[2]]).toEqual([240, 160]);
    expect(state.score).toBe(sum(scores));
    expect(state.scoreAtFinish).toBe(state.score);
  });
});

describe("endless", () => {
  /** Under 90 % of any room's crack floor. */
  const SHORT = FTP * 0.5;
  const unused = { id: "secondWind" as const, consumed: false };
  const used = { id: "secondWind" as const, consumed: true };

  /** The competent rider from a fresh run on `seed` to the first second of room `index`. */
  function toRoom(seed: number, index: number): RunState {
    let state = makeRunState({ seed });
    for (let i = 0; i < 4 * 3600; i++) {
      if (state.phase.kind === "room" && state.phase.index === index) return state;
      state = runReducer(state, { type: "tick", watts: competentRunWatts(state), dtSec: 1 });
    }
    throw new Error(`never reached room ${index}`);
  }

  /** Opens endless on a Hold, a room that latches 30 s into a shortfall. */
  const HOLD_SEVEN_SEED = seedWhere((s) => roomKindAt(s, MAIN_ROOM_COUNT + 1) === "hold");
  /** Room 7 on HOLD_SEVEN_SEED holding `cards` in place of whatever the drafts dealt. */
  const inRoomSeven = (cards: RunState["cards"]): RunState => ({
    ...toRoom(HOLD_SEVEN_SEED, MAIN_ROOM_COUNT + 1),
    cards,
  });

  it("opens room 7, the next block's first, at intensity 1.04", () => {
    const state = toRoom(SEED, 7);
    expect(state.phase).toMatchObject({ kind: "room", index: 7, roomKind: roomBlock(SEED, 1)[0] });
    expect(roomContext(state).intensity).toBe(1.04);
    const room = state.phase as RoomPhase;
    expect(trainerCommand(state)).toEqual(
      roomCommand(room.roomKind, 0, {
        ...ctx,
        intensity: 1.04,
        tailwind: room.tailwind,
        allIn: room.allIn,
      }),
    );
  });

  it("rides on in blocks of six, each closed by the Ramp, 4 % harder a room", () => {
    const state = toRoom(SEED, 13);
    expect(state.rooms.slice(6).map((r) => r.kind)).toEqual(roomBlock(SEED, 1));
    expect(state.rooms[11].kind).toBe("ramp");
    expect(state.rooms.map((r) => r.intensity)).toEqual([
      1, 1, 1, 1, 1, 1, 1.04, 1.08, 1.12, 1.16, 1.2, 1.24,
    ]);
    expect(state.rooms.every((r) => r.cleared)).toBe(true);
    expect(roomContext(state).intensity).toBeCloseTo(1.28, 9);
  });

  it("keeps the score at finish as room 6 left it while endless rooms bank", () => {
    const state = toRoom(SEED, 8);
    const mainRun = state.rooms.slice(0, MAIN_ROOM_COUNT);
    expect(state.scoreAtFinish).toBe(sum(mainRun.map((r) => r.score)));
    expect(state.score).toBe(sum(state.rooms.map((r) => r.score)));
    expect(state.score).toBeGreaterThan(state.scoreAtFinish!);
  });

  it("ends the run on its first latch: the room closes uncleared, into cooldown, with endless-crack", () => {
    const almost = rideRun(inRoomSeven([]), SHORT, DEFAULT_CRACK_CONFIG.sustainedSec - 1);
    expect(almost.phase).toMatchObject({ kind: "room", index: 7 });

    const state = rideRun(almost, SHORT, 1);
    expect(state.rooms[6]).toMatchObject({
      index: 7,
      kind: "hold",
      intensity: 1.04,
      cleared: false,
      shortfallSec: 30,
    });
    expect(state.phase).toEqual({ kind: "cooldown" });
    expect(state.endCause).toBe("endless-crack");
    expect(state.status).toBe("running");
    expect(state.scoreAtFinish).toBe(sum(state.rooms.slice(0, MAIN_ROOM_COUNT).map((r) => r.score)));
  });

  it("measures the latch against the raised floor: in the main run's Hold band, room 7 still cracks", () => {
    // 200 W: over 90 % of the main run's 220 W floor, under 90 % of room 7's 228.8 W.
    const state = rideRun(inRoomSeven([]), 200, DEFAULT_CRACK_CONFIG.sustainedSec);
    expect(state.endCause).toBe("endless-crack");
  });

  it("lets a held Second Wind forgive an endless latch; the next one ends the run", () => {
    const forgiven = rideRun(inRoomSeven([unused]), SHORT, DEFAULT_CRACK_CONFIG.sustainedSec);
    expect(forgiven.phase).toMatchObject({ kind: "room", index: 7, shortfallSec: 0 });
    expect(forgiven.cards).toEqual([used]);
    expect(forgiven.endCause).toBeNull();

    const latched = rideRun(forgiven, SHORT, DEFAULT_CRACK_CONFIG.sustainedSec);
    expect(latched.phase).toEqual({ kind: "cooldown" });
    expect(latched.endCause).toBe("endless-crack");
  });

  it("shows the finish banner, with the score at finish, only on the window after room 6", () => {
    const atFinish = rideClean(atRoomStart(), MAIN_RUN_SEC);
    expect(atFinish.phase).toMatchObject({ kind: "draft", nextIndex: 7 });
    expect(finishBannerScore(atFinish)).toBe(atFinish.scoreAtFinish);
    expect(finishBannerScore(atFinish)).not.toBeNull();

    expect(finishBannerScore(atFirstDraft())).toBeNull();
    expect(finishBannerScore(rideClean(atRoomStart(), MAIN_RUN_SEC - 1))).toBeNull();
    const inRoomSeven = toRoom(SEED, 7);
    expect(finishBannerScore(inRoomSeven)).toBeNull();
    const beforeRoomEight = rideClean(inRoomSeven, roomDurationSec((inRoomSeven.phase as RoomPhase).roomKind));
    expect(beforeRoomEight.phase).toMatchObject({ kind: "draft", nextIndex: 8 });
    expect(finishBannerScore(beforeRoomEight)).toBeNull();
    expect(finishBannerScore(runReducer(atFinish, { type: "end" }))).toBeNull();
  });

  it("End in endless banks the room and goes to cooldown as rider-ended, the finish kept", () => {
    const state = runReducer(rideRun(inRoomSeven([]), IN_BAND, 10), { type: "end" });
    expect(state.phase).toEqual({ kind: "cooldown" });
    expect(state.endCause).toBe("rider-ended");
    expect(state.rooms[6]).toMatchObject({ index: 7, intensity: 1.04, cleared: false });
    expect(state.scoreAtFinish).not.toBeNull();
  });
});

describe("draft window", () => {
  /** SEED's first offer, before room 2. */
  const FIRST_OFFER = offerCards(SEED, 0, false);

  it("does not come before room 1", () => {
    const state = rideRun(makeRunState(), 0, WARMUP_SEC);
    expect(state.phase).toMatchObject({ kind: "room", index: 1 });
  });

  it("offers the seeded cards for its draft index, room 2's window being draft 0", () => {
    expect(atFirstDraft().phase).toMatchObject({ kind: "draft", nextIndex: 2, offer: FIRST_OFFER });
    const second = rideRun(rideRun(atFirstDraft(), 0, DRAFT_WINDOW_SEC), IN_BAND, CLIMB_SEC);
    expect(second.phase).toMatchObject({ kind: "draft", nextIndex: 3, offer: offerCards(SEED, 1, false) });
  });

  it("deals a different offer for a different seed", () => {
    const other = rideRun(
      rideRun(makeRunState({ seed: CLIMB_FIRST_SEED }), IN_BAND, WARMUP_SEC),
      IN_BAND,
      CLIMB_SEC,
    );
    expect(other.phase).toMatchObject({ kind: "draft", offer: offerCards(CLIMB_FIRST_SEED, 0, false) });
    expect(offerCards(CLIMB_FIRST_SEED, 0, false)).not.toEqual(FIRST_OFFER);
  });

  it("earns nothing and counts down while ridden", () => {
    const state = rideRun(atFirstDraft(), IN_BAND, 30);
    expect(state.phase).toMatchObject({ kind: "draft", remainingSec: DRAFT_WINDOW_SEC - 30 });
    expect(state.score).toBe(HOLD_SEC);
    expect(state.elapsedSec).toBe(WARMUP_SEC + HOLD_SEC + 30);
  });

  it("gives way to the next room after exactly DRAFT_WINDOW_SEC", () => {
    const almost = rideRun(atFirstDraft(), 0, DRAFT_WINDOW_SEC - 1);
    expect(almost.phase.kind).toBe("draft");

    const state = rideRun(almost, 0, 1);
    expect(state.phase).toEqual({
      kind: "room",
      index: 2,
      roomKind: "climb",
      elapsedSec: 0,
      basePoints: 0,
      speedMps: par,
      parSpeedMps: par,
      shortfallSec: 0,
      shortfallTotalSec: 0,
      recent: [],
      tailwind: false,
      allIn: false,
    });
  });

  it("carries a tick that straddles its end into the room", () => {
    const almost = rideRun(atFirstDraft(), 0, DRAFT_WINDOW_SEC - 1);
    const state = runReducer(almost, { type: "tick", watts: IN_BAND, dtSec: 1.5 });
    expect(state.phase).toMatchObject({ kind: "room", index: 2, elapsedSec: 0.5 });
  });

  it("keeps a tapped card pending until lock-in", () => {
    const state = runReducer(atFirstDraft(), { type: "pick", card: FIRST_OFFER[1] });
    expect(state.phase).toMatchObject({ kind: "draft", picked: FIRST_OFFER[1] });
    expect(state.cards).toEqual([]);
  });

  it("accepts a replacement pick and commits only the latest choice on expiry", () => {
    const picked = runReducer(atFirstDraft(), { type: "pick", card: FIRST_OFFER[1] });
    const changed = runReducer(picked, { type: "pick", card: FIRST_OFFER[0] });
    expect(changed.phase).toMatchObject({ picked: FIRST_OFFER[0], locked: false });
    expect(changed.cards).toEqual([]);
    expect(rideRun(changed, 0, DRAFT_WINDOW_SEC).cards).toEqual([
      { id: FIRST_OFFER[0], consumed: false },
    ]);
  });

  it("preserves earlier copies and consumed cards while changing the pending choice", () => {
    const cards = [
      { id: FIRST_OFFER[1], consumed: false },
      { id: "secondWind" as const, consumed: true },
    ];
    const draft = { ...atFirstDraft(), cards };
    const picked = runReducer(draft, { type: "pick", card: FIRST_OFFER[1] });
    const changed = runReducer(picked, { type: "pick", card: FIRST_OFFER[0] });
    expect(changed.cards).toEqual(cards);
    const duplicate = runReducer(changed, { type: "pick", card: FIRST_OFFER[1] });
    const same = runReducer(duplicate, { type: "pick", card: FIRST_OFFER[1] });
    expect(rideRun(same, 0, DRAFT_WINDOW_SEC).cards).toEqual([
      ...cards,
      { id: FIRST_OFFER[1], consumed: false },
    ]);
  });

  it("ignores a card that was not offered", () => {
    const notOffered = offerCards(SEED, 1, false).find((id) => !FIRST_OFFER.includes(id));
    const draft = atFirstDraft();
    expect(notOffered).toBeDefined();
    expect(runReducer(draft, { type: "pick", card: notOffered! })).toBe(draft);
  });

  it("ignores a pick outside a draft window", () => {
    const room = atRoomStart();
    expect(runReducer(room, { type: "pick", card: "metronome" })).toBe(room);
  });

  it("keeps a tapped card when the window runs out", () => {
    const picked = runReducer(atFirstDraft(), { type: "pick", card: FIRST_OFFER[1] });
    const state = rideRun(picked, 0, DRAFT_WINDOW_SEC);
    expect(state.cards).toEqual([{ id: FIRST_OFFER[1], consumed: false }]);
  });

  it("takes the first offered card when the window runs out untapped", () => {
    const state = rideRun(atFirstDraft(), 0, DRAFT_WINDOW_SEC);
    expect(state.cards).toEqual([{ id: FIRST_OFFER[0], consumed: false }]);
  });

  it("scores the next room with the picked card: Metronome takes a Hold to 720", () => {
    // SEED's second offer, before room 3 (a Hold), holds Metronome.
    expect(offerCards(SEED, 1, false)).toContain("metronome");
    const climbed = rideRun(rideRun(atFirstDraft(), 0, DRAFT_WINDOW_SEC), IN_BAND, CLIMB_SEC);
    const picked = runReducer(climbed, { type: "pick", card: "metronome" });
    const state = rideRun(rideRun(picked, 0, DRAFT_WINDOW_SEC), IN_BAND, HOLD_SEC);
    expect(state.rooms[2]).toMatchObject({ index: 3, kind: "hold", basePoints: 240, score: 720 });
    expect(state.rooms[0].score).toBe(240);
  });

  it("pins the Ready lead at 5 s", () => {
    expect(DRAFT_SKIP_LEAD_SEC).toBe(5);
  });

  it("ignores Ready before a pick", () => {
    const draft = rideRun(atFirstDraft(), 0, 10);
    expect(runReducer(draft, { type: "ready" })).toBe(draft);
  });

  it("cuts the rest of the window to 5 s on Ready after a pick", () => {
    const picked = runReducer(rideRun(atFirstDraft(), 0, 10), { type: "pick", card: FIRST_OFFER[1] });
    const state = runReducer(picked, { type: "ready" });
    expect(state.phase).toMatchObject({ kind: "draft", picked: FIRST_OFFER[1], remainingSec: 5, locked: true });
    expect(state.cards).toEqual([{ id: FIRST_OFFER[1], consumed: false }]);
    expect(runReducer(state, { type: "pick", card: FIRST_OFFER[0] })).toBe(state);
    expect(runReducer(state, { type: "ready" })).toBe(state);
  });

  it("allows changes in the last 5 s until Ready locks without extending the clock", () => {
    const picked = runReducer(atFirstDraft(), { type: "pick", card: FIRST_OFFER[1] });
    const late = rideRun(picked, 0, DRAFT_WINDOW_SEC - 4);
    const changed = runReducer(late, { type: "pick", card: FIRST_OFFER[0] });
    expect(changed.phase).toMatchObject({ picked: FIRST_OFFER[0], remainingSec: 4, locked: false });
    const locked = runReducer(changed, { type: "ready" });
    expect(locked.phase).toMatchObject({ remainingSec: 4, locked: true });
    expect(locked.cards).toEqual([{ id: FIRST_OFFER[0], consumed: false }]);
    expect(runReducer(locked, { type: "pick", card: FIRST_OFFER[1] })).toBe(locked);
    expect(rideRun(locked, 0, 4).cards).toEqual(locked.cards);
  });

  it("ignores Ready outside a draft window", () => {
    const room = atRoomStart();
    expect(runReducer(room, { type: "ready" })).toBe(room);
  });

  it("starts the next room 5 s after Ready, with the picked card", () => {
    const picked = runReducer(atFirstDraft(), { type: "pick", card: FIRST_OFFER[1] });
    const ready = runReducer(picked, { type: "ready" });
    const state = rideRun(ready, 0, 5);
    expect(state.phase).toMatchObject({ kind: "room", index: 2, elapsedSec: 0 });
    expect(state.cards).toEqual([{ id: FIRST_OFFER[1], consumed: false }]);
    expect(state.elapsedSec).toBe(WARMUP_SEC + HOLD_SEC + 5);
  });

  it("comes after every room, room 6 included", () => {
    const state = rideClean(atRoomStart(), MAIN_RUN_SEC);
    expect(state.phase).toMatchObject({ kind: "draft", nextIndex: MAIN_ROOM_COUNT + 1 });
    expect(state.cards).toHaveLength(MAIN_ROOM_COUNT - 1);
    // Hold, Climb, Hold, Sprint, Grind and the Ramp's seven steps.
    expect(state.elapsedSec).toBe(
      WARMUP_SEC +
        3 * HOLD_SEC +
        SPRINT_SEC +
        GRIND_SEC +
        7 * RAMP_STEP_SEC +
        5 * DRAFT_WINDOW_SEC,
    );
  });
});

type RoomPhase = Extract<RunState["phase"], { kind: "room" }>;
type DraftPhase = Extract<RunState["phase"], { kind: "draft" }>;

describe("one-shot cards", () => {
  /** Rides warmup and room 1 at `watts`: the first draft window opens. */
  const toFirstDraft = (seed: number, watts = IN_BAND) =>
    rideRun(
      rideRun(makeRunState({ seed }), watts, WARMUP_SEC),
      watts,
      roomDurationSec(roomKindAt(seed, 1)),
    );
  /** Picks `card` and taps Ready, then rides the 5 s lead into the next room. */
  const takeAndGo = (state: RunState, card: RunCardId) =>
    rideRun(
      runReducer(runReducer(state, { type: "pick", card }), { type: "ready" }),
      0,
      DRAFT_SKIP_LEAD_SEC,
    );
  /** Folds 1 s ticks at `watts` until the phase kind changes. */
  const rideOut = (state: RunState, watts: number) => {
    let next = state;
    while (next.phase.kind === state.phase.kind) next = rideRun(next, watts, 1);
    return next;
  };
  const noOneShots = { tailwind: false, allIn: false, deepBreath: false };

  it("start with nothing pending", () => {
    expect(freshRun().pending).toEqual(noOneShots);
  });

  it("are pending once Ready commits one, and never held", () => {
    const seed = seedWhere(
      (s) => roomKindAt(s, 1) === "hold" && offerCards(s, 0, false).includes("tailwind"),
    );
    const picked = runReducer(toFirstDraft(seed), { type: "pick", card: "tailwind" });
    expect(picked.pending).toEqual(noOneShots);
    const ready = runReducer(picked, { type: "ready" });
    expect(ready.cards).toEqual([]);
    expect(ready.pending).toEqual({ ...noOneShots, tailwind: true });
  });

  it("are pending when the window runs out and takes one untapped", () => {
    const seed = seedWhere(
      (s) => roomKindAt(s, 1) === "hold" && isOneShot(offerCards(s, 0, false)[0]),
    );
    const card = offerCards(seed, 0, false)[0];
    const state = rideRun(toFirstDraft(seed), 0, DRAFT_WINDOW_SEC);
    const room = state.phase as RoomPhase;
    expect(room.kind).toBe("room");
    expect(state.cards).toEqual([]);
    expect({ tailwind: room.tailwind, allIn: room.allIn, deepBreath: state.pending.deepBreath }).toEqual(
      { ...noOneShots, [card]: true },
    );
  });

  describe("Tailwind", () => {
    /** Hold, Climb, Grind; Tailwind on offer before the Climb; the next window takes a held card. */
    const seed = seedWhere(
      (s) =>
        roomKindAt(s, 1) === "hold" &&
        roomKindAt(s, 2) === "climb" &&
        roomKindAt(s, 3) === "grind" &&
        offerCards(s, 0, false).includes("tailwind") &&
        !isOneShot(offerCards(s, 1, false)[0]),
    );
    const inClimb = () => takeAndGo(toFirstDraft(seed), "tailwind");

    it("lowers the next room's Climb grade by 1 and clears the pending flag", () => {
      const state = inClimb();
      expect(state.phase).toMatchObject({
        kind: "room",
        index: 2,
        roomKind: "climb",
        tailwind: true,
        allIn: false,
      });
      expect(state.pending).toEqual(noOneShots);
      expect(trainerCommand(state)).toEqual({ mode: "sim", gradePct: CLIMB_GRADE_PCT - 1 });
    });

    it("pays out on the Climb: par watts up the gentler road beat par", () => {
      const state = rideRun(inClimb(), FTP * CLIMB_PAR_PCT, CLIMB_SEC);
      expect(state.rooms[1]).toMatchObject({ index: 2, kind: "climb", cleared: true });
      expect(state.rooms[1].basePoints).toBeGreaterThan(CLIMB_SEC);
    });

    it("affects only that room", () => {
      const climbed = rideRun(inClimb(), FTP * CLIMB_PAR_PCT, CLIMB_SEC);
      const state = rideRun(climbed, 0, DRAFT_WINDOW_SEC);
      expect(state.phase).toMatchObject({ kind: "room", index: 3, roomKind: "grind", tailwind: false });
      expect(trainerCommand(state)).toEqual({ mode: "erg", watts: 250 });
    });

    it("lowers the next room's Grind target by 5 %", () => {
      const grindSeed = seedWhere(
        (s) =>
          roomKindAt(s, 1) === "hold" &&
          roomKindAt(s, 2) === "grind" &&
          offerCards(s, 0, false).includes("tailwind"),
      );
      const state = takeAndGo(toFirstDraft(grindSeed), "tailwind");
      expect(trainerCommand(state)).toEqual({ mode: "erg", watts: 237.5 });
    });
  });

  describe("All In", () => {
    /**
     * Hold, Climb, Hold; All In on offer before the second Hold; the first window
     * takes a card that leaves a Hold's score alone.
     */
    const seed = seedWhere(
      (s) =>
        roomKindAt(s, 1) === "hold" &&
        roomKindAt(s, 2) === "climb" &&
        roomKindAt(s, 3) === "hold" &&
        offerCards(s, 1, false).includes("allIn") &&
        ["mountainGoat", "kick"].includes(offerCards(s, 0, false)[0]),
    );
    const inSecondHold = () => {
      const drafted = rideRun(toFirstDraft(seed), 0, DRAFT_WINDOW_SEC);
      return takeAndGo(rideRun(drafted, FTP * CLIMB_PAR_PCT, CLIMB_SEC), "allIn");
    };

    it("goes onto the next room and clears the pending flag", () => {
      const state = inSecondHold();
      expect(state.phase).toMatchObject({
        kind: "room",
        index: 3,
        roomKind: "hold",
        allIn: true,
        tailwind: false,
      });
      expect(state.pending).toEqual(noOneShots);
    });

    it("scales the room's band and crack floor by 1.10", () => {
      // The band is 242–258.5 W: the plain band's 230 W earns nothing.
      expect(rideRun(inSecondHold(), IN_BAND, HOLD_SEC).rooms[2]).toMatchObject({
        index: 3,
        cleared: true,
        basePoints: 0,
      });
      // 210 W sits within 10 % of the plain floor (220 W) but not of 242 W, so it latches.
      expect(rideOut(inSecondHold(), 210).rooms[2]).toMatchObject({ index: 3, cleared: false });
    });

    it("doubles the room's score", () => {
      const state = rideRun(inSecondHold(), 250, HOLD_SEC);
      expect(state.rooms[2]).toMatchObject({
        index: 3,
        kind: "hold",
        cleared: true,
        basePoints: 240,
        score: 480,
      });
    });

    it("affects only that room", () => {
      const state = rideRun(rideRun(inSecondHold(), 250, HOLD_SEC), 0, DRAFT_WINDOW_SEC);
      expect(state.phase).toMatchObject({ kind: "room", index: 4, allIn: false });
      const room = state.phase as RoomPhase;
      expect(trainerCommand(state)).toEqual(
        roomCommand(room.roomKind, 0, { ...ctx, tailwind: false, allIn: false }),
      );
    });
  });

  describe("Deep Breath", () => {
    const seed = seedWhere(
      (s) => roomKindAt(s, 1) === "hold" && offerCards(s, 0, false).includes("deepBreath"),
    );
    const nextDraft = () => rideOut(takeAndGo(toFirstDraft(seed), "deepBreath"), 0);

    it("pins the extra time", () => {
      expect(DEEP_BREATH_SEC).toBe(30);
    });

    it("makes the next window 120 s and clears the pending flag", () => {
      const state = nextDraft();
      expect(state.phase).toMatchObject({ kind: "draft", nextIndex: 3, remainingSec: 120 });
      expect(state.pending).toEqual(noOneShots);
    });

    it("lasts one window: the one after is 90 s again", () => {
      const state = rideOut(rideOut(nextDraft(), 0), 0);
      expect(state.phase).toMatchObject({
        kind: "draft",
        nextIndex: 4,
        remainingSec: DRAFT_WINDOW_SEC,
      });
    });

    it("is forfeited by Ready", () => {
      const draft = nextDraft();
      const card = (draft.phase as DraftPhase).offer[0];
      const ready = runReducer(runReducer(draft, { type: "pick", card }), { type: "ready" });
      expect(ready.phase).toMatchObject({ kind: "draft", remainingSec: DRAFT_SKIP_LEAD_SEC });
    });
  });

  describe("the trainer lead into the next room", () => {
    const grindAfter = (card: RunCardId) =>
      seedWhere(
        (s) =>
          roomKindAt(s, 1) === "hold" &&
          roomKindAt(s, 2) === "grind" &&
          offerCards(s, 0, false).includes(card),
      );

    it("reflects a Tailwind chosen but not locked, in the last 5 s", () => {
      const draft = runReducer(toFirstDraft(grindAfter("tailwind")), {
        type: "pick",
        card: "tailwind",
      });
      const lead = rideRun(draft, 0, DRAFT_WINDOW_SEC - DRAFT_SKIP_LEAD_SEC);
      expect(lead.phase).toMatchObject({ kind: "draft", remainingSec: 5 });
      expect(trainerCommand(lead)).toEqual({ mode: "erg", watts: 237.5 });
    });

    it("reflects an All In locked by Ready", () => {
      const draft = runReducer(toFirstDraft(grindAfter("allIn")), { type: "pick", card: "allIn" });
      expect(trainerCommand(runReducer(draft, { type: "ready" }))).toEqual({
        mode: "erg",
        watts: 275,
      });
    });
  });
});

describe("end", () => {
  it("banks the room's points so far, uncleared, and goes to cooldown", () => {
    const mid = rideRun(atRoomStart(), IN_BAND, 90);
    const state = runReducer(mid, { type: "end" });
    expect(state.rooms).toEqual([
      { index: 1, kind: "hold", intensity: 1, basePoints: 90, score: 90, cleared: false, shortfallSec: 0 },
    ]);
    expect(state.score).toBe(90);
    expect(state.phase).toEqual({ kind: "cooldown" });
    expect(state.endCause).toBe("rider-ended");
    expect(state.status).toBe("running");
  });

  it("from the warmup goes to cooldown with no rooms", () => {
    const state = runReducer(rideRun(freshRun(), IN_BAND, 60), { type: "end" });
    expect(state.rooms).toEqual([]);
    expect(state.phase).toEqual({ kind: "cooldown" });
    expect(state.endCause).toBe("rider-ended");
  });

  it("in room 6 stops short of the finish", () => {
    const inLast = rideClean(atRoomStart(), MAIN_RUN_SEC - 1);
    const state = runReducer(inLast, { type: "end" });
    expect(state.rooms[5].cleared).toBe(false);
    expect(state.scoreAtFinish).toBeNull();
  });

  it("from a draft window goes to cooldown and banks no room", () => {
    const state = runReducer(atFirstDraft(), { type: "end" });
    expect(state.rooms).toHaveLength(1);
    expect(state.phase).toEqual({ kind: "cooldown" });
    expect(state.endCause).toBe("rider-ended");
  });

  it("is ignored in the cooldown", () => {
    const cooled = runReducer(rideClean(atRoomStart(), MAIN_RUN_SEC), { type: "end" });
    expect(runReducer(cooled, { type: "end" })).toBe(cooled);
  });
});

describe("cooldown", () => {
  /** Past the finish, ended in the window before room 7. */
  const cooled = () => runReducer(rideClean(atRoomStart(), MAIN_RUN_SEC), { type: "end" });

  it("keeps counting ride time but earns nothing", () => {
    const before = cooled();
    const state = rideRun(before, IN_BAND, 30);
    expect(state.elapsedSec).toBe(WARMUP_SEC + MAIN_RUN_SEC + 30);
    expect(state.score).toBe(before.score);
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
      let state = initRunState({ seed: 42, ftp: FTP, massKg: MASS_KG });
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

  it("counts the draft window down from DRAFT_WINDOW_SEC", () => {
    expect(phaseRemainingSec(atFirstDraft())).toBe(DRAFT_WINDOW_SEC);
    expect(phaseRemainingSec(rideRun(atFirstDraft(), 0, 20))).toBe(70);
  });

  it("is null in the cooldown, which lasts until Done", () => {
    expect(phaseRemainingSec(runReducer(atRoomStart(), { type: "end" }))).toBeNull();
  });
});

describe("trainerCommand", () => {
  it("is sim WARMUP_GRADE_PCT in the warmup", () => {
    expect(trainerCommand(makeRunState())).toEqual({ mode: "sim", gradePct: WARMUP_GRADE_PCT });
  });

  it("is the Hold grade in the Hold room", () => {
    expect(trainerCommand(atRoomStart())).toEqual({ mode: "sim", gradePct: HOLD_GRADE_PCT });
  });

  it("is the Climb grade once the seed's Climb opens", () => {
    const state = rideRun(atFirstDraft(), 0, DRAFT_WINDOW_SEC);
    expect(trainerCommand(state)).toEqual({ mode: "sim", gradePct: CLIMB_GRADE_PCT });
  });

  it("is sim DRAFT_GRADE_PCT in a draft window", () => {
    expect(trainerCommand(atFirstDraft())).toEqual({ mode: "sim", gradePct: DRAFT_GRADE_PCT });
  });

  it("switches to the next room's command once 5 s or less of the window remain", () => {
    // Room 2 on SEED is a Climb.
    const half = { type: "tick", watts: 0, dtSec: 0.5 } as const;
    const before = runReducer(rideRun(atFirstDraft(), 0, DRAFT_WINDOW_SEC - 6), half);
    expect(before.phase).toMatchObject({ kind: "draft", remainingSec: 5.5 });
    expect(trainerCommand(before)).toEqual({ mode: "sim", gradePct: DRAFT_GRADE_PCT });
    const lead = runReducer(before, half);
    expect(lead.phase).toMatchObject({ kind: "draft", remainingSec: 5 });
    expect(trainerCommand(lead)).toEqual({ mode: "sim", gradePct: CLIMB_GRADE_PCT });
  });

  it("switches to the next room's command at the Ready tap", () => {
    const picked = runReducer(atFirstDraft(), { type: "pick", card: offerCards(SEED, 0, false)[1] });
    expect(trainerCommand(picked)).toEqual({ mode: "sim", gradePct: DRAFT_GRADE_PCT });
    const ready = runReducer(picked, { type: "ready" });
    expect(trainerCommand(ready)).toEqual({ mode: "sim", gradePct: CLIMB_GRADE_PCT });
  });

  it("leads a Grind with its ERG command in the last 5 s of the window", () => {
    const seed = seedWhere((s) => roomKindAt(s, 1) === "hold" && roomKindAt(s, 2) === "grind");
    const draft = rideRun(rideRun(makeRunState({ seed }), IN_BAND, WARMUP_SEC), IN_BAND, HOLD_SEC);
    const before = rideRun(draft, 0, DRAFT_WINDOW_SEC - DRAFT_SKIP_LEAD_SEC - 1);
    expect(trainerCommand(before)).toEqual({ mode: "sim", gradePct: DRAFT_GRADE_PCT });
    const lead = rideRun(before, 0, 1);
    expect(lead.phase).toMatchObject({ kind: "draft", nextIndex: 2, remainingSec: 5 });
    expect(trainerCommand(lead)).toEqual({ mode: "erg", watts: 250 });
  });

  it("is sim COOLDOWN_GRADE_PCT in the cooldown", () => {
    const state = rideClean(atRoomStart(), MAIN_RUN_SEC);
    expect(trainerCommand(state)).toEqual({ mode: "sim", gradePct: COOLDOWN_GRADE_PCT });
  });
});

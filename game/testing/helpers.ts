import {
  defaultRideConfig,
  initRideState,
  rideReducer,
} from "@/game/rideReducer";
import { generateStage } from "@/game/storyGenerator";
import { BIKE_MASS_KG, DEFAULT_RIDER_MASS_KG } from "@/game/coursePhysics";
import { defaultBudgetConfig, initBudget } from "@/game/effortBudget";
import { BASELINE_SKILLS } from "@/game/racingSkills";
import { RACE_LAPS, ROLLING_START_SPEED_MPS } from "@/game/raceFormat";
import { roomBlock } from "@/game/runFormat";
import { initRunState, runReducer } from "@/game/runReducer";
import type { BotMemory } from "@/game/types";
import type {
  RaceRider,
  RaceState,
  RideInterval,
  RideState,
  RunRoomKind,
  RunState,
  Stage,
} from "@/utilities/types";

/** The FTP every fixture is built against. */
export const FTP = 250;

/** Rider plus bike for every fixture: the default rider on the bike. */
export const MASS_KG = DEFAULT_RIDER_MASS_KG + BIKE_MASS_KG;

export const interval = (
  duration: number,
  powerValue: number,
  powerType: "watts" | "percent" = "watts"
): RideInterval => ({
  id: `${duration}-${powerValue}-${powerType}`,
  duration,
  powerValue,
  powerEndValue: null,
  powerType,
  targetRpm: null,
});

/** warmup 60s@150, 2 x (60s@350 / 60s@150), cooldown 60s@150 — one 2x60 effort set. */
export const INTERVALS_2X60: RideInterval[] = [
  interval(60, 150),
  interval(60, 350),
  interval(60, 150),
  interval(60, 350),
  interval(60, 150),
];
export const STAGE_2X60 = generateStage(INTERVALS_2X60, FTP);

/** warmup 60s@150, one 300s@350 climb, cooldown 60s@150 — one 1x300 effort set. */
export const INTERVALS_1X300: RideInterval[] = [
  interval(60, 150),
  interval(300, 350),
  interval(60, 150),
];
export const STAGE_1X300 = generateStage(INTERVALS_1X300, FTP);

/**
 * warmup, 2x60@400 (fast), a 1x120@300 in between, then a second 2x60@300
 * (slower) before cooldown. `detectEffortSets` closes a set on any duration
 * change, so this produces the duplicate-patternKey shape
 * ["2x60", "1x120", "2x60"] with the second "2x60" weaker than the first —
 * exactly the case that previously double-flagged a PR (see Fix 2).
 */
export const INTERVALS_DUPLICATE_2X60: RideInterval[] = [
  interval(60, 150),
  interval(60, 400),
  interval(60, 150),
  interval(60, 400),
  interval(120, 300),
  interval(60, 300),
  interval(60, 150),
  interval(60, 300),
  interval(60, 150),
];
export const STAGE_DUPLICATE_2X60 = generateStage(INTERVALS_DUPLICATE_2X60, FTP);

export const startRide = (
  stage: Stage,
  loadedPRs: Record<string, number> = {}
): RideState => initRideState(stage, defaultRideConfig(FTP), loadedPRs);

/** Drive `seconds` of ride at a constant power, 1 Hz. */
export const ride = (state: RideState, watts: number, seconds: number): RideState => {
  let next = state;
  for (let i = 0; i < seconds; i++) {
    next = rideReducer(next, { type: "tick", watts, hr: 150, dt: 1 });
  }
  return next;
};

export function makeRaceRider(overrides: Partial<RaceRider> = {}): RaceRider {
  const ftp = overrides.ftp ?? 250;
  return {
    riderId: "r1",
    name: "Rider",
    isPlayer: false,
    ftp,
    skills: BASELINE_SKILLS,
    matchCeiling: 6,
    distanceM: 0,
    speedMps: ROLLING_START_SPEED_MPS,
    watts: 0,
    effort: initBudget(),
    budget: defaultBudgetConfig(ftp),
    cracked: false,
    attacking: false,
    gate: null,
    finishTimeSec: null,
    lapTimesSec: [],
    ...overrides,
  };
}

export function makeRaceState(overrides: Partial<RaceState> = {}): RaceState {
  return {
    trackSlug: "block-crit",
    lapDistanceM: 1200.5,
    laps: RACE_LAPS,
    difficulty: "standard",
    seed: 1,
    rngCursor: 0,
    draftGainKappa: 1,
    massKg: 93,
    phase: "racing",
    neutralRemainingSec: 0,
    elapsedSec: 0,
    pausedSec: 0,
    paused: false,
    riders: [],
    botMemories: {},
    liveAttack: null,
    status: "active",
    endReason: null,
    ...overrides,
  };
}

export function makeBotMemory(overrides: Partial<BotMemory> = {}): BotMemory {
  return {
    state: "sitting in",
    kickUntilSec: null,
    pullUntilSec: null,
    chaseCommitted: null,
    overThresholdSec: 0,
    underThresholdSec: 0,
    ...overrides,
  };
}

/** A fresh run (seed 1, FTP 250, MASS_KG) with any fields overridden. */
export function makeRunState(overrides: Partial<RunState> = {}): RunState {
  return { ...initRunState({ seed: 1, ftp: FTP, massKg: MASS_KG }), ...overrides };
}

/**
 * The first run seed from 1 up that `fits`. Room order and offers are seeded,
 * so a test that needs a run of some shape searches for one rather than
 * pinning a seed that drifts whenever a room kind or card joins the draw.
 */
export function seedWhere(fits: (seed: number) => boolean): number {
  let seed = 1;
  while (!fits(seed)) seed++;
  return seed;
}

/** The main run on `seed` is these room kinds, in order. */
export const drawsRooms = (seed: number, kinds: RunRoomKind[]): boolean =>
  roomBlock(seed, 0).join() === kinds.join();

/** Folds `seconds` one-second ticks at `watts`, mirroring `ride()`. */
export const rideRun =(state: RunState, watts: number, seconds: number): RunState => {
  let next = state;
  for (let i = 0; i < seconds; i++) {
    next = runReducer(next, { type: "tick", watts, dtSec: 1 });
  }
  return next;
};

import type { RaceRideState, RaceRideAction } from "@/utilities/types";
import type { RacingSkills } from "@/game/types";
import { advanceVirtualSpeed } from "@/game/coursePhysics";
import {
  defaultBudgetConfig,
  initBudget,
  updateBudget,
} from "@/game/effortBudget";
import type { RaceDifficulty } from "@/game/raceFormat";
import {
  PLAYER_START_SLOT,
  RACE_FIELD_SIZE,
  RACE_LAPS,
  RACE_ROLLING_START_MPS,
  RACE_SUBSTEP_SEC,
  makeRiderGrid,
} from "@/game/raceFormat";
import {
  applyBraking,
  nextCornerEntry,
  speedCeilingForCorner,
} from "@/game/cornering";
import { brakingZoneLengthM, BASELINE_SKILLS } from "@/game/racingSkills";
import { draftShelter, effectiveCw, gapToRiderAheadM } from "@/game/drafting";
import {
  ATTACK_NEAR_M,
  ATTACK_WATTS_PCT,
  END_ATTACK_WATTS_PCT,
  detectAttack,
  endAttack,
} from "@/game/attackDetection";
import {
  initBotState,
  tickBot,
  type BotState,
  type RiderSnapshot,
} from "@/game/botTactics";
import { trackPolyline, gradeAtDistance } from "@/tracks/geometry";
import { THE_BLOCK } from "@/tracks/theBlock";

/**
 * The one track a race runs on. Exported so the session hook computes terrain,
 * brake and draft grades on the same geometry the reducer integrates over.
 */
export const raceGeometry = trackPolyline(THE_BLOCK);

/**
 * How many sub-steps a tick of `dt` seconds breaks into. `RACE_SUBSTEP_SEC`
 * resolution, so a 1 Hz tick is ten 0.1 s steps. Never zero.
 */
export function subStepCount(dt: number): number {
  return Math.max(1, Math.ceil(dt / RACE_SUBSTEP_SEC));
}

/** Seeded xorshift32 — deterministic PRNG. */
function nextRand(state: number): [number, number] {
  let x = state | 0;
  x ^= x << 13;
  x ^= x >> 17;
  x ^= x << 5;
  return [x >>> 0, (x >>> 0) / 4294967296];
}

/** Mean bot FTP as a share of the player's, per difficulty. */
const DIFFICULTY_FTP_FACTOR: Record<RaceDifficulty, number> = {
  Easy: 0.88,
  Standard: 0.98,
  Hard: 1.08,
};

function clampSkill(skill: number): number {
  return Math.max(0, Math.min(100, Math.round(skill)));
}

/**
 * Deterministic bot field, drawn from the seed's PRNG stream. Stand-in for
 * `generateBotField` (plan Task 14); FTPs are the difficulty mean ±5% and
 * skills jitter ±10 around the baseline. The PRNG state is threaded so the
 * first tick continues the stream.
 */
function buildField(
  seed: number,
  difficulty: RaceDifficulty,
  playerFtp: number,
): {
  riderSkills: RacingSkills[];
  riderFtp: number[];
  botStates: (BotState | null)[];
  prngState: number;
} {
  const riderSkills: RacingSkills[] = new Array(RACE_FIELD_SIZE);
  const riderFtp: number[] = new Array(RACE_FIELD_SIZE);
  const botStates: (BotState | null)[] = new Array(RACE_FIELD_SIZE).fill(null);
  let prng = seed;

  for (let i = 0; i < RACE_FIELD_SIZE; i++) {
    if (i === PLAYER_START_SLOT) {
      riderSkills[i] = BASELINE_SKILLS;
      riderFtp[i] = playerFtp;
      continue;
    }

    let unit: number;
    [prng, unit] = nextRand(prng);
    const ftp = Math.round(
      playerFtp * DIFFICULTY_FTP_FACTOR[difficulty] * (1 + (unit - 0.5) * 0.1),
    );

    const skills: RacingSkills = { braking: 0, cornering: 0, drafting: 0, attacking: 0 };
    for (const trait of ["braking", "cornering", "drafting", "attacking"] as const) {
      [prng, unit] = nextRand(prng);
      skills[trait] = clampSkill(BASELINE_SKILLS[trait] + (unit - 0.5) * 20);
    }

    riderSkills[i] = skills;
    riderFtp[i] = ftp;
    botStates[i] = initBotState(skills, ftp, defaultBudgetConfig(ftp));
  }

  return { riderSkills, riderFtp, botStates, prngState: prng };
}

/** A field snapshot the attack and bot modules read. Player lap is `state.lap`. */
function fieldSnapshot(
  distances: number[],
  laps: number[],
  speeds: number[],
  attacking: boolean[],
  botStates: (BotState | null)[],
  playerIndex: number,
): RiderSnapshot[] {
  return distances.map((_, i) => ({
    index: i,
    distanceM: distances[i],
    lap: laps[i],
    speedMps: speeds[i],
    isPlayer: i === playerIndex,
    attacking: attacking[i],
    cracked: i === playerIndex ? false : (botStates[i]?.cracked ?? false),
  }));
}

function cumulativePositionM(
  distances: number[],
  laps: number[],
  index: number,
  lapDistanceM: number,
): number {
  return laps[index] * lapDistanceM + distances[index];
}

/** True when two riders are within `withinM` metres on the road. */
function ridersWithinM(
  distances: number[],
  laps: number[],
  a: number,
  b: number,
  lapDistanceM: number,
  withinM: number,
): boolean {
  const posA = cumulativePositionM(distances, laps, a, lapDistanceM);
  const posB = cumulativePositionM(distances, laps, b, lapDistanceM);
  return Math.abs(posA - posB) <= withinM;
}

/**
 * Live race order: finishers first by finish time, then riders still on
 * course by cumulative distance, descending.
 */
function computePositions(
  distances: number[],
  laps: number[],
  finishTimeSec: (number | null)[],
  lapDistanceM: number,
): number[] {
  const finished = finishTimeSec
    .map((t, i) => ({ i, t }))
    .filter((x): x is { i: number; t: number } => x.t !== null)
    .sort((a, b) => a.t - b.t)
    .map((x) => x.i);
  const unfinished = finishTimeSec
    .map((_, i) => i)
    .filter((i) => finishTimeSec[i] === null)
    .sort(
      (a, b) =>
        cumulativePositionM(distances, laps, b, lapDistanceM) -
        cumulativePositionM(distances, laps, a, lapDistanceM),
    );

  const positions = new Array<number>(finishTimeSec.length).fill(0);
  [...finished, ...unfinished].forEach((i, rank) => {
    positions[i] = rank + 1;
  });
  return positions;
}

export function initRaceState(
  seed: number,
  difficulty: RaceDifficulty,
  playerFtp: number,
  massKg: number,
): RaceRideState {
  const config = defaultBudgetConfig(playerFtp);
  const grid = makeRiderGrid(RACE_FIELD_SIZE, 2, PLAYER_START_SLOT);
  const { riderSkills, riderFtp, botStates, prngState } = buildField(
    seed,
    difficulty,
    playerFtp,
  );

  return {
    config,
    massKg,
    elapsedSec: 0,
    pausedSec: 0,
    wattSum: 0,
    maxWatts: 0,
    effort: initBudget(),
    distanceM: 0,
    speedMps: RACE_ROLLING_START_MPS,
    lap: 0,
    paused: false,
    status: "active",
    endReason: null,
    riderDistancesM: grid,
    riderLaps: new Array(RACE_FIELD_SIZE).fill(0),
    riderSpeedsMps: new Array(RACE_FIELD_SIZE).fill(RACE_ROLLING_START_MPS),
    riderFtp,
    riderSkills,
    botStates,
    attacking: new Array(RACE_FIELD_SIZE).fill(false),
    overThresholdSec: new Array(RACE_FIELD_SIZE).fill(0),
    underThresholdSec: new Array(RACE_FIELD_SIZE).fill(0),
    positions: new Array(RACE_FIELD_SIZE).fill(1),
    finishTimeSec: new Array(RACE_FIELD_SIZE).fill(null),
    playerIndex: PLAYER_START_SLOT,
    seed,
    prngState,
    difficulty,
  };
}

export function raceReducer(
  state: RaceRideState,
  action: RaceRideAction,
): RaceRideState {
  switch (action.type) {
    case "tick": {
      if (state.status === "ended") return state;
      if (state.paused) {
        return { ...state, pausedSec: state.pausedSec + action.dt };
      }

      const { watts, dt } = action;
      const subSteps = subStepCount(dt);
      const stepDt = dt / subSteps;
      const lapDistanceM = raceGeometry.lapDistanceM;

      const distances = [...state.riderDistancesM];
      const laps = [...state.riderLaps];
      laps[state.playerIndex] = state.lap; // canonical player lap
      const speeds = [...state.riderSpeedsMps];
      const finishTimeSec = [...state.finishTimeSec];
      const attacking = [...state.attacking];
      const skills = state.riderSkills;

      // 1. Tick every bot for this second. tickBot is a 1 Hz step — it draws
      //    one target-watts value held constant across the sub-steps.
      const botStates = [...state.botStates];
      const botWatts = new Array<number>(RACE_FIELD_SIZE);
      botWatts[state.playerIndex] = watts;
      let prng = state.prngState;
      const preTickField = fieldSnapshot(
        distances,
        laps,
        speeds,
        attacking,
        botStates,
        state.playerIndex,
      );
      for (let i = 0; i < RACE_FIELD_SIZE; i++) {
        if (i === state.playerIndex) continue;
        const bot = botStates[i];
        if (!bot) continue;
        const next = tickBot(bot, preTickField, prng);
        botStates[i] = next.bot;
        prng = next.prngState;
        botWatts[i] = next.bot.targetWatts;
      }

      // 2. Sub-step loop — braking, drafting, then physics per rider.
      for (let s = 0; s < subSteps; s++) {
        const elapsedAtStep = state.elapsedSec + (s + 1) * stepDt;
        for (let i = 0; i < RACE_FIELD_SIZE; i++) {
          if (laps[i] >= RACE_LAPS) continue; // parked on the line

          let speed = speeds[i];

          const corner = nextCornerEntry(raceGeometry, distances[i]);
          if (corner) {
            let aheadM = corner.distanceM - distances[i];
            if (aheadM < 0) aheadM += lapDistanceM; // wrapped to next lap
            if (aheadM <= brakingZoneLengthM(speed, skills[i].braking)) {
              speed = applyBraking(
                speed,
                speedCeilingForCorner(corner, skills[i].cornering),
                stepDt,
              );
            }
          }

          const gap = gapToRiderAheadM(distances, laps, i, lapDistanceM);
          const shelter = draftShelter(gap, skills[i].drafting);

          speed = advanceVirtualSpeed({
            watts: botWatts[i],
            gradePct: gradeAtDistance(raceGeometry, distances[i]),
            massKg: state.massKg,
            speedMps: speed,
            dt: stepDt,
            cwKgPerM: effectiveCw(skills[i].drafting, shelter),
          });
          speeds[i] = speed;

          distances[i] += speed * stepDt;
          if (distances[i] >= lapDistanceM) {
            distances[i] -= lapDistanceM;
            laps[i] += 1;
            if (laps[i] === RACE_LAPS) {
              distances[i] = lapDistanceM;
              finishTimeSec[i] = elapsedAtStep;
            }
          }
        }
      }

      // 3. Attack latch / release per rider.
      const overThresholdSec = [...state.overThresholdSec];
      const underThresholdSec = [...state.underThresholdSec];
      const field = fieldSnapshot(
        distances,
        laps,
        speeds,
        attacking,
        botStates,
        state.playerIndex,
      );
      for (let i = 0; i < RACE_FIELD_SIZE; i++) {
        const riderWatts = botWatts[i];
        const ftp = state.riderFtp[i];
        overThresholdSec[i] =
          riderWatts >= ftp * ATTACK_WATTS_PCT ? overThresholdSec[i] + dt : 0;
        underThresholdSec[i] =
          riderWatts < ftp * END_ATTACK_WATTS_PCT ? underThresholdSec[i] + dt : 0;

        if (attacking[i]) {
          if (endAttack(field[i], field, underThresholdSec[i])) {
            attacking[i] = false;
          }
        } else if (detectAttack(field[i], field, overThresholdSec[i])) {
          attacking[i] = true;
        }
      }

      // 4. Chase response — bots within the pack's reaction radius cover, and
      //    drop back to sitting in once no attack is near. Takes effect from
      //    the next tickBot draw.
      const attackingIndices = attacking
        .map((a, i) => (a ? i : -1))
        .filter((i) => i >= 0);
      for (let i = 0; i < RACE_FIELD_SIZE; i++) {
        if (i === state.playerIndex || attacking[i]) continue;
        const bot = botStates[i];
        if (!bot || bot.cracked) continue;
        const nearAttack = attackingIndices.some(
          (j) =>
            j !== i &&
            ridersWithinM(distances, laps, i, j, lapDistanceM, ATTACK_NEAR_M),
        );
        const tactical = nearAttack
          ? "covering"
          : bot.tactical === "covering"
            ? "sitting in"
            : bot.tactical;
        if (tactical !== bot.tactical) {
          botStates[i] = { ...bot, tactical };
        }
      }

      // 5. Ordering and finish.
      const positions = computePositions(
        distances,
        laps,
        finishTimeSec,
        lapDistanceM,
      );
      const playerLap = laps[state.playerIndex];
      const completed = playerLap >= RACE_LAPS;

      return {
        ...state,
        elapsedSec: state.elapsedSec + dt,
        wattSum: state.wattSum + watts * dt,
        maxWatts: Math.max(state.maxWatts, watts),
        effort: updateBudget(state.effort, watts, dt, state.config),
        speedMps: speeds[state.playerIndex],
        distanceM: distances[state.playerIndex],
        lap: playerLap,
        riderDistancesM: distances,
        riderLaps: laps,
        riderSpeedsMps: speeds,
        botStates,
        attacking,
        overThresholdSec,
        underThresholdSec,
        positions,
        finishTimeSec,
        prngState: prng,
        status: completed ? "ended" : state.status,
        endReason: completed ? "completed" : state.endReason,
        paused: completed ? false : state.paused,
      };
    }

    case "pause":
      if (state.status === "ended" || state.paused) return state;
      return { ...state, paused: true };

    case "resume":
      if (state.status === "ended" || !state.paused) return state;
      return { ...state, paused: false };

    case "end":
      if (state.status === "ended") return state;
      return { ...state, status: "ended", endReason: "abandoned", paused: false };

    default:
      return state;
  }
}

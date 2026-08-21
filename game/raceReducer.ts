import { botTargetWatts, INITIAL_BOT_MEMORY, tacticalPhase } from "@/game/botTactics";
import { advanceVirtualSpeed, SIM_CW_KG_PER_M } from "@/game/coursePhysics";
import { draftedCwKgPerM } from "@/game/drafting";
import { advanceGate, GATE_WALL_GRADE_PCT } from "@/game/speedGates";
import { defaultBudgetConfig, initBudget, updateBudget } from "@/game/effortBudget";
import { gapBetween } from "@/game/lapPosition";
import { NEUTRAL_ROLLOUT_M, NEUTRAL_ROLLOUT_SEC } from "@/game/neutralZone";
import {
  PLAYER_GRID_SLOT,
  RACE_LAPS,
  RACE_SUBSTEP_SEC,
  ROLLING_START_SPEED_MPS,
  generateField,
  gridStartDistanceM,
} from "@/game/raceFormat";
import { BASELINE_SKILLS } from "@/game/racingSkills";
import type {
  RaceAction,
  RaceDifficulty,
  RaceRider,
  RaceState,
  Track,
} from "@/utilities/types";
import { deriveTrack } from "@/tracks/derive";
import { THE_BLOCK } from "@/tracks/theBlock";

export interface InitRaceOptions {
  track: Track;
  playerFtp: number;
  massKg: number;
  difficulty: RaceDifficulty;
  seed: number;
  draftGainKappa: number;
}

export function initRaceState(opts: InitRaceOptions): RaceState {
  const { track, playerFtp, massKg, difficulty, seed, draftGainKappa } = opts;

  const player: RaceRider = {
    riderId: "player",
    name: "You",
    isPlayer: true,
    ftp: playerFtp,
    skills: BASELINE_SKILLS,
    matchCeiling: Number.POSITIVE_INFINITY,
    distanceM: gridStartDistanceM(PLAYER_GRID_SLOT) - NEUTRAL_ROLLOUT_M,
    speedMps: ROLLING_START_SPEED_MPS,
    watts: 0,
    effort: initBudget(),
    budget: defaultBudgetConfig(playerFtp),
    cracked: false,
    attacking: false,
    gate: null,
    finishTimeSec: null,
    lapTimesSec: [],
  };

  const bots = generateField(playerFtp, difficulty, seed).map<RaceRider>((spec) => ({
    riderId: spec.riderId,
    name: spec.name,
    isPlayer: false,
    ftp: spec.ftp,
    skills: spec.skills,
    matchCeiling: spec.matchCeiling,
    distanceM: gridStartDistanceM(spec.gridSlot) - NEUTRAL_ROLLOUT_M,
    speedMps: ROLLING_START_SPEED_MPS,
    watts: 0,
    effort: initBudget(),
    budget: defaultBudgetConfig(spec.ftp),
    cracked: false,
    attacking: false,
    gate: null,
    finishTimeSec: null,
    lapTimesSec: [],
  }));

  return {
    trackSlug: track.slug,
    lapDistanceM: track.lapDistanceM,
    laps: RACE_LAPS,
    difficulty,
    seed,
    rngCursor: 0,
    draftGainKappa,
    massKg,
    phase: "neutral",
    neutralRemainingSec: NEUTRAL_ROLLOUT_SEC,
    elapsedSec: 0,
    pausedSec: 0,
    paused: false,
    riders: [player, ...bots],
    botMemories: {},
    liveAttack: null,
    status: "active",
    endReason: null,
  };
}

function nearestAhead(state: RaceState, rider: RaceRider): RaceRider | null {
  let best: RaceRider | null = null;
  for (const other of state.riders) {
    if (other.riderId === rider.riderId) continue;
    if (other.distanceM <= rider.distanceM) continue;
    if (best === null || other.distanceM < best.distanceM) best = other;
  }
  return best;
}

export function gapAheadM(state: RaceState, riderId: string): number {
  const rider = state.riders.find((r) => r.riderId === riderId);
  if (!rider) return Number.POSITIVE_INFINITY;
  const ahead = nearestAhead(state, rider);
  return ahead ? gapBetween(ahead.distanceM, rider.distanceM) : Number.POSITIVE_INFINITY;
}

export function playerRider(state: RaceState): RaceRider {
  const player = state.riders.find((r) => r.isPlayer);
  if (!player) throw new Error("race has no player");
  return player;
}

export function standings(state: RaceState): RaceRider[] {
  return [...state.riders].sort((a, b) => {
    if (a.finishTimeSec !== null && b.finishTimeSec !== null) {
      return a.finishTimeSec - b.finishTimeSec;
    }
    if (a.finishTimeSec !== null) return -1;
    if (b.finishTimeSec !== null) return 1;
    return b.distanceM - a.distanceM;
  });
}

export function makeRaceReducer(track: Track) {
  return function raceReducer(state: RaceState, action: RaceAction): RaceState {
    switch (action.type) {
      case "pause":
        return { ...state, paused: true };
      case "resume":
        return { ...state, paused: false };
      case "end":
        return { ...state, status: "ended", endReason: action.reason };
      case "tick":
        return tick(track, state, action.watts, action.dtSec);
    }
  };
}

export const raceReducer = makeRaceReducer(deriveTrack(THE_BLOCK));

/**
 * One tick of the rolling neutral: everybody at one speed, nobody spending
 * anything. No physics, no cornering ceiling, no draft, no budget, no tactics —
 * a phase with no state to advance except position and the clock counting it
 * down.
 */
function rollNeutral(
  state: RaceState,
  playerWatts: number,
  dtSec: number
): RaceState {
  const riders = state.riders.map((rider) => ({
    ...rider,
    // The player's own watts, so the HUD reads live while they spin up; a bot
    // has nothing to show and nothing reads it before the line.
    watts: rider.isPlayer ? playerWatts : 0,
    speedMps: ROLLING_START_SPEED_MPS,
    distanceM: rider.distanceM + ROLLING_START_SPEED_MPS * dtSec,
  }));

  const neutralRemainingSec = Math.max(0, state.neutralRemainingSec - dtSec);

  return {
    ...state,
    riders,
    neutralRemainingSec,
    phase: neutralRemainingSec > 0 ? "neutral" : "racing",
  };
}

function tick(
  track: Track,
  state: RaceState,
  playerWatts: number,
  dtSec: number
): RaceState {
  if (state.status === "ended") return state;
  if (state.paused) return { ...state, pausedSec: state.pausedSec + dtSec };

  if (state.phase === "neutral") {
    // A tick straddling the line is split rather than rounded: at 30 km/h a
    // whole second is 8 m against a 2 m grid stagger.
    const neutralDt = Math.min(dtSec, state.neutralRemainingSec);
    const rolled = rollNeutral(state, playerWatts, neutralDt);
    const racingDt = dtSec - neutralDt;
    return racingDt > 0 ? tick(track, rolled, playerWatts, racingDt) : rolled;
  }

  const finishM = state.lapDistanceM * state.laps;
  const steps = Math.max(1, Math.round(dtSec / RACE_SUBSTEP_SEC));
  const stepSec = dtSec / steps;

  let riders = state.riders.map((rider) => ({
    ...rider,
    watts: rider.isPlayer
      ? playerWatts
      : botTargetWatts(
          rider,
          state,
          state.botMemories[rider.riderId] ?? INITIAL_BOT_MEMORY,
        ),
  }));

  let elapsedSec = state.elapsedSec;

  for (let step = 0; step < steps; step += 1) {
    const snapshot: RaceState = { ...state, riders };
    elapsedSec = state.elapsedSec + stepSec * (step + 1);

    riders = riders.map((rider) => {
      if (rider.finishTimeSec !== null) return rider;

      const ahead = nearestAhead(snapshot, rider);
      const gapM = ahead
        ? gapBetween(ahead.distanceM, rider.distanceM)
        : Number.POSITIVE_INFINITY;

      // The gate machine reads the position and speed already reached, then the
      // wall it decides on is what this step integrates against. Bots run these
      // exact lines: a bot that attacks into a corner carries the wall out the
      // other side, same as the player.
      const gate = advanceGate({
        track,
        gate: rider.gate,
        distanceM: rider.distanceM,
        speedMps: rider.speedMps,
        watts: rider.watts,
        massKg: state.massKg,
      });
      const wall = gate?.held ?? false;

      // Nothing clamps speed. The wall is the only brake in racing.
      const speedMps = advanceVirtualSpeed({
        watts: rider.watts,
        gradePct: wall ? GATE_WALL_GRADE_PCT : gradeFor(track, rider.distanceM),
        massKg: state.massKg,
        speedMps: rider.speedMps,
        dt: stepSec,
        cwKgPerM: wall ? SIM_CW_KG_PER_M : draftedCwKgPerM(gapM, rider.skills),
      });
      const distanceM = rider.distanceM + speedMps * stepSec;

      const lapsBefore = Math.floor(Math.max(0, rider.distanceM) / state.lapDistanceM);
      const lapsAfter = Math.floor(Math.max(0, distanceM) / state.lapDistanceM);
      const lapTimesSec =
        lapsAfter > lapsBefore && rider.distanceM >= 0
          ? [...rider.lapTimesSec, elapsedSec]
          : rider.lapTimesSec;

      const effort = updateBudget(rider.effort, rider.watts, stepSec, rider.budget);
      const finishTimeSec = distanceM >= finishM ? elapsedSec : null;

      return { ...rider, gate, speedMps, distanceM, effort, lapTimesSec, finishTimeSec };
    });
  }

  const player = riders.find((r) => r.isPlayer);
  const finished = player?.finishTimeSec !== null && player?.finishTimeSec !== undefined;

  const phase = tacticalPhase({ ...state, riders, elapsedSec }, state.botMemories);

  const withAttack = riders.map((rider) => ({
    ...rider,
    attacking:
      rider.isPlayer
        ? phase.liveAttack?.riderId === rider.riderId
        : rider.attacking ||
          (phase.memories[rider.riderId]?.state === "attacking") ||
          phase.liveAttack?.riderId === rider.riderId,
    cracked: rider.cracked || phase.memories[rider.riderId]?.state === "cracked",
  }));

  return {
    ...state,
    riders: withAttack,
    elapsedSec,
    botMemories: phase.memories,
    rngCursor: phase.rngCursor,
    liveAttack: phase.liveAttack,
    status: finished ? "ended" : state.status,
    endReason: finished ? "completed" : state.endReason,
  };
}

function gradeFor(track: Track, distanceM: number): number {
  const lapLocalM =
    distanceM - Math.floor(distanceM / track.lapDistanceM) * track.lapDistanceM;
  let gradePct = 0;
  for (const segment of track.segments) {
    if (lapLocalM >= segment.startM) gradePct = segment.gradePct;
    else break;
  }
  return gradePct;
}

import { botTargetWatts } from "@/game/botTactics";
import { brakeArmed, speedCeilingMps } from "@/game/cornering";
import { advanceVirtualSpeed } from "@/game/coursePhysics";
import { draftedCwKgPerM } from "@/game/drafting";
import { defaultBudgetConfig, initBudget, updateBudget } from "@/game/effortBudget";
import { gapBetween } from "@/game/lapPosition";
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
  /** Minted at the impure edge — the setup screen — and never generated here. */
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
    distanceM: gridStartDistanceM(PLAYER_GRID_SLOT),
    speedMps: ROLLING_START_SPEED_MPS,
    watts: 0,
    effort: initBudget(),
    budget: defaultBudgetConfig(playerFtp),
    cracked: false,
    attacking: false,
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
    distanceM: gridStartDistanceM(spec.gridSlot),
    speedMps: ROLLING_START_SPEED_MPS,
    watts: 0,
    effort: initBudget(),
    budget: defaultBudgetConfig(spec.ftp),
    cracked: false,
    attacking: false,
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
    elapsedSec: 0,
    pausedSec: 0,
    paused: false,
    riders: [player, ...bots],
    status: "active",
    endReason: null,
  };
}

/** The rider immediately ahead, or `null` at the front of the race. */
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

/** Finishers by time, then everyone still on the road by distance covered. */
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

/**
 * The track is not carried in state — it is derived from an authored constant
 * and would bloat every snapshot. The reducer is called through a closure that
 * binds it, so `game/` still takes all its input as parameters.
 */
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

/** The Block is the only track in the slice. */
export const raceReducer = makeRaceReducer(deriveTrack(THE_BLOCK));

function tick(
  track: Track,
  state: RaceState,
  playerWatts: number,
  dtSec: number
): RaceState {
  if (state.status === "ended") return state;
  if (state.paused) return { ...state, pausedSec: state.pausedSec + dtSec };

  const finishM = state.lapDistanceM * state.laps;
  const steps = Math.max(1, Math.round(dtSec / RACE_SUBSTEP_SEC));
  const stepSec = dtSec / steps;

  // Watts are held constant across the sub-steps of a tick: the trainer reports
  // at ~1 Hz, and interpolating would be inventing data. The fidelity we do want
  // — corner entry, exit, draft gaps to a tenth of a second — lives in the
  // integrator, not in the sample rate.
  let riders = state.riders.map((rider) => ({
    ...rider,
    watts: rider.isPlayer ? playerWatts : botTargetWatts(rider, state),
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

      const gradePct = gradeFor(track, rider.distanceM);
      const nextSpeed = advanceVirtualSpeed({
        watts: rider.watts,
        gradePct,
        massKg: state.massKg,
        speedMps: rider.speedMps,
        dt: stepSec,
        cwKgPerM: draftedCwKgPerM(gapM, rider.skills),
      });

      // The ceiling is the model's, and watts cannot buy through it. The grade
      // spike written to the trainer only makes the wall felt; if the write is
      // late or lost, the race is still correct.
      const ceiling = speedCeilingMps(track, rider.skills, rider.distanceM, rider.speedMps);
      const speedMps = Math.min(nextSpeed, ceiling);
      const distanceM = rider.distanceM + speedMps * stepSec;

      const lapsBefore = Math.floor(Math.max(0, rider.distanceM) / state.lapDistanceM);
      const lapsAfter = Math.floor(Math.max(0, distanceM) / state.lapDistanceM);
      const lapTimesSec =
        lapsAfter > lapsBefore && rider.distanceM >= 0
          ? [...rider.lapTimesSec, elapsedSec]
          : rider.lapTimesSec;

      const effort = updateBudget(rider.effort, rider.watts, stepSec, rider.budget);
      const finishTimeSec = distanceM >= finishM ? elapsedSec : null;

      return { ...rider, speedMps, distanceM, effort, lapTimesSec, finishTimeSec };
    });
  }

  const player = riders.find((r) => r.isPlayer);
  const finished = player?.finishTimeSec !== null && player?.finishTimeSec !== undefined;

  return {
    ...state,
    riders,
    elapsedSec,
    // Consume no randomness here. The tactical phase in Task 13 owns the cursor,
    // and it runs once per 1 Hz tick after the sub-steps — so changing
    // RACE_SUBSTEP_SEC must never change the roll stream.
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

// game/raceHarness.ts
import { COVER_GAP_M, COVER_PCT_FTP, SIT_IN_PCT_FTP } from "@/game/botTactics";
import { toMatches } from "@/game/effortBudget";
import { RACE_FIELD_SIZE, RACE_LAPS } from "@/game/raceFormat";
import {
  gapAheadM,
  initRaceState,
  makeRaceReducer,
  playerRider,
  standings,
} from "@/game/raceReducer";
import { deriveTrack } from "@/tracks/derive";
import { THE_BLOCK } from "@/tracks/theBlock";
import type { RaceDifficulty, RaceState } from "@/utilities/types";

const track = deriveTrack(THE_BLOCK);
const reducer = makeRaceReducer(track);

const HARNESS_PLAYER_FTP = 250;
const HARNESS_MASS_KG = 93;
/** Ample: the race ends when the player crosses, this only stops a runaway. */
const MAX_TICKS = 3600;

/**
 * The policy the difficulty bands are judged against. It does exactly what a
 * competent player does and no more: hold the wheel, cover when the gap opens
 * past the threshold bots use, and spend toward but not through a match budget.
 *
 * It reads only what a player can see — its own gap, lap and burn. It never
 * reads a bot's FTP, skills or state. A harness that cheats proves nothing.
 */
export function competentPlayerWatts(state: RaceState): number {
  const player = playerRider(state);
  const gapM = gapAheadM(state, player.riderId);
  const matchesSpent = toMatches(player.effort.burnedJ, player.budget);
  const lapsDone = Math.max(0, player.distanceM) / state.lapDistanceM;

  // Budget: six matches across the race, saved for the closing lap.
  const budgetSpent = matchesSpent >= 6 * Math.max(0.2, lapsDone / RACE_LAPS);

  if (gapM === Number.POSITIVE_INFINITY) {
    return player.ftp * (SIT_IN_PCT_FTP / 100); // on the front, no one to follow
  }
  if (gapM > COVER_GAP_M && !budgetSpent) {
    return player.ftp * (COVER_PCT_FTP / 100);
  }
  return player.ftp * (SIT_IN_PCT_FTP / 100);
}

export function simulateRace(
  difficulty: RaceDifficulty,
  seed: number
): { finishPosition: number; fieldSize: number } {
  let state = initRaceState({
    track,
    playerFtp: HARNESS_PLAYER_FTP,
    massKg: HARNESS_MASS_KG,
    difficulty,
    seed,
    draftGainKappa: 1, // wire-only; irrelevant headless, pinned so it cannot drift
  });

  for (let tick = 0; tick < MAX_TICKS && state.status === "active"; tick += 1) {
    state = reducer(state, {
      type: "tick",
      watts: competentPlayerWatts(state),
      dtSec: 1,
    });
  }

  const placed = standings(state);
  return {
    finishPosition: placed.findIndex((r) => r.isPlayer) + 1,
    fieldSize: RACE_FIELD_SIZE,
  };
}

/** Count of finishes by 1-based position, across a set of seeds. */
export function finishHistogram(
  difficulty: RaceDifficulty,
  seeds: number[]
): number[] {
  const histogram = new Array<number>(RACE_FIELD_SIZE).fill(0);
  for (const seed of seeds) {
    histogram[simulateRace(difficulty, seed).finishPosition - 1] += 1;
  }
  return histogram;
}

import { RACE_LAPS } from "@/game/raceFormat";
import { raceGeometry } from "@/game/raceReducer";
import type { RaceRideState, RaceResult, RideCommit } from "@/utilities/types";

/** The signature a race outcome is catalogued under. Mirrors `course:`. */
export function raceSignature(seed: number): string {
  return `race:${seed}`;
}

function cumulativePositionM(
  distances: number[],
  laps: number[],
  index: number,
  lapDistanceM: number,
): number {
  return laps[index] * lapDistanceM + distances[index];
}

/**
 * Final race order: finishers first by finish time, then riders still on
 * course by cumulative distance, descending. Mirrors the reducer's live
 * `computePositions` so a commit can never disagree with the last screen.
 */
function finishPositions(
  state: RaceRideState,
  lapDistanceM: number,
): number[] {
  const finished = state.finishTimeSec
    .map((t, i) => ({ i, t }))
    .filter((x): x is { i: number; t: number } => x.t !== null)
    .sort((a, b) => a.t - b.t)
    .map((x) => x.i);
  const unfinished = state.finishTimeSec
    .map((_, i) => i)
    .filter((i) => state.finishTimeSec[i] === null)
    .sort(
      (a, b) =>
        cumulativePositionM(
          state.riderDistancesM,
          state.riderLaps,
          b,
          lapDistanceM,
        ) -
        cumulativePositionM(
          state.riderDistancesM,
          state.riderLaps,
          a,
          lapDistanceM,
        ),
    );

  const positions = new Array<number>(state.finishTimeSec.length).fill(0);
  [...finished, ...unfinished].forEach((i, rank) => {
    positions[i] = rank + 1;
  });
  return positions;
}

/** The player's cumulative distance. A finished rider sits past the line. */
function playerDistanceM(
  state: RaceRideState,
  lapDistanceM: number,
): number {
  const laps = state.riderLaps[state.playerIndex] ?? 0;
  if (laps >= RACE_LAPS) {
    return Math.round(RACE_LAPS * lapDistanceM);
  }
  return Math.round(laps * lapDistanceM + state.riderDistancesM[state.playerIndex]);
}

/**
 * Flatten a finished race into the payload the persistence layer writes, so
 * `services/` never depends on reducer internals.
 *
 * A race has no intervals, so like a course ride it stores no records, never
 * cracks, and must not feed the capacity model — hence `freeRide`. `RacingSkills`
 * stays in `game/`: replay reconstructs it from the serialized `botState`.
 */
export function buildRaceCommit(
  state: RaceRideState,
  nowMs: number,
): { commit: RideCommit; result: RaceResult } {
  const completed = state.endReason === "completed";
  const playerIndex = state.playerIndex;
  const lapDistanceM = raceGeometry.lapDistanceM;
  const positions = finishPositions(state, lapDistanceM);

  const riders = state.riderFtp.map((ftp, i) => ({
    name: i === playerIndex ? "You" : `Bot ${i + 1}`,
    isPlayer: i === playerIndex,
    finishPosition: positions[i],
    finishTimeSec:
      state.finishTimeSec[i] === null
        ? null
        : Math.round(state.finishTimeSec[i]!),
    ftp,
    botState: state.botStates[i] ? JSON.stringify(state.botStates[i]) : null,
  }));

  const result: RaceResult = {
    finishPosition: positions[playerIndex],
    fieldSize: riders.length,
    lapTimesSec: [],
    riders,
  };

  const commit: RideCommit = {
    rideId: `race-${state.seed}`,
    workoutSignature: raceSignature(state.seed),
    workoutName: "Race",
    endedAtMs: nowMs,
    ftpAtRide: state.riderFtp[playerIndex],
    totalBurnJ: state.effort.burnedJ,
    peakBurnJ: state.effort.peakBurnedJ,
    cracked: false,
    burnAtCrackJ: null,
    crackAtElapsedSec: null,
    pausedSec: state.pausedSec,
    elapsedSec: state.elapsedSec,
    distanceM: playerDistanceM(state, lapDistanceM),
    endReason: state.endReason ?? "abandoned",
    records: [],
    countsAsCompletedRide: completed,
    freeRide: true,
  };

  return { commit, result };
}

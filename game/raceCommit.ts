import { RACE_SIGNATURE_PREFIX } from "@/game/raceFormat";
import { standings } from "@/game/raceReducer";
import type { BuildRideCommitOptions } from "@/game/types";
import type { RaceResult, RaceRiderResult, RaceState, RideCommit } from "@/utilities/types";

const MIN_RIDE_SEC = 300;

export function raceSignature(trackId: string): string {
  return `${RACE_SIGNATURE_PREFIX}${trackId}`;
}

export function buildRaceCommit(
  state: RaceState,
  options: BuildRideCommitOptions
): RideCommit {
  const player = state.riders.find((r) => r.isPlayer);
  const placed = standings(state);
  const playerPosition = placed.findIndex((r) => r.isPlayer) + 1;

  const riderResults: RaceRiderResult[] = placed.map((rider, i) => ({
    riderId: rider.riderId,
    name: rider.name,
    isPlayer: rider.isPlayer,
    position: i + 1,
    finishTimeSec: rider.finishTimeSec,
    ftp: rider.ftp,
    cracked: rider.cracked,
  }));

  const raceResult: RaceResult = {
    trackId: state.trackSlug,
    laps: state.laps,
    fieldSize: state.riders.length,
    difficulty: state.difficulty,
    seed: state.seed,
    draftGainKappa: state.draftGainKappa,
    finishPosition: playerPosition,
    finishTimeSec: player?.finishTimeSec ?? null,
    lapTimesSec: player?.lapTimesSec ?? [],
    riders: riderResults,
  };

  return {
    rideId: options.rideId,
    workoutSignature: raceSignature(state.trackSlug),
    workoutName: state.trackSlug,
    endedAtMs: options.endedAtMs,
    ftpAtRide: options.ftpAtRide,
    totalBurnJ: player?.effort.burnedJ ?? 0,
    peakBurnJ: player?.effort.peakBurnedJ ?? 0,
    cracked: false,
    burnAtCrackJ: null,
    crackAtElapsedSec: null,
    pausedSec: state.pausedSec,
    elapsedSec: state.elapsedSec,
    distanceM: options.distanceM,
    endReason: (state.endReason as "completed" | "abandoned") ?? "abandoned",
    records: [],
    countsAsCompletedRide:
      state.endReason === "completed" && state.elapsedSec >= MIN_RIDE_SEC,
    freeRide: true,
    raceResult,
  };
}

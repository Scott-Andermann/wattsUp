import { estimateCapacity } from "@/game/capacity";
import { isOneShot, offerCards } from "@/game/runCards";
import { DRAFT_WINDOW_SEC, MAIN_ROOM_COUNT, roomBlock, WARMUP_SEC } from "@/game/runFormat";
import { simulateRun } from "@/game/runHarness";
import { HOLD_SEC } from "@/game/runRooms";
import { runReducer } from "@/game/runReducer";
import {
  MIN_COUNTED_RUN_SEC,
  RUN_NAME,
  RUN_SIGNATURE,
  bestRunScore,
  buildRunCommit,
  isNewBest,
} from "@/game/runCommit";
import { FTP, MASS_KG, makeRunState, rideRun, seedWhere } from "@/game/testing/helpers";
import type { RideOutcome, RunResult, RunState, StoredRideOutcome } from "@/utilities/types";

const options = { rideId: "run-1", endedAtMs: 600_000, ftpAtRide: 250, distanceM: 9000 };

/** Inside the Hold band at FTP 250. */
const IN_BAND = 230;

/**
 * The whole main run ridden by the harness's competent rider, every draft
 * window left to auto-pick, then End at the finish and Done.
 */
function completedRun(): RunState {
  const atFinish = simulateRun({ seed: 77, ftp: FTP, massKg: MASS_KG, maxRooms: MAIN_ROOM_COUNT });
  return runReducer(atFinish, { type: "done" });
}

/**
 * A main run that opens on three 240 s sim rooms, Holds and Climbs, which 230 W
 * clears, and whose first two windows, untapped, take cards the hand keeps.
 */
const LONG_OPENING_SEED = seedWhere(
  (s) =>
    roomBlock(s, 0)
      .slice(0, 3)
      .every((kind) => kind === "hold" || kind === "climb") &&
    [0, 1].every((draft) => !isOneShot(offerCards(s, draft, false)[0])),
);

/** Two rooms and their draft windows ridden, End mid-room 3, then Done. */
function endedEarly(): RunState {
  const mid = rideRun(makeRunState({ seed: LONG_OPENING_SEED }), IN_BAND, WARMUP_SEC + 2 * (HOLD_SEC + DRAFT_WINDOW_SEC) + 60);
  return runReducer(runReducer(mid, { type: "end" }), { type: "done" });
}

describe("buildRunCommit", () => {
  it("pins the 300 s tally minimum", () => {
    expect(MIN_COUNTED_RUN_SEC).toBe(300);
  });

  it("saves the ride as a run named Run, with no effort records", () => {
    const commit = buildRunCommit(completedRun(), options);
    expect(RUN_SIGNATURE).toBe("run");
    expect(RUN_NAME).toBe("Run");
    expect(commit.workoutSignature).toBe(RUN_SIGNATURE);
    expect(commit.workoutName).toBe(RUN_NAME);
    expect(commit.records).toEqual([]);
    expect(commit.freeRide).toBe(true);
    expect(commit.rideId).toBe("run-1");
    expect(commit.endedAtMs).toBe(600_000);
    expect(commit.ftpAtRide).toBe(250);
    expect(commit.distanceM).toBe(9000);
  });

  it("mirrors the run into its result", () => {
    const state = endedEarly();
    const result = buildRunCommit(state, options).runResult;
    expect(result).toEqual<RunResult>({
      seed: LONG_OPENING_SEED,
      score: state.score,
      scoreAtFinish: null,
      roomsRidden: 3,
      roomsCleared: 2,
      endCause: "rider-ended",
      // Both windows ran out untapped, so each took its first offered card.
      cards: [offerCards(LONG_OPENING_SEED, 0, false)[0], offerCards(LONG_OPENING_SEED, 1, false)[0]],
      rooms: state.rooms,
    });
    expect(result?.rooms.map((r) => r.score)).toEqual(state.rooms.map((r) => r.score));
  });

  it("records the score at the finish of a completed run", () => {
    const state = completedRun();
    const result = buildRunCommit(state, options).runResult!;
    expect(result.seed).toBe(77);
    expect(result.scoreAtFinish).toBe(state.score);
    expect(result.roomsRidden).toBe(MAIN_ROOM_COUNT);
    expect(result.roomsCleared).toBe(MAIN_ROOM_COUNT);
    expect(result.endCause).toBe("rider-ended");
  });

  it("saves a run that cracked out of endless as completed, with endless-crack", () => {
    const atCrack = simulateRun({
      seed: 77,
      ftp: FTP,
      massKg: MASS_KG,
      maxRooms: 20,
      watts: (s) => s.ftp * 0.85,
    });
    const commit = buildRunCommit(runReducer(atCrack, { type: "done" }), options);
    expect(commit.endReason).toBe("completed");
    expect(commit.cracked).toBe(false);
    expect(commit.runResult?.endCause).toBe("endless-crack");
    expect(commit.runResult?.roomsRidden).toBeGreaterThan(MAIN_ROOM_COUNT);
  });

  it("is completed exactly when the finish was reached", () => {
    expect(buildRunCommit(completedRun(), options).endReason).toBe("completed");
    expect(buildRunCommit(endedEarly(), options).endReason).toBe("abandoned");
    // Ended after the finish: still completed.
    const pastFinish = makeRunState({ status: "ended", scoreAtFinish: 500, endCause: "rider-ended" });
    expect(buildRunCommit(pastFinish, options).endReason).toBe("completed");
  });

  it("counts toward the tally only when completed and at least 300 s", () => {
    const completed = (elapsedSec: number) =>
      makeRunState({ status: "ended", scoreAtFinish: 100, elapsedSec });
    expect(buildRunCommit(completed(300), options).countsAsCompletedRide).toBe(true);
    expect(buildRunCommit(completed(299), options).countsAsCompletedRide).toBe(false);
    const abandonedLong = makeRunState({ status: "ended", scoreAtFinish: null, elapsedSec: 3600 });
    expect(buildRunCommit(abandonedLong, options).countsAsCompletedRide).toBe(false);
  });

  it("carries the run's own clock", () => {
    const state = makeRunState({ status: "ended", elapsedSec: 1234, pausedSec: 56 });
    const commit = buildRunCommit(state, options);
    expect(commit.elapsedSec).toBe(1234);
    expect(commit.pausedSec).toBe(56);
  });

  it("saves the run's burn: the running total and its peak", () => {
    const state = makeRunState({ status: "ended", effort: { burnedJ: 1200, peakBurnedJ: 8000 } });
    const commit = buildRunCommit(state, options);
    expect(commit.totalBurnJ).toBe(1200);
    expect(commit.peakBurnJ).toBe(8000);
  });

  it("records no crack, however the rooms went", () => {
    const commit = buildRunCommit(endedEarly(), options);
    expect(commit.cracked).toBe(false);
    expect(commit.burnAtCrackJ).toBeNull();
    expect(commit.crackAtElapsedSec).toBeNull();
  });

  it("leaves the capacity bracket unchanged", () => {
    const nowMs = options.endedAtMs;
    const workout: RideOutcome = {
      rideId: "w1",
      endedAtMs: nowMs - 1000,
      ftpAtRide: 250,
      totalBurnJ: 40_000,
      cracked: true,
      burnAtCrackJ: 40_000,
      endReason: "abandoned",
    };
    const run = buildRunCommit(endedEarly(), options);
    expect(estimateCapacity([run, workout], nowMs)).toEqual(estimateCapacity([workout], nowMs));
  });
});

describe("bestRunScore", () => {
  const outcome = (rideId: string, runScore?: number): StoredRideOutcome => ({
    rideId,
    workoutSignature: runScore === undefined ? "abcd1234" : RUN_SIGNATURE,
    endedAtMs: 0,
    ftpAtRide: 250,
    totalBurnJ: 0,
    peakBurnJ: 0,
    cracked: false,
    burnAtCrackJ: null,
    crackAtElapsedSec: null,
    pausedSec: 0,
    elapsedSec: 600,
    endReason: "completed",
    ...(runScore === undefined
      ? {}
      : {
          runResult: {
            seed: 1,
            score: runScore,
            scoreAtFinish: null,
            roomsRidden: 1,
            roomsCleared: 0,
            endCause: "rider-ended",
            cards: [],
            rooms: [],
          },
        }),
  });

  it("is none when there are no runs", () => {
    expect(bestRunScore([])).toBeNull();
    expect(bestRunScore([outcome("w1"), outcome("w2")])).toBeNull();
  });

  it("is the highest run score, ignoring rides without a run result", () => {
    expect(bestRunScore([outcome("r1", 420), outcome("w1"), outcome("r2", 910), outcome("r3", 0)])).toBe(910);
  });
});

describe("isNewBest", () => {
  it("only when the score beats the personal best", () => {
    expect(isNewBest(501, 500)).toBe(true);
    expect(isNewBest(500, 500)).toBe(false);
    expect(isNewBest(499, 500)).toBe(false);
  });

  it("never without a personal best to beat", () => {
    expect(isNewBest(500, null)).toBe(false);
  });
});

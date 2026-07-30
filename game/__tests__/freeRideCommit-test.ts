import { defaultBudgetConfig } from "@/game/effortBudget";
import {
  buildFreeRideCommit,
  FREE_RIDE_NAME,
  FREE_RIDE_SIGNATURE,
  MIN_COUNTED_FREE_RIDE_SEC,
} from "@/game/freeRideCommit";
import { freeRideReducer, initFreeRideState } from "@/game/freeRideReducer";
import type { FreeRideState } from "@/utilities/types";

const FTP = 250;
const NOW = 1_700_000_000_000;
const options = {
  rideId: "free-1",
  ftpAtRide: FTP,
  endedAtMs: NOW,
  distanceM: 8_400,
};

const ride = (watts: number, seconds: number): FreeRideState => {
  let state = initFreeRideState(defaultBudgetConfig(FTP));
  for (let i = 0; i < seconds; i++) {
    state = freeRideReducer(state, { type: "tick", watts, dt: 1 });
  }
  return freeRideReducer(state, { type: "end" });
};

describe("buildFreeRideCommit", () => {
  it("labels the ride so History can name it", () => {
    const commit = buildFreeRideCommit(ride(200, 600), options);
    expect(commit.freeRide).toBe(true);
    expect(commit.workoutName).toBe(FREE_RIDE_NAME);
    expect(commit.workoutSignature).toBe(FREE_RIDE_SIGNATURE);
  });

  it("reports a completed ride, because ending one is not abandoning it", () => {
    const commit = buildFreeRideCommit(ride(200, 600), options);
    expect(commit.endReason).toBe("completed");
  });

  it("never cracks, because there is no target to fall short of", () => {
    const commit = buildFreeRideCommit(ride(50, 600), options);
    expect(commit.cracked).toBe(false);
    expect(commit.burnAtCrackJ).toBeNull();
    expect(commit.crackAtElapsedSec).toBeNull();
  });

  it("writes no effort records", () => {
    expect(buildFreeRideCommit(ride(400, 600), options).records).toEqual([]);
  });

  it("carries the burn totals and ride identity", () => {
    const commit = buildFreeRideCommit(ride(FTP + 100, 60), options);
    expect(commit.rideId).toBe("free-1");
    expect(commit.ftpAtRide).toBe(FTP);
    expect(commit.endedAtMs).toBe(NOW);
    expect(commit.totalBurnJ).toBeGreaterThan(0);
    expect(commit.peakBurnJ).toBeGreaterThanOrEqual(commit.totalBurnJ);
  });

  it("does not count toward the tally one second short of the threshold", () => {
    const commit = buildFreeRideCommit(
      ride(200, MIN_COUNTED_FREE_RIDE_SEC - 1),
      options
    );
    expect(commit.elapsedSec).toBe(MIN_COUNTED_FREE_RIDE_SEC - 1);
    expect(commit.countsAsCompletedRide).toBe(false);
  });

  it("counts toward the tally exactly at the threshold", () => {
    const commit = buildFreeRideCommit(
      ride(200, MIN_COUNTED_FREE_RIDE_SEC),
      options
    );
    expect(commit.countsAsCompletedRide).toBe(true);
  });

  it("excludes paused time from the threshold", () => {
    let state = initFreeRideState(defaultBudgetConfig(FTP));
    for (let i = 0; i < 120; i++) {
      state = freeRideReducer(state, { type: "tick", watts: 200, dt: 1 });
    }
    state = freeRideReducer(state, { type: "pause" });
    for (let i = 0; i < 600; i++) {
      state = freeRideReducer(state, { type: "tick", watts: 0, dt: 1 });
    }
    state = freeRideReducer(state, { type: "end" });

    const commit = buildFreeRideCommit(state, options);
    expect(commit.elapsedSec).toBe(120);
    expect(commit.pausedSec).toBe(600);
    expect(commit.countsAsCompletedRide).toBe(false);
  });

  it("carries the distance the recorder measured", () => {
    const commit = buildFreeRideCommit(ride(200, 600), options);
    expect(commit.distanceM).toBe(8_400);
  });
});

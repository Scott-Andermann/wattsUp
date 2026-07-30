import {
  FTP,
  ride,
  STAGE_2X60,
  STAGE_DUPLICATE_2X60,
  startRide,
} from "@/game/testing/helpers";
import { buildRideCommit } from "@/game/rideCommit";
import { rideReducer } from "@/game/rideReducer";
import type { RideState } from "@/utilities/types";

const NOW = 1_700_000_000_000;

const start = (prs: Record<string, number> = {}): RideState =>
  startRide(STAGE_2X60, prs);

const options = {
  rideId: "ride-1",
  ftpAtRide: FTP,
  endedAtMs: NOW,
  distanceM: 12_345,
};

describe("buildRideCommit", () => {
  it("carries the workout signature and stored FTP", () => {
    const commit = buildRideCommit(ride(start(), 300, 300), options);
    expect(commit.workoutSignature).toBe(STAGE_2X60.workoutSignature);
    expect(commit.ftpAtRide).toBe(FTP);
    expect(commit.endedAtMs).toBe(NOW);
  });

  it("reports the burn totals", () => {
    const commit = buildRideCommit(ride(start(), 350, 300), options);
    expect(commit.totalBurnJ).toBeGreaterThan(0);
    expect(commit.peakBurnJ).toBeGreaterThanOrEqual(commit.totalBurnJ);
  });

  it("reports a clean completion", () => {
    // Must ride ON target (350W). At 300W the rider is >10% under the work
    // landmarks' 350W target, so the detector latches a crack after 30s and
    // this would not be a clean completion at all.
    const commit = buildRideCommit(ride(start(), 350, 300), options);
    expect(commit.endReason).toBe("completed");
    expect(commit.cracked).toBe(false);
    expect(commit.burnAtCrackJ).toBeNull();
  });

  it("includes only the set results that beat their record", () => {
    const commit = buildRideCommit(ride(start({ "2x60": 999 }), 300, 300), options);
    expect(commit.records).toEqual([]);
  });

  it("includes a record-beating result", () => {
    const commit = buildRideCommit(ride(start({ "2x60": 100 }), 300, 300), options);
    expect(commit.records).toEqual([{ patternKey: "2x60", bestAvgWatts: 300 }]);
  });

  it("sets workoutName to the default ride label", () => {
    expect(buildRideCommit(ride(start(), 300, 300), options).workoutName).toBe(
      "default ride"
    );
  });

  it("counts a completed ride toward the rides counter", () => {
    expect(buildRideCommit(ride(start(), 300, 300), options).countsAsCompletedRide).toBe(true);
  });

  it("does not count an abandoned ride toward the rides counter", () => {
    const state = rideReducer(ride(start(), 300, 100), {
      type: "end",
      reason: "abandoned",
    });
    expect(buildRideCommit(state, options).countsAsCompletedRide).toBe(false);
  });

  it("carries the crack metadata through", () => {
    const state = rideReducer(ride(start(), 300, 100), { type: "end", reason: "cracked" });
    const commit = buildRideCommit(state, options);
    expect(commit.cracked).toBe(true);
    expect(commit.burnAtCrackJ).not.toBeNull();
    expect(commit.crackAtElapsedSec).not.toBeNull();
  });

  it("reports paused time", () => {
    let state = rideReducer(start(), { type: "pause" });
    state = ride(state, 0, 45);
    expect(buildRideCommit(state, options).pausedSec).toBe(45);
  });

  it("reports elapsed ride time", () => {
    expect(buildRideCommit(ride(start(), 300, 180), options).elapsedSec).toBe(180);
  });

  it("dedupes records to one entry per patternKey, keeping the higher value", () => {
    let state = startRide(STAGE_DUPLICATE_2X60);
    state = ride(state, 150, 60); // warmup
    state = ride(state, 400, 60); // 2x60 rep 1 (first set)
    state = ride(state, 150, 60); // recovery
    state = ride(state, 400, 60); // 2x60 rep 2 (first set) -> avg 400, isNewPR
    state = ride(state, 300, 120); // 1x120 -> avg 300, isNewPR
    state = ride(state, 500, 60); // 2x60 rep 1 (second set)
    state = ride(state, 150, 60); // recovery
    state = ride(state, 500, 60); // 2x60 rep 2 (second set) -> avg 500, isNewPR

    const commit = buildRideCommit(state, options);
    const twoBySixty = commit.records.filter((r) => r.patternKey === "2x60");
    expect(twoBySixty).toHaveLength(1);
    expect(twoBySixty[0].bestAvgWatts).toBe(500);
    expect(commit.records).toHaveLength(2);
  });

  it("carries the distance the recorder measured", () => {
    // Distance comes from the recorder, not the reducer: no game rule reads it.
    const commit = buildRideCommit(ride(start(), 300, 300), options);
    expect(commit.distanceM).toBe(12_345);
  });
});

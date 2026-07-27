import { FTP, ride, STAGE_2X60, startRide } from "@/game/testing/helpers";
import { buildRideCommit } from "@/game/rideCommit";
import { rideReducer, type RideState } from "@/game/rideReducer";

const NOW = 1_700_000_000_000;

const start = (prs: Record<string, number> = {}): RideState =>
  startRide(STAGE_2X60, prs);

const options = { rideId: "ride-1", ftpAtRide: FTP, endedAtMs: NOW };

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
});

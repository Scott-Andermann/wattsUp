import { FTP, ride, STAGE_2X60, startRide } from "@/game/testing/helpers";
import { rideReducer, type RideState } from "@/game/rideReducer";
import {
  selectCracked,
  selectCurrentLandmark,
  selectMatchesBurned,
  selectNeedsCrackConfirmation,
  selectNewPRs,
  selectPaused,
  selectStoryProgressPct,
} from "@/game/selectors";
import { generateStage } from "@/game/storyGenerator";

const start = (): RideState => startRide(STAGE_2X60);

describe("selectCurrentLandmark", () => {
  it("returns the landmark in progress", () => {
    expect(selectCurrentLandmark(start())?.index).toBe(0);
  });

  it("returns null once the ride has ended", () => {
    expect(selectCurrentLandmark(ride(start(), 200, 300))).toBeNull();
  });
});

describe("selectStoryProgressPct", () => {
  it("is 0 at the start", () => {
    expect(selectStoryProgressPct(start())).toBe(0);
  });

  it("tracks elapsed time against total stage duration", () => {
    expect(selectStoryProgressPct(ride(start(), 200, 150))).toBeCloseTo(50, 5);
  });

  it("caps at 100", () => {
    expect(selectStoryProgressPct(ride(start(), 200, 300))).toBe(100);
  });

  it("is 0 for an empty stage rather than NaN", () => {
    expect(selectStoryProgressPct(startRide(generateStage([], FTP)))).toBe(0);
  });
});

describe("selectMatchesBurned", () => {
  it("is 0 before any supra-threshold work", () => {
    expect(selectMatchesBurned(start())).toBe(0);
  });

  it("converts burned joules into whole matches", () => {
    // joulesPerMatch = 250 * 20 = 5000. 100W over for 300s = 30000 J = 6 matches.
    const state = ride(start(), 350, 300);
    expect(selectMatchesBurned(state)).toBe(6);
  });
});

describe("selectPaused / selectCracked", () => {
  it("reports the pause state", () => {
    expect(selectPaused(rideReducer(start(), { type: "pause" }))).toBe(true);
  });

  it("reports the crack state", () => {
    expect(selectCracked(start())).toBe(false);
  });
});

describe("selectNeedsCrackConfirmation", () => {
  it("is false while the ride is active", () => {
    let state = ride(start(), 150, 60);
    state = ride(state, 200, 30);
    expect(state.cracked).toBe(true);
    expect(selectNeedsCrackConfirmation(state)).toBe(false);
  });

  it("is true for a detector latch on a completed ride", () => {
    let state = ride(start(), 150, 60);
    state = ride(state, 200, 30);
    state = ride(state, 200, 210);
    expect(state.endReason).toBe("completed");
    expect(selectNeedsCrackConfirmation(state)).toBe(true);
  });

  it("is false after a clean completed ride", () => {
    expect(selectNeedsCrackConfirmation(ride(start(), 350, 300))).toBe(false);
  });

  it("is false after an early exit, where the rider already gave a reason", () => {
    let state = ride(start(), 150, 60);
    state = ride(state, 200, 30);
    state = rideReducer(state, { type: "end", reason: "cracked" });
    expect(selectNeedsCrackConfirmation(state)).toBe(false);
  });
});

describe("selectNewPRs", () => {
  it("returns only the results flagged as records", () => {
    const state = ride(startRide(STAGE_2X60, { "2x60": 999 }), 150, 300);
    expect(selectNewPRs(state)).toEqual([]);
  });

  it("returns a first-ever result", () => {
    const state = ride(start(), 300, 300);
    expect(selectNewPRs(state).map((r) => r.patternKey)).toEqual(["2x60"]);
  });
});

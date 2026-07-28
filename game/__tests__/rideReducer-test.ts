import {
  ride,
  STAGE_2X60,
  STAGE_DUPLICATE_2X60,
  startRide,
} from "@/game/testing/helpers";
import { detectEffortSets } from "@/game/effortSets";
import { rideReducer } from "@/game/rideReducer";

const start = (loadedPRs: Record<string, number> = {}) =>
  startRide(STAGE_2X60, loadedPRs);

describe("initRideState", () => {
  it("starts at the first landmark with nothing accumulated", () => {
    const state = start();
    expect(state.currentLandmarkIndex).toBe(0);
    expect(state.elapsedSec).toBe(0);
    expect(state.status).toBe("active");
    expect(state.endReason).toBeNull();
    expect(state.cracked).toBe(false);
    expect(state.paused).toBe(false);
  });

  it("detects the workout's effort sets", () => {
    expect(start().effortSets.map((s) => s.patternKey)).toEqual(["2x60"]);
  });

  it("allocates one accumulator per landmark", () => {
    expect(start().perLandmark).toHaveLength(5);
  });
});

describe("rideReducer tick", () => {
  it("advances elapsed time", () => {
    expect(ride(start(), 200, 10).elapsedSec).toBe(10);
  });

  it("accumulates power into the current landmark", () => {
    const state = ride(start(), 200, 10);
    expect(state.perLandmark[0].wattSum).toBe(2000);
    expect(state.perLandmark[0].weightedSec).toBe(10);
    expect(state.perLandmark[0].maxWatts).toBe(200);
  });

  it("counts time spent inside the target zone", () => {
    let state = ride(start(), 150, 10); // on target for landmark 0
    state = ride(state, 40, 10); // far below
    expect(state.perLandmark[0].timeInZoneSec).toBe(10);
  });

  it("burns matches above threshold", () => {
    expect(ride(start(), 350, 10).effort.burnedJ).toBe(1000);
  });

  it("advances to the next landmark when the current one elapses", () => {
    const state = ride(start(), 150, 60);
    expect(state.currentLandmarkIndex).toBe(1);
    expect(state.landmarkProgressSec).toBe(0);
  });

  it("does not finalize a set until its last rep completes", () => {
    let state = ride(start(), 150, 60); // warmup
    state = ride(state, 350, 60); // rep 1 of 2
    expect(state.setResults).toEqual([]);
  });

  it("finalizes a set result when the last rep completes", () => {
    let state = ride(start(), 150, 60); // warmup
    state = ride(state, 300, 60); // rep 1
    state = ride(state, 150, 60); // recovery
    state = ride(state, 400, 60); // rep 2
    expect(state.setResults).toHaveLength(1);
    expect(state.setResults[0].patternKey).toBe("2x60");
    expect(state.setResults[0].avgWatts).toBe(350);
  });

  it("flags a first-ever set result as a PR", () => {
    let state = ride(start(), 150, 60);
    state = ride(state, 300, 60);
    state = ride(state, 150, 60);
    state = ride(state, 300, 60);
    expect(state.setResults[0].isNewPR).toBe(true);
  });

  it("flags a set result that beats the loaded PR", () => {
    let state = ride(start({ "2x60": 280 }), 150, 60);
    state = ride(state, 300, 60);
    state = ride(state, 150, 60);
    state = ride(state, 300, 60);
    expect(state.setResults[0].isNewPR).toBe(true);
  });

  it("does not flag a set result that misses the loaded PR", () => {
    let state = ride(start({ "2x60": 400 }), 150, 60);
    state = ride(state, 300, 60);
    state = ride(state, 150, 60);
    state = ride(state, 300, 60);
    expect(state.setResults[0].isNewPR).toBe(false);
  });

  it("ends the ride as completed after the last landmark", () => {
    const state = ride(start(), 200, 300);
    expect(state.status).toBe("ended");
    expect(state.endReason).toBe("completed");
  });

  it("ignores ticks once the ride has ended", () => {
    const ended = ride(start(), 200, 300);
    expect(ride(ended, 200, 10).elapsedSec).toBe(ended.elapsedSec);
  });

  it("does not mutate the input state", () => {
    const state = start();
    rideReducer(state, { type: "tick", watts: 300, hr: 150, dt: 1 });
    expect(state.elapsedSec).toBe(0);
  });

  describe("variable and large dt", () => {
    // STAGE_2X60: warmup 60s@150 (idx0), work 60s@350 (idx1), recovery 60s@150
    // (idx2), work 60s@350 (idx3), cooldown 60s@150 (idx4). Total 300s. One
    // effort set "2x60" spans idx1 and idx3.

    it("advances past several landmarks in one oversized tick, landing correctly", () => {
      // 250s = 60+60+60+60+10: four landmarks fully consumed, 10s into idx4.
      const state = rideReducer(start(), { type: "tick", watts: 320, hr: 150, dt: 250 });
      expect(state.currentLandmarkIndex).toBe(4);
      expect(state.landmarkProgressSec).toBe(10);
      expect(state.elapsedSec).toBe(250);
      expect(state.status).toBe("active");
    });

    it("splits a boundary-straddling tick's watt-seconds proportionally", () => {
      // 55s @300W lands 5s short of the idx0/idx1 boundary.
      let state = ride(start(), 300, 55);
      // One 10s tick @400W: 5s finishes idx0, 5s spills into idx1.
      state = rideReducer(state, { type: "tick", watts: 400, hr: 150, dt: 10 });

      expect(state.currentLandmarkIndex).toBe(1);
      expect(state.landmarkProgressSec).toBe(5);

      expect(state.perLandmark[0].wattSum).toBe(300 * 55 + 400 * 5);
      expect(state.perLandmark[0].weightedSec).toBe(60);
      expect(state.perLandmark[0].wattSum / state.perLandmark[0].weightedSec).toBeCloseTo(
        (300 * 55 + 400 * 5) / 60
      );

      expect(state.perLandmark[1].wattSum).toBe(400 * 5);
      expect(state.perLandmark[1].weightedSec).toBe(5);
      expect(state.perLandmark[1].wattSum / state.perLandmark[1].weightedSec).toBe(400);
    });

    it("finalizes a set result when its last rep is crossed inside a multi-landmark tick", () => {
      let state = ride(start(), 320, 60); // idx0 warmup, in full
      // One 180s tick covers idx1 (work, rep 1), idx2 (recovery), idx3 (work,
      // rep 2 -- the set's last rep) in a single call, landing exactly at idx4.
      state = rideReducer(state, { type: "tick", watts: 320, hr: 150, dt: 180 });

      expect(state.currentLandmarkIndex).toBe(4);
      expect(state.landmarkProgressSec).toBe(0);
      expect(state.setResults).toHaveLength(1);
      expect(state.setResults[0]).toMatchObject({
        patternKey: "2x60",
        avgWatts: 320,
        isNewPR: true,
      });
    });

    it("still ends the ride as completed on a large final tick", () => {
      let state = ride(start(), 320, 240); // through idx0-idx3, idx4 not yet started
      state = rideReducer(state, { type: "tick", watts: 320, hr: 150, dt: 1000 });

      expect(state.status).toBe("ended");
      expect(state.endReason).toBe("completed");
      expect(state.currentLandmarkIndex).toBe(5);
    });

    it("produces byte-identical state to today when ridden at constant power, dt of 1", () => {
      // 320W stays >= the 315W shortfall floor on every work landmark (no
      // crack) and >= FTP (250W) the whole ride (monotonic burn, no regen),
      // so the entire end state is hand-computable and this locks in the
      // pre-Fix-5 dt=1 behavior as a regression guard.
      const state = ride(start(), 320, 300);

      expect(state.elapsedSec).toBe(300);
      expect(state.currentLandmarkIndex).toBe(5);
      expect(state.landmarkProgressSec).toBe(0);
      expect(state.status).toBe("ended");
      expect(state.endReason).toBe("completed");
      expect(state.cracked).toBe(false);
      expect(state.burnAtCrackJ).toBeNull();
      expect(state.crackAtElapsedSec).toBeNull();
      expect(state.shortfallSec).toBe(0);
      expect(state.paused).toBe(false);
      expect(state.pausedSec).toBe(0);

      expect(state.effort).toEqual({ burnedJ: 21000, peakBurnedJ: 21000 });

      for (const acc of state.perLandmark) {
        expect(acc).toEqual({
          wattSum: 19200,
          weightedSec: 60,
          maxWatts: 320,
          timeInZoneSec: 0,
          elapsedSec: 60,
        });
      }

      expect(state.perSet).toEqual([{ wattSum: 38400, weightedSec: 120, completedReps: 2 }]);
      expect(state.setResults).toEqual([
        { patternKey: "2x60", avgWatts: 320, isNewPR: true },
      ]);
    });
  });

  describe("applyFlavors", () => {
    it("maps flavor strings onto landmarks", () => {
      const flavors = STAGE_2X60.landmarks.map((_, i) => `flavor-${i}`);
      const state = rideReducer(start(), { type: "applyFlavors", flavors });
      expect(state.stage.landmarks.map((l) => l.flavor)).toEqual(flavors);
    });

    it("does not mutate the previous stage landmarks", () => {
      const before = start();
      const flavors = STAGE_2X60.landmarks.map((_, i) => `flavor-${i}`);
      rideReducer(before, { type: "applyFlavors", flavors });
      expect(before.stage.landmarks[0].flavor).toBeUndefined();
    });

    it("no-ops when the flavor count mismatches landmarks", () => {
      const before = start();
      const state = rideReducer(before, {
        type: "applyFlavors",
        flavors: ["only-one"],
      });
      expect(state).toBe(before);
    });
  });

  describe("duplicate patternKey across a ride", () => {
    // Guard: confirm the fixture really produces the duplicate-key shape this
    // test relies on (2x60, then an unrelated 1x120, then a weaker 2x60)
    // before trusting the reducer assertions below.
    it("STAGE_DUPLICATE_2X60 produces the intended duplicate-key shape", () => {
      const sets = detectEffortSets(STAGE_DUPLICATE_2X60.landmarks);
      expect(sets.map((s) => s.patternKey)).toEqual(["2x60", "1x120", "2x60"]);
    });

    it("only flags the first of two same-patternKey sets when the second is weaker", () => {
      let state = startRide(STAGE_DUPLICATE_2X60);
      state = ride(state, 150, 60); // warmup
      state = ride(state, 400, 60); // 2x60 rep 1 (first set)
      state = ride(state, 150, 60); // recovery
      state = ride(state, 400, 60); // 2x60 rep 2 (first set) -> finalizes avg 400
      state = ride(state, 300, 120); // 1x120 -> finalizes avg 300
      state = ride(state, 300, 60); // 2x60 rep 1 (second set)
      state = ride(state, 150, 60); // recovery
      state = ride(state, 300, 60); // 2x60 rep 2 (second set) -> finalizes avg 300

      expect(state.setResults).toHaveLength(3);
      expect(state.setResults[0]).toMatchObject({
        patternKey: "2x60",
        avgWatts: 400,
        isNewPR: true,
      });
      expect(state.setResults[1]).toMatchObject({ patternKey: "1x120" });
      expect(state.setResults[2]).toMatchObject({
        patternKey: "2x60",
        avgWatts: 300,
        isNewPR: false,
      });
    });
  });
});

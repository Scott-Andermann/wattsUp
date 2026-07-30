import { ride, STAGE_1X300, startRide } from "@/game/testing/helpers";
import { rideReducer } from "@/game/rideReducer";
import type { RideState } from "@/utilities/types";

// STAGE_1X300 is warmup 60s@150, work 300s@350, cooldown 60s@150.
const start = (): RideState => startRide(STAGE_1X300);

/** Warmup done, sitting at the start of the work interval. */
const atWork = (): RideState => ride(start(), 150, 60);

describe("crack latching", () => {
  it("does not latch on a brief dip", () => {
    const state = ride(atWork(), 200, 20);
    expect(state.cracked).toBe(false);
  });

  it("latches after a sustained shortfall", () => {
    const state = ride(atWork(), 200, 30);
    expect(state.cracked).toBe(true);
    expect(state.crackAtElapsedSec).toBe(90);
    expect(state.burnAtCrackJ).not.toBeNull();
  });

  it("resets the timer when the rider recovers", () => {
    let state = ride(atWork(), 200, 20);
    state = ride(state, 350, 5);
    state = ride(state, 200, 20);
    expect(state.cracked).toBe(false);
  });

  it("stays latched after a rally to the finish", () => {
    let state = ride(atWork(), 200, 30);
    state = ride(state, 350, 270);
    state = ride(state, 150, 60);
    expect(state.status).toBe("ended");
    expect(state.endReason).toBe("completed");
    expect(state.cracked).toBe(true);
  });

  it("records the burn at the moment of the latch, not at the end", () => {
    let state = ride(atWork(), 200, 30);
    const atLatch = state.burnAtCrackJ;
    state = ride(state, 350, 100);
    expect(state.burnAtCrackJ).toBe(atLatch);
    expect(state.effort.burnedJ).toBeGreaterThan(atLatch as number);
  });

  it("never latches during a non-work landmark", () => {
    const state = ride(start(), 0, 60);
    expect(state.cracked).toBe(false);
  });
});

describe("pause", () => {
  it("accumulates paused time and nothing else", () => {
    let state = ride(atWork(), 350, 10);
    const burnBefore = state.effort.burnedJ;
    const elapsedBefore = state.elapsedSec;

    state = rideReducer(state, { type: "pause" });
    state = ride(state, 0, 120);

    expect(state.pausedSec).toBe(120);
    expect(state.elapsedSec).toBe(elapsedBefore);
    expect(state.effort.burnedJ).toBe(burnBefore);
    expect(state.cracked).toBe(false);
  });

  it("survives a conversation far longer than the crack window", () => {
    let state = rideReducer(atWork(), { type: "pause" });
    state = ride(state, 0, 300);
    state = rideReducer(state, { type: "resume" });
    expect(state.cracked).toBe(false);
  });

  it("clears the shortfall timer on resume so a pre-break dip cannot carry over", () => {
    let state = ride(atWork(), 200, 25);
    state = rideReducer(state, { type: "pause" });
    state = rideReducer(state, { type: "resume" });
    state = ride(state, 200, 20);
    expect(state.cracked).toBe(false);
  });

  it("resumes normal accumulation", () => {
    let state = rideReducer(atWork(), { type: "pause" });
    state = ride(state, 0, 30);
    state = rideReducer(state, { type: "resume" });
    state = ride(state, 350, 10);
    expect(state.effort.burnedJ).toBe(1000);
  });
});

describe("early exit", () => {
  it("marks an 'I have to go' exit as abandoned but not cracked", () => {
    const state = rideReducer(ride(atWork(), 350, 30), {
      type: "end",
      reason: "abandoned",
    });
    expect(state.status).toBe("ended");
    expect(state.endReason).toBe("abandoned");
    expect(state.cracked).toBe(false);
  });

  it("marks an 'I'm cooked' exit as cracked", () => {
    const state = rideReducer(ride(atWork(), 350, 30), {
      type: "end",
      reason: "cracked",
    });
    expect(state.cracked).toBe(true);
    expect(state.burnAtCrackJ).not.toBeNull();
  });

  it("CLEARS an existing latch when the rider says they have to go", () => {
    const latched = ride(atWork(), 200, 30);
    expect(latched.cracked).toBe(true);

    const state = rideReducer(latched, { type: "end", reason: "abandoned" });
    expect(state.cracked).toBe(false);
    expect(state.burnAtCrackJ).toBeNull();
    expect(state.crackAtElapsedSec).toBeNull();
  });

  it("keeps the original latch moment when the rider confirms they cooked", () => {
    const latched = ride(atWork(), 200, 30);
    const state = rideReducer(latched, { type: "end", reason: "cracked" });
    expect(state.crackAtElapsedSec).toBe(latched.crackAtElapsedSec);
  });

  it("ignores an end action on an already-ended ride", () => {
    const ended = rideReducer(atWork(), { type: "end", reason: "abandoned" });
    const again = rideReducer(ended, { type: "end", reason: "cracked" });
    expect(again.cracked).toBe(false);
  });
});

describe("reclassify", () => {
  it("is rejected while the ride is active", () => {
    const state = rideReducer(ride(atWork(), 200, 30), {
      type: "reclassify",
      cracked: false,
    });
    expect(state.cracked).toBe(true);
  });

  it("clears a latch on a completed ride", () => {
    let state = ride(atWork(), 200, 30);
    state = ride(state, 350, 270);
    state = ride(state, 150, 60);
    expect(state.cracked).toBe(true);

    state = rideReducer(state, { type: "reclassify", cracked: false });
    expect(state.cracked).toBe(false);
    expect(state.burnAtCrackJ).toBeNull();
    expect(state.crackAtElapsedSec).toBeNull();
  });

  it("can set a crack the detector missed", () => {
    let state = ride(start(), 350, 420);
    expect(state.status).toBe("ended");
    state = rideReducer(state, { type: "reclassify", cracked: true });
    expect(state.cracked).toBe(true);
    expect(state.burnAtCrackJ).not.toBeNull();
  });
});

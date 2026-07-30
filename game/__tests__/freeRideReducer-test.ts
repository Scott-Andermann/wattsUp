import { defaultBudgetConfig } from "@/game/effortBudget";
import {
  freeRideAvgWatts,
  freeRideReducer,
  initFreeRideState,
} from "@/game/freeRideReducer";
import type { FreeRideState } from "@/utilities/types";

const FTP = 250;

const start = (): FreeRideState => initFreeRideState(defaultBudgetConfig(FTP));

/** Drive `seconds` at a constant power, 1 Hz. */
const ride = (
  state: FreeRideState,
  watts: number,
  seconds: number
): FreeRideState => {
  let next = state;
  for (let i = 0; i < seconds; i++) {
    next = freeRideReducer(next, { type: "tick", watts, dt: 1 });
  }
  return next;
};

describe("freeRideReducer", () => {
  it("accumulates riding time and the power average", () => {
    const state = ride(start(), 200, 60);
    expect(state.elapsedSec).toBe(60);
    expect(freeRideAvgWatts(state)).toBe(200);
  });

  it("weights the average by dt rather than by tick count", () => {
    let state = freeRideReducer(start(), { type: "tick", watts: 100, dt: 1 });
    state = freeRideReducer(state, { type: "tick", watts: 300, dt: 3 });
    expect(state.elapsedSec).toBe(4);
    // (100*1 + 300*3) / 4 = 250
    expect(freeRideAvgWatts(state)).toBe(250);
  });

  it("keeps the max as a high-water mark through a later easy stretch", () => {
    const state = ride(ride(start(), 600, 5), 120, 60);
    expect(state.maxWatts).toBe(600);
  });

  it("burns effort above FTP", () => {
    const state = ride(start(), FTP + 100, 30);
    expect(state.effort.burnedJ).toBeCloseTo(3000);
    expect(state.effort.peakBurnedJ).toBeCloseTo(3000);
  });

  it("sends paused ticks to pausedSec without diluting the average", () => {
    let state = ride(start(), 200, 60);
    state = freeRideReducer(state, { type: "pause" });
    state = ride(state, 0, 120);

    expect(state.paused).toBe(true);
    expect(state.pausedSec).toBe(120);
    expect(state.elapsedSec).toBe(60);
    expect(freeRideAvgWatts(state)).toBe(200);
  });

  it("resumes accumulating after a pause", () => {
    let state = ride(start(), 200, 60);
    state = freeRideReducer(state, { type: "pause" });
    state = ride(state, 0, 30);
    state = freeRideReducer(state, { type: "resume" });
    state = ride(state, 200, 60);

    expect(state.paused).toBe(false);
    expect(state.elapsedSec).toBe(120);
    expect(state.pausedSec).toBe(30);
    expect(freeRideAvgWatts(state)).toBe(200);
  });

  it("ignores every tick once ended", () => {
    let state = ride(start(), 200, 60);
    state = freeRideReducer(state, { type: "end" });
    const ended = state;
    state = ride(state, 400, 60);

    expect(state).toBe(ended);
    expect(state.elapsedSec).toBe(60);
  });

  it("clears pause when the ride ends", () => {
    let state = freeRideReducer(start(), { type: "pause" });
    state = freeRideReducer(state, { type: "end" });
    expect(state.status).toBe("ended");
    expect(state.paused).toBe(false);
  });

  it("reports a zero average before any riding", () => {
    expect(freeRideAvgWatts(start())).toBe(0);
  });
});

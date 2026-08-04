import {
  GET_READY_SEC,
  NEUTRAL_ROLLOUT_M,
  NEUTRAL_ROLLOUT_SEC,
  WARMUP_OPTIONS_MIN,
  showGetReady,
  tickWarmup,
} from "@/game/neutralZone";
import { ROLLING_START_SPEED_MPS } from "@/game/raceFormat";

describe("neutral zone constants", () => {
  it("offers the four warm-up lengths the setup screen renders", () => {
    expect(WARMUP_OPTIONS_MIN).toEqual([0, 3, 5, 10]);
  });

  it("rolls out for thirty seconds at thirty km/h", () => {
    expect(NEUTRAL_ROLLOUT_SEC).toBe(30);
    expect(ROLLING_START_SPEED_MPS).toBeCloseTo(30 / 3.6, 10);
  });

  // Pinned against the speed constant, not restated: a change to the neutral
  // speed must move the rollout distance with it or this fails.
  it("derives the rollout distance from the speed it is ridden at", () => {
    expect(NEUTRAL_ROLLOUT_M).toBeCloseTo(
      ROLLING_START_SPEED_MPS * NEUTRAL_ROLLOUT_SEC,
      10,
    );
    expect(NEUTRAL_ROLLOUT_M).toBeCloseTo(250, 10);
  });
});

describe("tickWarmup", () => {
  it("spends the elapsed time", () => {
    expect(tickWarmup(300, 1)).toBe(299);
  });

  it("floors at zero rather than going negative", () => {
    expect(tickWarmup(0.4, 1)).toBe(0);
    expect(tickWarmup(0, 5)).toBe(0);
  });
});

describe("showGetReady", () => {
  it("holds the toast for the last five seconds", () => {
    expect(showGetReady(GET_READY_SEC)).toBe(true);
    expect(showGetReady(0.1)).toBe(true);
  });

  it("stays silent before the window and once the warm-up is over", () => {
    expect(showGetReady(GET_READY_SEC + 0.1)).toBe(false);
    expect(showGetReady(0)).toBe(false);
  });
});

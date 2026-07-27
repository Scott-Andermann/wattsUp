import {
  defaultBudgetConfig,
  initBudget,
  toMatches,
  updateBudget,
} from "@/game/effortBudget";

const config = { thresholdWatts: 250, regenFactor: 0.5, joulesPerMatch: 1000 };

describe("updateBudget", () => {
  it("burns nothing at threshold", () => {
    expect(updateBudget(initBudget(), 250, 10, config).burnedJ).toBe(0);
  });

  it("burns joules proportional to the overshoot", () => {
    // 50W over threshold for 10s = 500 J
    expect(updateBudget(initBudget(), 300, 10, config).burnedJ).toBe(500);
  });

  it("accumulates burn across ticks", () => {
    let state = initBudget();
    state = updateBudget(state, 300, 10, config);
    state = updateBudget(state, 300, 10, config);
    expect(state.burnedJ).toBe(1000);
  });

  it("regenerates below threshold, scaled by regenFactor", () => {
    // 50W under threshold for 10s at 0.5 => 250 J recovered
    const burned = updateBudget(initBudget(), 300, 20, config); // 1000 J
    expect(updateBudget(burned, 200, 10, config).burnedJ).toBe(750);
  });

  it("never falls below zero", () => {
    expect(updateBudget(initBudget(), 100, 600, config).burnedJ).toBe(0);
  });

  it("has no ceiling", () => {
    const state = updateBudget(initBudget(), 500, 3600, config);
    expect(state.burnedJ).toBe(900000);
  });

  it("tracks the peak across a burn-then-recover cycle", () => {
    let state = initBudget();
    state = updateBudget(state, 300, 20, config); // burned 1000
    state = updateBudget(state, 150, 10, config); // regen 500 => 500
    expect(state.burnedJ).toBe(500);
    expect(state.peakBurnedJ).toBe(1000);
  });

  it("does not mutate the input state", () => {
    const state = initBudget();
    updateBudget(state, 300, 10, config);
    expect(state.burnedJ).toBe(0);
  });
});

describe("toMatches", () => {
  it("floors joules into whole matches", () => {
    expect(toMatches(2999, config)).toBe(2);
  });

  it("reports zero below one match", () => {
    expect(toMatches(999, config)).toBe(0);
  });
});

describe("defaultBudgetConfig", () => {
  it("uses FTP as the threshold", () => {
    expect(defaultBudgetConfig(250).thresholdWatts).toBe(250);
  });

  it("scales the match unit with FTP", () => {
    expect(defaultBudgetConfig(250).joulesPerMatch).toBeGreaterThan(0);
    expect(defaultBudgetConfig(300).joulesPerMatch).toBeGreaterThan(
      defaultBudgetConfig(250).joulesPerMatch
    );
  });
});

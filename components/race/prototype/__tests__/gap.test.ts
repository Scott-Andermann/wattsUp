import {
  AHEAD_HOLD_TICKS,
  gapSeconds,
  INITIAL_AHEAD,
  INITIAL_LEADER,
  smoothGapM,
  updateAhead,
  updateLeader,
  type RiderSnapshot,
} from "@/components/race/prototype/gap";

const riders = (...pairs: [string, number][]): RiderSnapshot[] =>
  pairs.map(([id, distanceM]) => ({ id, distanceM }));

describe("smoothGapM", () => {
  it("moves toward the new reading without jumping to it", () => {
    const next = smoothGapM(10, 20, 1);
    expect(next).toBeGreaterThan(10);
    expect(next).toBeLessThan(20);
  });

  it("converges on a held reading", () => {
    let gap = 10;
    for (let i = 0; i < 30; i++) gap = smoothGapM(gap, 20, 1);
    expect(gap).toBeCloseTo(20, 3);
  });

  it("moves further on a longer step", () => {
    expect(smoothGapM(0, 10, 2)).toBeGreaterThan(smoothGapM(0, 10, 1));
  });
});

describe("gapSeconds", () => {
  it("is metres over speed", () => {
    expect(gapSeconds(27.4, 11.4)).toBeCloseTo(2.4, 1);
  });

  it("is zero when stopped, rather than infinite", () => {
    expect(gapSeconds(27.4, 0)).toBe(0);
  });
});

describe("updateAhead", () => {
  it("finds the nearest rider ahead", () => {
    const state = updateAhead(
      INITIAL_AHEAD,
      riders(["you", 100], ["a", 130], ["b", 105], ["c", 90]),
      "you",
      1,
    );
    expect(state.riderId).toBe("b");
    expect(state.gapM).toBeCloseTo(5, 6);
  });

  it("reports nobody when the player leads", () => {
    const state = updateAhead(
      INITIAL_AHEAD,
      riders(["you", 200], ["a", 190], ["b", 180]),
      "you",
      1,
    );
    expect(state.riderId).toBeNull();
  });

  it("holds the incumbent against a challenger that has not yet held a lead", () => {
    let state = updateAhead(
      INITIAL_AHEAD,
      riders(["you", 100], ["a", 110], ["b", 112]),
      "you",
      1,
    );
    expect(state.riderId).toBe("a");

    // b edges ahead of a by 2 m — more than the threshold, but only once.
    state = updateAhead(state, riders(["you", 100], ["a", 112], ["b", 110]), "you", 1);
    expect(state.riderId).toBe("a");
    expect(state.challengerId).toBe("b");
  });

  it("hands the label over once the challenger has held its lead", () => {
    let state = updateAhead(
      INITIAL_AHEAD,
      riders(["you", 100], ["a", 110], ["b", 112]),
      "you",
      1,
    );
    for (let i = 0; i < AHEAD_HOLD_TICKS; i++) {
      state = updateAhead(state, riders(["you", 100], ["a", 112], ["b", 110]), "you", 1);
    }
    expect(state.riderId).toBe("b");
    expect(state.challengerId).toBeNull();
  });

  it("does not flip on two riders trading places inside the threshold", () => {
    let state = updateAhead(
      INITIAL_AHEAD,
      riders(["you", 100], ["a", 110], ["b", 110.4]),
      "you",
      1,
    );
    expect(state.riderId).toBe("a");

    for (let i = 0; i < 10; i++) {
      const swapped = i % 2 === 0;
      state = updateAhead(
        state,
        riders(["you", 100], ["a", swapped ? 110.4 : 110], ["b", swapped ? 110 : 110.4]),
        "you",
        1,
      );
      expect(state.riderId).toBe("a");
    }
  });

  it("switches immediately when the player passes the incumbent", () => {
    let state = updateAhead(
      INITIAL_AHEAD,
      riders(["you", 100], ["a", 110], ["b", 140]),
      "you",
      1,
    );
    expect(state.riderId).toBe("a");

    state = updateAhead(state, riders(["you", 120], ["a", 110], ["b", 140]), "you", 1);
    expect(state.riderId).toBe("b");
  });

  it("takes the raw gap on a switch rather than smoothing across riders", () => {
    let state = updateAhead(
      INITIAL_AHEAD,
      riders(["you", 100], ["a", 110], ["b", 200]),
      "you",
      1,
    );
    state = updateAhead(state, riders(["you", 120], ["a", 110], ["b", 200]), "you", 1);
    expect(state.riderId).toBe("b");
    expect(state.gapM).toBeCloseTo(80, 6);
  });
});

describe("updateLeader", () => {
  it("measures to the rider furthest up the road, not the nearest", () => {
    const state = updateLeader(
      INITIAL_LEADER,
      riders(["you", 100], ["a", 130], ["b", 105]),
      "you",
      1,
    );
    expect(state.riderId).toBe("a");
    expect(state.gapM).toBeCloseTo(30, 6);
  });

  it("reports nobody, and no gap, when the player leads", () => {
    const state = updateLeader(
      INITIAL_LEADER,
      riders(["you", 200], ["a", 190], ["b", 180]),
      "you",
      1,
    );
    expect(state.riderId).toBeNull();
    expect(state.gapM).toBe(0);
  });

  it("smooths the gap to a held leader", () => {
    let state = updateLeader(
      INITIAL_LEADER,
      riders(["you", 100], ["a", 130]),
      "you",
      1,
    );
    state = updateLeader(state, riders(["you", 100], ["a", 160]), "you", 1);
    expect(state.gapM).toBeGreaterThan(30);
    expect(state.gapM).toBeLessThan(60);
  });

  it("takes the raw gap when the lead changes hands", () => {
    let state = updateLeader(
      INITIAL_LEADER,
      riders(["you", 100], ["a", 130], ["b", 120]),
      "you",
      1,
    );
    state = updateLeader(state, riders(["you", 100], ["a", 130], ["b", 180]), "you", 1);
    expect(state.riderId).toBe("b");
    expect(state.gapM).toBeCloseTo(80, 6);
  });

  it("does not smooth in from the leaderless state when the player is caught", () => {
    let state = updateLeader(
      INITIAL_LEADER,
      riders(["you", 200], ["a", 190]),
      "you",
      1,
    );
    state = updateLeader(state, riders(["you", 200], ["a", 240]), "you", 1);
    expect(state.gapM).toBeCloseTo(40, 6);
  });
});

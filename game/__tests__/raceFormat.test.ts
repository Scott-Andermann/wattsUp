import {
  computeBotCount,
  makeRiderGrid,
  PLAYER_START_SLOT,
  RACE_FIELD_SIZE,
  RACE_GRID_SPACING_M,
  RACE_LAPS,
  RACE_ROLLING_START_MPS,
  RACE_SUBSTEP_SEC,
} from "@/game/raceFormat";

describe("constants", () => {
  it("sets the sub-step to a tenth of a second", () => {
    expect(RACE_SUBSTEP_SEC).toBe(0.1);
  });

  it("has six laps", () => {
    expect(RACE_LAPS).toBe(6);
  });

  it("has eight riders on the field", () => {
    expect(RACE_FIELD_SIZE).toBe(8);
  });

  it("sets the rolling start to 10 m/s", () => {
    expect(RACE_ROLLING_START_MPS).toBe(10);
  });

  it("spaces riders 2 m apart", () => {
    expect(RACE_GRID_SPACING_M).toBe(2);
  });

  it("places the player at slot 4", () => {
    expect(PLAYER_START_SLOT).toBe(4);
  });
});

describe("computeBotCount", () => {
  it("returns field size minus one", () => {
    expect(computeBotCount(8, 4)).toBe(7);
  });
});

describe("makeRiderGrid", () => {
  it("produces negative distances for a single-file staggered start", () => {
    const grid = makeRiderGrid(8, 2, 4);

    expect(grid).toHaveLength(8);
    expect(grid[0]).toBe(0);                // leader on the start line
    expect(grid[4]).toBe(-8);               // player at slot 4, 8 m behind
    expect(grid[7]).toBe(-14);              // last rider, 14 m behind
  });

  it("orders every rider monotonically behind the leader", () => {
    const grid = makeRiderGrid(8, 3, 3);

    for (let i = 1; i < grid.length; i++) {
      expect(grid[i]).toBeLessThan(grid[i - 1]);
    }
  });
});

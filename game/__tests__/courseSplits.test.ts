import { creditSplit, initSplits, splitAvgWatts } from "@/game/courseSplits";
import type { KeyStretch } from "@/utilities/types";

const stretch = (
  id: string,
  lap: number,
  startDistanceM: number,
  distanceM: number,
): KeyStretch => ({
  id,
  lap,
  name: `Climb ${lap + 1}`,
  kind: "climb",
  startDistanceM,
  distanceM,
  gradePct: 8,
  reliefM: 40,
});

/** Two laps of the same climb: 0–500 m, then 1000–1500 m. */
const stretches = [stretch("k0", 0, 0, 500), stretch("k0", 1, 1000, 500)];

describe("initSplits", () => {
  it("creates one row per stretch instance, not per stretch", () => {
    const splits = initSplits(stretches);

    expect(splits).toHaveLength(2);
    expect(splits.map((s) => s.segmentId)).toEqual(["k0", "k0"]);
    expect(splits.map((s) => s.lap)).toEqual([0, 1]);
  });

  it("starts every row empty", () => {
    expect(initSplits(stretches)[0]).toMatchObject({ elapsedSec: 0, wattSum: 0 });
  });
});

describe("creditSplit", () => {
  it("credits the stretch the tick was ridden through", () => {
    let splits = initSplits(stretches);
    splits = creditSplit(splits, stretches, 100, 110, 300, 2);
    splits = creditSplit(splits, stretches, 110, 120, 100, 2);

    expect(splits[0].elapsedSec).toBe(4);
    expect(splits[0].wattSum).toBe(800);
    expect(splits[1].elapsedSec).toBe(0);
  });

  it("credits nothing for a tick between stretches", () => {
    const splits = initSplits(stretches);

    expect(creditSplit(splits, stretches, 700, 710, 300, 2)).toBe(splits);
  });

  it("decides a boundary crossing on the midpoint", () => {
    // 490 -> 510 has its midpoint at 500, the first metre past the stretch.
    const after = creditSplit(initSplits(stretches), stretches, 490, 510, 300, 2);
    expect(after[0].elapsedSec).toBe(0);

    // 480 -> 500 has its midpoint at 490, still inside.
    const inside = creditSplit(initSplits(stretches), stretches, 480, 500, 300, 2);
    expect(inside[0].elapsedSec).toBe(2);
  });

  it("credits the right lap on a repeated stretch", () => {
    const splits = creditSplit(initSplits(stretches), stretches, 1200, 1210, 250, 2);

    expect(splits[0].elapsedSec).toBe(0);
    expect(splits[1].elapsedSec).toBe(2);
  });

  it("does not mutate the input", () => {
    const before = initSplits(stretches);
    creditSplit(before, stretches, 100, 110, 200, 1);

    expect(before[0].elapsedSec).toBe(0);
  });
});

describe("splitAvgWatts", () => {
  it("is the time-weighted mean", () => {
    let splits = initSplits(stretches);
    splits = creditSplit(splits, stretches, 100, 110, 300, 2);
    splits = creditSplit(splits, stretches, 110, 120, 100, 2);

    expect(splitAvgWatts(splits[0])).toBe(200);
  });

  it("is zero for a row with no time", () => {
    expect(splitAvgWatts(initSplits(stretches)[0])).toBe(0);
  });
});

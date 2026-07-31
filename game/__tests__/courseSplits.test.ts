import { expandCourse } from "@/courses/expand";
import { creditSplit, initSplits, splitAvgWatts } from "@/game/courseSplits";
import type { Course } from "@/utilities/types";

const crit: Course = {
  id: "course:test",
  name: "Test",
  description: "",
  archetype: "crit",
  source: "catalog",
  laps: 2,
  segments: [
    { id: "s0", name: "Straight", distanceM: 1000, gradePct: 0 },
    { id: "s1", name: "The pitch", distanceM: 500, gradePct: 8 },
  ],
};

const segments = expandCourse(crit);

describe("initSplits", () => {
  it("creates one row per segment instance, not per authored segment", () => {
    const splits = initSplits(segments);

    expect(splits).toHaveLength(4);
    expect(splits.map((s) => s.segmentId)).toEqual(["s0", "s1", "s0", "s1"]);
    expect(splits.map((s) => s.lap)).toEqual([0, 0, 1, 1]);
  });

  it("starts every row empty", () => {
    expect(initSplits(segments)[0]).toMatchObject({ elapsedSec: 0, wattSum: 0 });
  });
});

describe("creditSplit", () => {
  it("accumulates time and watt-seconds on one row", () => {
    let splits = initSplits(segments);
    splits = creditSplit(splits, 1, 300, 2);
    splits = creditSplit(splits, 1, 100, 2);

    expect(splits[1].elapsedSec).toBe(4);
    expect(splits[1].wattSum).toBe(800);
  });

  it("leaves every other row untouched", () => {
    const splits = creditSplit(initSplits(segments), 1, 300, 2);

    expect(splits[0].elapsedSec).toBe(0);
    expect(splits[2].elapsedSec).toBe(0);
  });

  it("does not mutate the input", () => {
    const before = initSplits(segments);
    creditSplit(before, 0, 200, 1);

    expect(before[0].elapsedSec).toBe(0);
  });

  it("ignores an out-of-range index", () => {
    const splits = initSplits(segments);

    expect(creditSplit(splits, -1, 200, 1)).toBe(splits);
    expect(creditSplit(splits, 99, 200, 1)).toBe(splits);
  });
});

describe("splitAvgWatts", () => {
  it("is the time-weighted mean", () => {
    let splits = initSplits(segments);
    splits = creditSplit(splits, 0, 300, 2);
    splits = creditSplit(splits, 0, 100, 2);

    expect(splitAvgWatts(splits[0])).toBe(200);
  });

  it("is zero for a row with no time", () => {
    expect(splitAvgWatts(initSplits(segments)[0])).toBe(0);
  });
});

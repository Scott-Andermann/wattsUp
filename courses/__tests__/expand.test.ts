import { expandCourse } from "@/courses/expand";
import type { Course } from "@/utilities/types";

const lap: Course = {
  id: "course:test",
  name: "Test",
  description: "",
  archetype: "crit",
  source: "catalog",
  laps: 3,
  segments: [
    { id: "s0", name: "Straight", distanceM: 700, gradePct: 0 },
    { id: "s1", name: "The pitch", distanceM: 300, gradePct: 8 },
  ],
};

describe("expandCourse", () => {
  it("repeats the segment list once per lap", () => {
    expect(expandCourse(lap)).toHaveLength(6);
  });

  it("keeps segmentId stable across laps and increments lap", () => {
    const expanded = expandCourse(lap);

    expect(expanded.map((s) => s.segmentId)).toEqual([
      "s0", "s1", "s0", "s1", "s0", "s1",
    ]);
    expect(expanded.map((s) => s.lap)).toEqual([0, 0, 1, 1, 2, 2]);
  });

  it("accumulates start distance across the whole course", () => {
    expect(expandCourse(lap).map((s) => s.startDistanceM)).toEqual([
      0, 700, 1000, 1700, 2000, 2700,
    ]);
  });

  it("treats a course with no laps as one lap", () => {
    const single: Course = { ...lap, laps: undefined };
    expect(expandCourse(single)).toHaveLength(2);
    expect(expandCourse(single)[0].lap).toBe(0);
  });
});

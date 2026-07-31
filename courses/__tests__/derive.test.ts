import { deriveCourseMetadata } from "@/courses/derive";
import type { Course } from "@/utilities/types";

const rolling: Course = {
  id: "course:test",
  name: "Test",
  description: "",
  archetype: "rolling",
  source: "catalog",
  segments: [
    { id: "s0", name: "Flat", distanceM: 1000, gradePct: 0 },
    { id: "s1", name: "Up", distanceM: 1000, gradePct: 5 },
    { id: "s2", name: "Down", distanceM: 1000, gradePct: -5 },
  ],
};

describe("deriveCourseMetadata", () => {
  it("sums total distance across every segment", () => {
    expect(deriveCourseMetadata(rolling).totalDistanceM).toBe(3000);
  });

  it("counts only positive grades toward elevation gain", () => {
    // The 5% kilometre rises 50 m; the descent does not subtract from it.
    expect(deriveCourseMetadata(rolling).elevationGainM).toBeCloseTo(50, 5);
  });

  it("reports the steepest climbing grade", () => {
    expect(deriveCourseMetadata(rolling).maxGradePct).toBe(5);
  });

  it("multiplies totals by lap count", () => {
    const meta = deriveCourseMetadata({ ...rolling, laps: 2 });
    expect(meta.totalDistanceM).toBe(6000);
    expect(meta.elevationGainM).toBeCloseTo(100, 5);
  });
});

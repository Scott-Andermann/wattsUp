import { expandCourse } from "@/courses/expand";
import {
  courseTotalDistanceM,
  nextStretch,
  trackPosition,
} from "@/game/courseTracker";
import type {
  Course,
  ExpandedSegment,
  KeyStretch,
} from "@/utilities/types";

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

const segments: ExpandedSegment[] = expandCourse(crit);

describe("courseTotalDistanceM", () => {
  it("sums every expanded segment", () => {
    expect(courseTotalDistanceM(segments)).toBe(3000);
  });

  it("is zero for an empty course", () => {
    expect(courseTotalDistanceM([])).toBe(0);
  });
});

describe("trackPosition", () => {
  it("returns null for an empty course", () => {
    expect(trackPosition([], 0)).toBeNull();
  });

  it("places the rider in the first segment at the start", () => {
    const position = trackPosition(segments, 0)!;

    expect(position.segmentIndex).toBe(0);
    expect(position.gradePct).toBe(0);
    expect(position.distanceIntoSegmentM).toBe(0);
    expect(position.remainingM).toBe(3000);
  });

  it("advances to the next segment exactly at its boundary", () => {
    expect(trackPosition(segments, 999)!.segmentIndex).toBe(0);
    expect(trackPosition(segments, 1000)!.segmentIndex).toBe(1);
    expect(trackPosition(segments, 1000)!.gradePct).toBe(8);
  });

  it("crosses the lap seam without resetting", () => {
    const position = trackPosition(segments, 1500)!;

    expect(position.segmentIndex).toBe(2);
    expect(position.segment.segmentId).toBe("s0");
    expect(position.segment.lap).toBe(1);
  });

  it("accumulates elevation from completed climbs plus the partial one", () => {
    // Lap 0's pitch is 500m at 8% = 40m. Halfway through lap 1's pitch adds 20m.
    expect(trackPosition(segments, 2750)!.elevationGainM).toBeCloseTo(60, 5);
  });

  it("ignores descents in elevation gain", () => {
    const downhill = expandCourse({
      ...crit,
      laps: 1,
      segments: [{ id: "d0", name: "Down", distanceM: 1000, gradePct: -5 }],
    });

    expect(trackPosition(downhill, 1000)!.elevationGainM).toBe(0);
  });

  it("reports the next segment and the distance to it", () => {
    const position = trackPosition(segments, 600)!;

    expect(position.next?.segment.name).toBe("The pitch");
    expect(position.next?.distanceToM).toBe(400);
  });

  it("has no next segment on the final one", () => {
    expect(trackPosition(segments, 2900)!.next).toBeNull();
  });

  it("clamps past the finish to the last segment", () => {
    const position = trackPosition(segments, 9999)!;

    expect(position.segmentIndex).toBe(3);
    expect(position.remainingM).toBe(0);
    expect(position.distanceIntoSegmentM).toBe(500);
  });

  it("clamps a negative distance to the start", () => {
    expect(trackPosition(segments, -100)!.segmentIndex).toBe(0);
  });
});

const stretch = (
  id: string,
  startDistanceM: number,
  distanceM: number,
): KeyStretch => ({
  id,
  lap: 0,
  name: id,
  kind: "climb",
  startDistanceM,
  distanceM,
  gradePct: 6,
  reliefM: 100,
});

describe("nextStretch", () => {
  const stretches = [stretch("k0", 1000, 500), stretch("k1", 4000, 500)];

  it("names the next one and how far off it is", () => {
    expect(nextStretch(stretches, 200)).toEqual({
      stretch: stretches[0],
      distanceToM: 800,
    });
  });

  it("looks past the one the rider is inside", () => {
    expect(nextStretch(stretches, 1200)).toEqual({
      stretch: stretches[1],
      distanceToM: 2800,
    });
  });

  it("has nothing to say past the last one", () => {
    expect(nextStretch(stretches, 4600)).toBeNull();
  });

  it("has nothing to say on a course with no stretches", () => {
    expect(nextStretch([], 0)).toBeNull();
  });
});

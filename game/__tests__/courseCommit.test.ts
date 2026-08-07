import { expandCourse } from "@/courses/expand";
import { courseKeyStretches } from "@/courses/keyStretches";
import {
  buildCourseCommit,
  courseRecordCandidates,
  courseSignature,
} from "@/game/courseCommit";
import {
  courseRideReducer,
  initCourseRideState,
} from "@/game/courseReducer";
import { defaultBudgetConfig } from "@/game/effortBudget";
import type { Course, CourseRideState } from "@/utilities/types";

const crit: Course = {
  id: "course:test",
  name: "Test Crit",
  description: "",
  archetype: "crit",
  source: "catalog",
  laps: 2,
  segments: [
    { id: "s0", name: "The pitch", distanceM: 500, gradePct: 8 },
    { id: "s1", name: "Straight", distanceM: 4500, gradePct: 0 },
  ],
};

const segments = expandCourse(crit);
// One climb per lap (0-500 m and 5000-5500 m) then the last 2.5 km.
const stretches = courseKeyStretches(crit);

const options = {
  rideId: "course-abc",
  courseId: crit.id,
  courseName: crit.name,
  ftpAtRide: 250,
  endedAtMs: 1_700_000_000_000,
  distanceM: 10_000,
};

function start(): CourseRideState {
  return initCourseRideState(
    segments,
    stretches,
    defaultBudgetConfig(250),
    83,
  );
}

function ride(watts: number, maxTicks: number): CourseRideState {
  let state = start();
  for (let i = 0; i < maxTicks && state.status === "active"; i++) {
    state = courseRideReducer(state, { type: "tick", watts, dt: 1 });
  }
  return state;
}

describe("courseSignature", () => {
  it("uses an already-namespaced course id as-is", () => {
    expect(courseSignature("course:the-crit")).toBe("course:the-crit");
  });

  it("namespaces an id that lacks the prefix", () => {
    expect(courseSignature("the-crit")).toBe("course:the-crit");
  });
});

describe("buildCourseCommit on a finished course", () => {
  const finished = ride(300, 2000);

  it("reports the ride completed with a finish time", () => {
    const { result } = buildCourseCommit(finished, options);

    expect(finished.status).toBe("ended");
    expect(result.completed).toBe(true);
    expect(result.finishTimeSec).toBe(Math.round(finished.elapsedSec));
  });

  it("records the elevation climbed", () => {
    // Two laps of a 500 m pitch at 8% = 80 m.
    expect(buildCourseCommit(finished, options).result.elevationGainM).toBe(80);
  });

  it("keeps one split row per stretch instance", () => {
    const { result } = buildCourseCommit(finished, options);

    expect(result.splits).toHaveLength(3);
    expect(result.splits.map((s) => s.lap)).toEqual([0, 1, 1]);
    expect(result.splits.map((s) => s.segmentId)).toEqual([
      "k0",
      "k0",
      "finale",
    ]);
  });

  it("marks the ride complete and never cracked", () => {
    const { commit } = buildCourseCommit(finished, options);

    expect(commit.endReason).toBe("completed");
    expect(commit.cracked).toBe(false);
    expect(commit.burnAtCrackJ).toBeNull();
    expect(commit.records).toEqual([]);
  });

  it("flags the ride as target-free for the capacity model", () => {
    expect(buildCourseCommit(finished, options).commit.freeRide).toBe(true);
  });

  it("labels the outcome with the course", () => {
    const { commit } = buildCourseCommit(finished, options);

    expect(commit.workoutName).toBe("Test Crit");
    expect(commit.workoutSignature).toBe(courseSignature("course:test"));
  });

  it("carries the result onto the commit for persistence", () => {
    const { commit, result } = buildCourseCommit(finished, options);

    expect(commit.courseResult).toEqual(result);
  });
});

describe("buildCourseCommit on a DNF", () => {
  const abandoned = courseRideReducer(ride(300, 3), { type: "end" });

  it("has no finish time", () => {
    const { result } = buildCourseCommit(abandoned, options);

    expect(result.completed).toBe(false);
    expect(result.finishTimeSec).toBeNull();
  });

  it("still saves the splits that were ridden", () => {
    const { result } = buildCourseCommit(abandoned, options);

    expect(result.splits.length).toBeGreaterThan(0);
    expect(result.splits.every((s) => s.elapsedSec > 0)).toBe(true);
  });

  it("marks the outcome abandoned and uncounted", () => {
    const { commit } = buildCourseCommit(abandoned, options);

    expect(commit.endReason).toBe("abandoned");
    expect(commit.countsAsCompletedRide).toBe(false);
  });
});

describe("courseRecordCandidates", () => {
  it("folds several laps of one segment down to the ride's fastest", () => {
    const result = {
      courseId: "course:test",
      completed: true,
      finishTimeSec: 300,
      elevationGainM: 16,
      splits: [
        {
          segmentId: "s1",
          lap: 0,
          name: "The pitch",
          elapsedSec: 40,
          avgWatts: 300,
        },
        {
          segmentId: "s1",
          lap: 1,
          name: "The pitch",
          elapsedSec: 34,
          avgWatts: 320,
        },
      ],
    };

    const candidates = courseRecordCandidates(result);

    expect(candidates.bestSegmentSec).toEqual({ s1: 34 });
    expect(candidates.finishTimeSec).toBe(300);
  });

  it("offers nothing from a DNF", () => {
    const candidates = courseRecordCandidates({
      courseId: "course:test",
      completed: false,
      finishTimeSec: null,
      elevationGainM: 4,
      splits: [
        {
          segmentId: "s1",
          lap: 0,
          name: "The pitch",
          elapsedSec: 12,
          avgWatts: 300,
        },
      ],
    });

    expect(candidates.finishTimeSec).toBeNull();
    expect(candidates.bestSegmentSec).toEqual({});
  });
});

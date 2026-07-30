import { expandCourse } from "@/courses/expand";
import type { Course } from "@/courses/types";
import {
  courseRideAvgWatts,
  courseRideReducer,
  initCourseRideState,
} from "@/game/courseReducer";
import { defaultBudgetConfig } from "@/game/effortBudget";
import type { CourseRideState } from "@/game/types";

const shortCourse: Course = {
  id: "course:test",
  name: "Test",
  description: "",
  archetype: "flat",
  segments: [
    { id: "s0", name: "First", distanceM: 200, gradePct: 0 },
    { id: "s1", name: "Second", distanceM: 200, gradePct: 0 },
  ],
};

const segments = expandCourse(shortCourse);

function start(): CourseRideState {
  return initCourseRideState(segments, defaultBudgetConfig(250), 83);
}

/** Drive the ride at a steady effort until `predicate` holds or we give up. */
function run(
  state: CourseRideState,
  watts: number,
  maxTicks: number,
  predicate: (s: CourseRideState) => boolean = () => false,
): CourseRideState {
  let current = state;
  for (let i = 0; i < maxTicks && !predicate(current); i++) {
    current = courseRideReducer(current, { type: "tick", watts, dt: 1 });
  }
  return current;
}

describe("initCourseRideState", () => {
  it("starts at the line, stationary, on the first segment", () => {
    const state = start();

    expect(state.distanceM).toBe(0);
    expect(state.speedMps).toBe(0);
    expect(state.segmentIndex).toBe(0);
    expect(state.status).toBe("active");
    expect(state.endReason).toBeNull();
  });

  it("knows the whole course length up front", () => {
    expect(start().totalDistanceM).toBe(400);
  });

  it("opens one split per segment instance", () => {
    expect(start().splits).toHaveLength(2);
  });
});

describe("courseRideReducer tick", () => {
  it("moves the rider down the course", () => {
    const state = run(start(), 200, 5);

    expect(state.distanceM).toBeGreaterThan(0);
    expect(state.speedMps).toBeGreaterThan(0);
    expect(state.elapsedSec).toBe(5);
  });

  it("accumulates the effort budget and max watts", () => {
    const state = run(start(), 300, 3);

    expect(state.effort.burnedJ).toBeGreaterThan(0);
    expect(state.maxWatts).toBe(300);
  });

  it("credits time to the segment the rider was on when the tick began", () => {
    const state = run(start(), 200, 2);

    expect(state.splits[0].elapsedSec).toBe(2);
    expect(state.splits[1].elapsedSec).toBe(0);
  });

  it("advances the segment index across a boundary", () => {
    const state = run(start(), 250, 200, (s) => s.distanceM >= 200);

    expect(state.segmentIndex).toBe(1);
  });

  it("ends itself on completing the course", () => {
    const state = run(start(), 250, 400, (s) => s.status === "ended");

    expect(state.status).toBe("ended");
    expect(state.endReason).toBe("completed");
    expect(state.distanceM).toBe(400);
  });

  it("never overshoots the finish", () => {
    const state = run(start(), 600, 400, (s) => s.status === "ended");

    expect(state.distanceM).toBe(400);
  });

  it("ignores ticks once ended", () => {
    const ended = courseRideReducer(start(), { type: "end" });
    const after = courseRideReducer(ended, { type: "tick", watts: 300, dt: 1 });

    expect(after).toBe(ended);
  });

  it("credits paused time without advancing the ride or the course", () => {
    const paused = courseRideReducer(run(start(), 200, 3), { type: "pause" });
    const after = courseRideReducer(paused, { type: "tick", watts: 300, dt: 5 });

    expect(after.pausedSec).toBe(5);
    expect(after.elapsedSec).toBe(3);
    expect(after.distanceM).toBe(paused.distanceM);
  });
});

describe("courseRideReducer end", () => {
  it("marks an early exit abandoned", () => {
    const state = courseRideReducer(run(start(), 200, 2), { type: "end" });

    expect(state.status).toBe("ended");
    expect(state.endReason).toBe("abandoned");
  });

  it("does not relabel a course the rider already finished", () => {
    const finished = run(start(), 250, 400, (s) => s.status === "ended");
    const after = courseRideReducer(finished, { type: "end" });

    expect(after.endReason).toBe("completed");
  });
});

describe("courseRideAvgWatts", () => {
  it("is the time-weighted mean", () => {
    let state = courseRideReducer(start(), { type: "tick", watts: 300, dt: 2 });
    state = courseRideReducer(state, { type: "tick", watts: 100, dt: 2 });

    expect(courseRideAvgWatts(state)).toBe(200);
  });

  it("is zero before the first tick", () => {
    expect(courseRideAvgWatts(start())).toBe(0);
  });
});

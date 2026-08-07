import { expandCourse } from "@/courses/expand";
import { courseKeyStretches } from "@/courses/keyStretches";
import {
  courseRideAvgWatts,
  courseRideReducer,
  initCourseRideState,
} from "@/game/courseReducer";
import { defaultBudgetConfig } from "@/game/effortBudget";
import type { Course, CourseRideState } from "@/utilities/types";

const shortCourse: Course = {
  id: "course:test",
  name: "Test",
  description: "",
  archetype: "flat",
  source: "catalog",
  segments: [
    { id: "s0", name: "First", distanceM: 200, gradePct: 0 },
    { id: "s1", name: "Second", distanceM: 200, gradePct: 0 },
  ],
};

const segments = expandCourse(shortCourse);

const stretches = courseKeyStretches(shortCourse);

function start(): CourseRideState {
  return initCourseRideState(
    segments,
    stretches,
    defaultBudgetConfig(250),
    83,
  );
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

  it("opens one split per key stretch, not per segment", () => {
    // Two segments, but a flat 400 m course has only the finale worth naming.
    expect(start().splits).toHaveLength(1);
    expect(start().splits[0].segmentId).toBe("finale");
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

  it("credits nothing while the rider is on connecting road", () => {
    // The finale does not begin until 300 m; two ticks get nowhere near it.
    const state = run(start(), 200, 2);

    expect(state.distanceM).toBeGreaterThan(0);
    expect(state.splits[0].elapsedSec).toBe(0);
  });

  it("credits the finale once the rider is inside it", () => {
    const state = run(start(), 250, 400, (s) => s.distanceM >= 350);

    expect(state.splits[0].elapsedSec).toBeGreaterThan(0);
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

describe("splits over key stretches", () => {
  const climbCourse: Course = {
    id: "course:climb",
    name: "Climb",
    description: "",
    archetype: "climb",
    source: "catalog",
    segments: [
      { id: "s0", name: "Approach", distanceM: 4000, gradePct: 0 },
      { id: "s1", name: "The climb", distanceM: 4000, gradePct: 6 },
      { id: "s2", name: "Run-out", distanceM: 2000, gradePct: 0 },
    ],
  };

  // The climb runs 4-8 km and the finale starts at 7.5 km, so the climb is cut
  // back to it: two stretches, `k0-cut` then `finale`.
  const climbStretches = courseKeyStretches(climbCourse);

  it("opens one split per key stretch instance", () => {
    const state = initCourseRideState(
      expandCourse(climbCourse),
      climbStretches,
      defaultBudgetConfig(250),
      83,
    );

    expect(state.splits.map((s) => s.segmentId)).toEqual(["k0-cut", "finale"]);
  });

  it("leaves every split empty while the rider is on the approach", () => {
    let state = initCourseRideState(
      expandCourse(climbCourse),
      climbStretches,
      defaultBudgetConfig(250),
      83,
    );

    for (let i = 0; i < 10; i++) {
      state = courseRideReducer(state, { type: "tick", watts: 200, dt: 1 });
    }

    expect(state.distanceM).toBeGreaterThan(0);
    expect(state.splits.every((split) => split.elapsedSec === 0)).toBe(true);
  });
});

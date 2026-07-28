import {
  addInterval,
  emptyWorkout,
  moveSegment,
  removeInterval,
  updateInterval,
} from "@/workouts/edit";
import { ride, seg, workout } from "@/workouts/testing/helpers";
import type { RideInterval } from "@/workouts/types";

const counter = () => {
  let n = 0;
  return () => `new${n++}`;
};

describe("emptyWorkout", () => {
  it("starts with no segments and a default name", () => {
    const created = emptyWorkout(counter());
    expect(created.segments).toEqual([]);
    expect(created.name).toBe("New Workout");
    expect(created.source).toBe("user");
  });
});

describe("addInterval", () => {
  it("appends an interval segment at the top level", () => {
    const result = addInterval(workout([]), counter());
    expect(result.segments).toHaveLength(1);
    expect(result.segments[0].kind).toBe("interval");
  });

  it("gives the new interval a sensible default", () => {
    const [only] = addInterval(workout([]), counter()).segments;
    if (only.kind !== "interval") throw new Error("expected an interval segment");
    expect(only.interval.duration).toBe(300);
    expect(only.interval.powerValue).toBe(65);
    expect(only.interval.powerType).toBe("percent");
  });

  it("keeps existing segments", () => {
    const result = addInterval(workout([seg("s0", ride(600, 50))]), counter());
    expect(result.segments).toHaveLength(2);
  });

  it("does not mutate the input", () => {
    const original = workout([]);
    addInterval(original, counter());
    expect(original.segments).toHaveLength(0);
  });
});

describe("updateInterval", () => {
  it("patches the matching interval", () => {
    const target = ride(600, 50);
    const result = updateInterval(workout([seg("s0", target)]), target.id, { duration: 900 });
    const [only] = result.segments;
    if (only.kind !== "interval") throw new Error("expected an interval segment");
    expect(only.interval.duration).toBe(900);
    expect(only.interval.powerValue).toBe(50);
  });

  it("leaves other intervals alone", () => {
    const a = ride(600, 50);
    const b = ride(300, 90);
    const result = updateInterval(workout([seg("s0", a), seg("s1", b)]), a.id, { duration: 60 });
    const second = result.segments[1];
    if (second.kind !== "interval") throw new Error("expected an interval segment");
    expect(second.interval.duration).toBe(300);
  });

  it("deletes the key instead of setting it to undefined, so Firestore never sees it", () => {
    const target: RideInterval = { ...ride(600, 50), targetRpm: 90 };
    const result = updateInterval(workout([seg("s0", target)]), target.id, {
      targetRpm: undefined,
    });
    const [only] = result.segments;
    if (only.kind !== "interval") throw new Error("expected an interval segment");
    expect("targetRpm" in only.interval).toBe(false);
  });
});

describe("removeInterval", () => {
  it("drops the segment holding that interval", () => {
    const target = ride(600, 50);
    const result = removeInterval(workout([seg("s0", target), seg("s1", ride(300, 90))]), target.id);
    expect(result.segments).toHaveLength(1);
  });
});

describe("moveSegment", () => {
  it("moves a segment up", () => {
    const w = workout([seg("s0", ride(600, 50)), seg("s1", ride(300, 90))]);
    expect(moveSegment(w, "s1", "up").segments.map((s) => s.id)).toEqual(["s1", "s0"]);
  });

  it("moves a segment down", () => {
    const w = workout([seg("s0", ride(600, 50)), seg("s1", ride(300, 90))]);
    expect(moveSegment(w, "s0", "down").segments.map((s) => s.id)).toEqual(["s1", "s0"]);
  });

  it("is a no-op at the top edge", () => {
    const w = workout([seg("s0", ride(600, 50)), seg("s1", ride(300, 90))]);
    expect(moveSegment(w, "s0", "up").segments.map((s) => s.id)).toEqual(["s0", "s1"]);
  });

  it("is a no-op at the bottom edge", () => {
    const w = workout([seg("s0", ride(600, 50)), seg("s1", ride(300, 90))]);
    expect(moveSegment(w, "s1", "down").segments.map((s) => s.id)).toEqual(["s0", "s1"]);
  });

  it("is a no-op for an unknown id", () => {
    const w = workout([seg("s0", ride(600, 50))]);
    expect(moveSegment(w, "missing", "up").segments.map((s) => s.id)).toEqual(["s0"]);
  });
});

import type { RideInterval } from "@/utilities/types";
import {
  addInterval,
  addIntervalToBlock,
  addRepeat,
  emptyWorkout,
  moveChild,
  moveSegment,
  removeInterval,
  removeSegment,
  updateInterval,
  updateRepeat,
} from "@/workouts/edit";
import { ride, repeat, seg, workout } from "@/workouts/testing/helpers";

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

  it("deletes an own undefined patch value instead of letting it reach Firestore", () => {
    const target: RideInterval = { ...ride(600, 50), targetRpm: 90 };
    const result = updateInterval(workout([seg("s0", target)]), target.id, {
      targetRpm: undefined,
    });
    const [only] = result.segments;
    if (only.kind !== "interval") throw new Error("expected an interval segment");
    expect(Object.prototype.hasOwnProperty.call(only.interval, "targetRpm")).toBe(false);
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

describe("addRepeat", () => {
  it("appends an empty block with two reps", () => {
    const result = addRepeat(workout([]), counter());
    const [only] = result.segments;
    if (only.kind !== "repeat") throw new Error("expected a repeat block");
    expect(only.reps).toBe(2);
    expect(only.children).toEqual([]);
  });
});

describe("addIntervalToBlock", () => {
  it("appends a child to the named block", () => {
    const withBlock = addRepeat(workout([]), counter());
    const blockId = withBlock.segments[0].id;
    const result = addIntervalToBlock(withBlock, blockId, counter());
    const [only] = result.segments;
    if (only.kind !== "repeat") throw new Error("expected a repeat block");
    expect(only.children).toHaveLength(1);
    expect(only.children[0].powerValue).toBe(65);
  });

  it("leaves other segments untouched", () => {
    const w = workout([seg("s0", ride(600, 50)), repeat("s1", 2, [])]);
    const result = addIntervalToBlock(w, "s1", counter());
    expect(result.segments[0]).toEqual(w.segments[0]);
  });

  it("is a no-op for an unknown block id", () => {
    const w = workout([repeat("s0", 2, [])]);
    expect(addIntervalToBlock(w, "missing", counter())).toEqual(w);
  });
});

describe("updateRepeat", () => {
  it("changes the rep count", () => {
    const w = workout([repeat("s0", 2, [ride(120, 100)])]);
    const block = updateRepeat(w, "s0", { reps: 5 }).segments[0];
    if (block.kind !== "repeat") throw new Error("expected a repeat block");
    expect(block.reps).toBe(5);
  });

  it("leaves children alone", () => {
    const w = workout([repeat("s0", 2, [ride(120, 100)])]);
    const block = updateRepeat(w, "s0", { reps: 5 }).segments[0];
    if (block.kind !== "repeat") throw new Error("expected a repeat block");
    expect(block.children).toHaveLength(1);
  });
});

describe("removeSegment", () => {
  it("drops a whole repeat block including its children", () => {
    const w = workout([seg("s0", ride(600, 50)), repeat("s1", 3, [ride(120, 100)])]);
    expect(removeSegment(w, "s1").segments.map((s) => s.id)).toEqual(["s0"]);
  });
});

describe("moveChild", () => {
  it("reorders within its own block", () => {
    const a = ride(120, 100);
    const b = ride(60, 50);
    const w = workout([repeat("s0", 2, [a, b])]);
    const block = moveChild(w, "s0", b.id, "up").segments[0];
    if (block.kind !== "repeat") throw new Error("expected a repeat block");
    expect(block.children.map((c) => c.id)).toEqual([b.id, a.id]);
  });

  it("is a no-op at the block's edge", () => {
    const a = ride(120, 100);
    const b = ride(60, 50);
    const w = workout([repeat("s0", 2, [a, b])]);
    const block = moveChild(w, "s0", a.id, "up").segments[0];
    if (block.kind !== "repeat") throw new Error("expected a repeat block");
    expect(block.children.map((c) => c.id)).toEqual([a.id, b.id]);
  });

  it("never moves a child out of its block", () => {
    const a = ride(120, 100);
    const w = workout([seg("s0", ride(600, 50)), repeat("s1", 2, [a])]);
    const result = moveChild(w, "s1", a.id, "up");
    expect(result.segments.map((s) => s.id)).toEqual(["s0", "s1"]);
  });
});

describe("updateInterval on a ramp", () => {
  it("sets powerEndValue", () => {
    const target = ride(600, 45);
    const result = updateInterval(workout([seg("s0", target)]), target.id, {
      powerEndValue: 75,
    });
    const [only] = result.segments;
    if (only.kind !== "interval") throw new Error("expected an interval segment");
    expect(only.interval.powerEndValue).toBe(75);
  });

  it("clears powerEndValue back to a constant interval", () => {
    const target = ride(600, 45, 75);
    expect(target.powerEndValue).toBe(75);
    const result = updateInterval(workout([seg("s0", target)]), target.id, {
      powerEndValue: null,
    });
    const [only] = result.segments;
    if (only.kind !== "interval") throw new Error("expected an interval segment");
    // Must be an explicit `null`, not an own `undefined` value and not an
    // absent key — powerEndValue is a required field under the null
    // contract, so it is always present.
    expect(only.interval.powerEndValue).toBeNull();
  });

  it("patches a child inside a repeat block", () => {
    const child = ride(120, 100);
    const result = updateInterval(workout([repeat("s0", 3, [child])]), child.id, {
      powerValue: 110,
    });
    const block = result.segments[0];
    if (block.kind !== "repeat") throw new Error("expected a repeat block");
    expect(block.children[0].powerValue).toBe(110);
  });
});

import { duplicateWorkout } from "@/workouts/duplicate";
import { repeat, ride, seg, workout } from "@/workouts/testing/helpers";
import { MAX_NAME_LEN } from "@/workouts/validate";

const counter = () => {
  let n = 0;
  return () => `new${n++}`;
};

const source = () =>
  workout([seg("s0", ride(600, 60)), repeat("s1", 3, [ride(120, 100), ride(60, 50)])], {
    id: "catalog:antelope",
    name: "Antelope",
    source: "catalog",
  });

describe("duplicateWorkout", () => {
  it("marks the copy as the rider's own", () => {
    const copy = duplicateWorkout(source(), "uid-1", counter());
    expect(copy.source).toBe("user");
    expect(copy.authorUid).toBe("uid-1");
  });

  it("gives the copy a fresh id", () => {
    const copy = duplicateWorkout(source(), "uid-1", counter());
    expect(copy.id).toBe("new0");
  });

  it("suffixes the name", () => {
    expect(duplicateWorkout(source(), "uid-1", counter()).name).toBe("Antelope (copy)");
  });

  it("keeps the suffixed name within the validation limit", () => {
    const longName = workout(source().segments, { name: "y".repeat(MAX_NAME_LEN) });
    expect(duplicateWorkout(longName, "uid-1", counter()).name.length).toBeLessThanOrEqual(
      MAX_NAME_LEN
    );
  });

  it("regenerates every segment and child id", () => {
    const copy = duplicateWorkout(source(), "uid-1", counter());
    const ids = copy.segments.flatMap((s) =>
      s.kind === "interval" ? [s.id, s.interval.id] : [s.id, ...s.children.map((c) => c.id)]
    );
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => id.startsWith("new"))).toBe(true);
  });

  it("preserves durations, targets and reps", () => {
    const copy = duplicateWorkout(source(), "uid-1", counter());
    const block = copy.segments[1];
    expect(block.kind).toBe("repeat");
    if (block.kind !== "repeat") throw new Error("expected a repeat block");
    expect(block.reps).toBe(3);
    expect(block.children.map((c) => c.powerValue)).toEqual([100, 50]);
  });

  it("leaves the source untouched", () => {
    const original = source();
    duplicateWorkout(original, "uid-1", counter());
    expect(original.id).toBe("catalog:antelope");
    expect(original.source).toBe("catalog");
  });

  it("drops the source timestamps", () => {
    const stamped = workout(source().segments, { createdAt: "then", updatedAt: "then" });
    const copy = duplicateWorkout(stamped, "uid-1", counter());
    expect(copy.createdAt).toBeUndefined();
    expect(copy.updatedAt).toBeUndefined();
  });
});

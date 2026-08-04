import { expandWorkout, resolveWatts } from "@/workouts/expand";
import { FTP, repeat, ride, seg, workout } from "@/workouts/testing/helpers";

describe("expandWorkout", () => {
  it("passes interval segments through", () => {
    const result = expandWorkout(workout([seg("s0", ride(60, 50))]));
    expect(result).toHaveLength(1);
    expect(result[0].duration).toBe(60);
  });

  it("emits a repeat block's children once per rep, in order", () => {
    const result = expandWorkout(
      workout([repeat("s0", 3, [ride(120, 110), ride(120, 50)])])
    );
    expect(result).toHaveLength(6);
    expect(result.map((i) => i.powerValue)).toEqual([110, 50, 110, 50, 110, 50]);
  });

  it("interleaves interval and repeat segments in authored order", () => {
    const result = expandWorkout(
      workout([
        seg("s0", ride(600, 45)),
        repeat("s1", 2, [ride(120, 110)]),
        seg("s2", ride(300, 50)),
      ])
    );
    expect(result.map((i) => i.duration)).toEqual([600, 120, 120, 300]);
  });

  it("gives every expanded interval a deterministic derived id", () => {
    const child = ride(120, 110);
    const result = expandWorkout(workout([repeat("s0", 2, [child])]));
    expect(result.map((i) => i.id)).toEqual([`s0:0:${child.id}`, `s0:1:${child.id}`]);
  });

  it("produces stable ids across repeated calls on the same workout", () => {
    const w = workout([repeat("s0", 2, [ride(60, 100)])]);
    expect(expandWorkout(w).map((i) => i.id)).toEqual(expandWorkout(w).map((i) => i.id));
  });

  it("preserves a ramp as one interval rather than subdividing it", () => {
    const result = expandWorkout(workout([seg("s0", ride(600, 45, 75))]));
    expect(result).toHaveLength(1);
    expect(result[0].powerEndValue).toBe(75);
  });

  it("emits nothing for a repeat block with no children", () => {
    expect(expandWorkout(workout([repeat("s0", 4, [])]))).toEqual([]);
  });
});

describe("resolveWatts", () => {
  it("resolves a percent target against FTP", () => {
    expect(resolveWatts(ride(60, 80), FTP)).toEqual({ startW: 200, endW: 200 });
  });

  it("passes a watts target through unchanged", () => {
    const watts = { ...ride(60, 0), powerValue: 210, powerType: "watts" as const };
    expect(resolveWatts(watts, FTP)).toEqual({ startW: 210, endW: 210 });
  });

  it("resolves both endpoints of a ramp", () => {
    expect(resolveWatts(ride(600, 40, 80), FTP)).toEqual({ startW: 100, endW: 200 });
  });
});

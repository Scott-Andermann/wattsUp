import type { RideInterval } from "@/utilities/types";
import { repeat, ride, seg, workout } from "@/workouts/testing/helpers";
import { MAX_NAME_LEN, validateWorkout } from "@/workouts/validate";

const valid = () => workout([seg("s0", ride(600, 60)), repeat("s1", 3, [ride(120, 100)])]);

const codes = (w: Parameters<typeof validateWorkout>[0]) =>
  validateWorkout(w).errors.map((e) => e.message);

describe("validateWorkout", () => {
  it("accepts a well-formed workout", () => {
    expect(validateWorkout(valid())).toEqual({ ok: true, errors: [] });
  });

  it("rejects an empty name", () => {
    expect(codes(workout(valid().segments, { name: "  " }))).toContain("Name is required");
  });

  it("rejects a name over the length limit", () => {
    const long = "x".repeat(MAX_NAME_LEN + 1);
    expect(codes(workout(valid().segments, { name: long }))).toContain(
      `Name must be ${MAX_NAME_LEN} characters or fewer`
    );
  });

  it("rejects a workout with no intervals after expansion", () => {
    expect(codes(workout([repeat("s0", 4, [])]))).toContain("Workout needs at least one interval");
  });

  it("rejects an interval shorter than the minimum", () => {
    expect(codes(workout([seg("s0", ride(4, 60))]))).toContain(
      "Interval must be between 5s and 4h"
    );
  });

  it("rejects an interval longer than the maximum", () => {
    expect(codes(workout([seg("s0", ride(14401, 60))]))).toContain(
      "Interval must be between 5s and 4h"
    );
  });

  it("rejects a percent target outside 1-200", () => {
    expect(codes(workout([seg("s0", ride(600, 201))]))).toContain(
      "Power must be between 1% and 200% FTP"
    );
  });

  it("rejects a watts target outside 1-2000", () => {
    const tooBig = { ...ride(600, 0), powerValue: 2001, powerType: "watts" as const };
    expect(codes(workout([seg("s0", tooBig)]))).toContain("Power must be between 1W and 2000W");
  });

  it("applies the same bounds to a ramp's end value", () => {
    expect(codes(workout([seg("s0", ride(600, 50, 250))]))).toContain(
      "Power must be between 1% and 200% FTP"
    );
  });

  it("rejects reps outside 2-20", () => {
    expect(codes(workout([repeat("s0", 1, [ride(120, 100)])]))).toContain(
      "Repeat must be between 2 and 20 reps"
    );
    expect(codes(workout([repeat("s0", 21, [ride(120, 100)])]))).toContain(
      "Repeat must be between 2 and 20 reps"
    );
  });

  it("rejects a repeat block with no children", () => {
    expect(codes(workout([seg("s0", ride(600, 60)), repeat("s1", 3, [])]))).toContain(
      "Repeat needs at least one interval"
    );
  });

  it("attributes repeat-block child errors to each child, not the block", () => {
    const tooShort = ride(2, 100);
    const powerTooHigh = ride(120, 250);
    const result = validateWorkout(workout([repeat("s0", 2, [tooShort, powerTooHigh])]));
    const paths = result.errors.map((e) => e.path);
    expect(result.errors.length).toBe(2);
    expect(paths[0]).toBe(tooShort.id);
    expect(paths[1]).toBe(powerTooHigh.id);
    expect(paths[0]).not.toBe("s0");
    expect(paths[1]).not.toBe("s0");
  });

  it("rejects a workout longer than six hours", () => {
    expect(codes(workout([repeat("s0", 6, [ride(3700, 60)])]))).toContain(
      "Workout must be 6h or shorter"
    );
  });

  it("requires percent power on catalog workouts", () => {
    const wattsInterval = { ...ride(600, 0), powerValue: 200, powerType: "watts" as const };
    const catalog = workout([seg("s0", wattsInterval)], { source: "catalog" });
    expect(codes(catalog)).toContain("Catalog workouts must use %FTP, not watts");
  });

  it("allows watts power on rider-authored workouts", () => {
    const wattsInterval = { ...ride(600, 0), powerValue: 200, powerType: "watts" as const };
    expect(validateWorkout(workout([seg("s0", wattsInterval)])).ok).toBe(true);
  });

  it("reports the path of the offending interval", () => {
    const result = validateWorkout(workout([seg("s0", ride(600, 60)), seg("s1", ride(2, 60))]));
    expect(result.errors[0].path).toBe("s1");
  });

  it("rejects a non-finite duration instead of letting < and > pass it through", () => {
    // `ride()` always supplies numbers, so a malformed runtime value (e.g. from a
    // typo'd authored segment) has to be built directly. The cast is the point:
    // duration is `undefined` at runtime despite the type saying `number`.
    const malformed = { ...ride(600, 60), duration: undefined } as unknown as RideInterval;
    expect(codes(workout([seg("s0", malformed)]))).toContain(
      "Interval must be between 5s and 4h"
    );
  });

  it("rejects a NaN powerValue instead of letting < and > pass it through", () => {
    const malformed = { ...ride(600, 60), powerValue: NaN };
    expect(codes(workout([seg("s0", malformed)]))).toContain(
      "Power must be between 1% and 200% FTP"
    );
  });

  it("accepts a generated workout with no segments", () => {
    const generated = workout([], { name: "FTP Ramp Test", mode: "ftpRamp", source: "catalog" });
    expect(validateWorkout(generated)).toEqual({ ok: true, errors: [] });
  });

  it("still requires a name on a generated workout", () => {
    const generated = workout([], { name: "", mode: "ftpRamp", source: "catalog" });
    expect(validateWorkout(generated).errors.map((e) => e.message)).toContain("Name is required");
  });

  it("still rejects an authored workout with no segments", () => {
    expect(codes(workout([]))).toContain("Workout needs at least one interval");
  });
});

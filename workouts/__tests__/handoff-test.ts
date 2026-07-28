import { flattenRampsToMean, loadRideIntervals } from "@/workouts/handoff";
import { ride, seg, workout } from "@/workouts/testing/helpers";

const mockResolveWorkout = jest.fn();

jest.mock("@/workouts/resolve", () => ({
  resolveWorkout: (id: string) => mockResolveWorkout(id),
}));

beforeEach(() => {
  jest.clearAllMocks();
});

describe("flattenRampsToMean", () => {
  it("replaces a ramp with its mean target", () => {
    const [flat] = flattenRampsToMean([ride(600, 40, 80)]);
    expect(flat.powerValue).toBe(60);
    expect("powerEndValue" in flat).toBe(false);
  });

  it("rounds a fractional mean", () => {
    const [flat] = flattenRampsToMean([ride(600, 45, 80)]);
    expect(flat.powerValue).toBe(63);
  });

  it("leaves a constant interval untouched", () => {
    const constant = ride(600, 70);
    expect(flattenRampsToMean([constant])).toEqual([constant]);
  });

  it("preserves duration and power type", () => {
    const [flat] = flattenRampsToMean([ride(600, 40, 80)]);
    expect(flat.duration).toBe(600);
    expect(flat.powerType).toBe("percent");
  });
});

describe("loadRideIntervals", () => {
  it("expands the workout and flattens its ramps", async () => {
    mockResolveWorkout.mockResolvedValue(
      workout([seg("s0", ride(600, 40, 80)), seg("s1", ride(300, 90))])
    );
    const intervals = await loadRideIntervals("catalog:antelope");
    expect(intervals?.map((i) => i.powerValue)).toEqual([60, 90]);
  });

  it("returns null for an unknown workout", async () => {
    mockResolveWorkout.mockResolvedValue(null);
    expect(await loadRideIntervals("gone")).toBeNull();
  });

  it("returns null for a workout that expands to no intervals", async () => {
    mockResolveWorkout.mockResolvedValue(workout([]));
    expect(await loadRideIntervals("empty")).toBeNull();
  });
});

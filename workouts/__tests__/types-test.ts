import type { RideInterval as GameRideInterval } from "@/game/types";
import type { RideInterval, Workout } from "@/workouts/types";

describe("workout types", () => {
  it("re-exports RideInterval from game/types so gamification imports keep working", () => {
    const interval: RideInterval = {
      id: "a",
      duration: 60,
      powerValue: 100,
      powerType: "percent",
    };
    const asGameType: GameRideInterval = interval;
    expect(asGameType.duration).toBe(60);
  });

  it("allows a ramp via powerEndValue", () => {
    const ramp: RideInterval = {
      id: "b",
      duration: 300,
      powerValue: 45,
      powerEndValue: 75,
      powerType: "percent",
    };
    expect(ramp.powerEndValue).toBe(75);
  });

  it("models a workout as authored segments", () => {
    const workout: Workout = {
      id: "w1",
      name: "Test",
      description: "",
      source: "user",
      segments: [
        { kind: "interval", id: "s0", interval: { id: "i0", duration: 60, powerValue: 50, powerType: "percent" } },
        {
          kind: "repeat",
          id: "s1",
          reps: 2,
          children: [{ id: "c0", duration: 120, powerValue: 100, powerType: "percent" }],
        },
      ],
    };
    expect(workout.segments).toHaveLength(2);
  });
});

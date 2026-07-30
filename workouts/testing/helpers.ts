import type { RideInterval, Workout, WorkoutSegment } from "@/utilities/types";

/** The FTP every fixture is built against. */
export const FTP = 250;

let counter = 0;

/** A percent-based interval. Pass `to` to make it a ramp. */
export const ride = (sec: number, pct: number, to?: number): RideInterval => ({
  id: `i${counter++}`,
  duration: sec,
  powerValue: pct,
  powerEndValue: to ?? null,
  powerType: "percent",
  targetRpm: null,
});

export const seg = (id: string, interval: RideInterval): WorkoutSegment => ({
  kind: "interval",
  id,
  interval,
});

export const repeat = (id: string, reps: number, children: RideInterval[]): WorkoutSegment => ({
  kind: "repeat",
  id,
  reps,
  children,
});

export const workout = (
  segments: WorkoutSegment[],
  overrides: Partial<Workout> = {}
): Workout => ({
  id: "w-test",
  name: "Test Workout",
  description: "",
  source: "user",
  segments,
  ...overrides,
});

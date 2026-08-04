import { createRideRecorder, recordingStats } from "@/game/rideRecorder";
import type { ResolvedTick, RideRecording } from "@/utilities/types";

const START = 1_700_000_000_000;

const reading = (over: Partial<ResolvedTick> = {}): ResolvedTick => ({
  watts: 200,
  cadence: 90,
  speedKph: 36,
  hr: 140,
  fresh: true,
  ...over,
});

/** Drive `seconds` of 1Hz riding from `START`, one sample per second. */
const rideFor = (
  recorder: ReturnType<typeof createRideRecorder>,
  seconds: number,
  tick: ResolvedTick = reading(),
) => {
  for (let i = 1; i <= seconds; i++) {
    recorder.record(tick, 1, START + i * 1000);
  }
};

describe("createRideRecorder", () => {
  it("records one sample per call", () => {
    const recorder = createRideRecorder(START);
    rideFor(recorder, 10);
    expect(recorder.snapshot().samples).toHaveLength(10);
  });

  it("stamps samples as offsets from the recording start", () => {
    const recorder = createRideRecorder(START);
    rideFor(recorder, 3);
    expect(recorder.snapshot().samples.map((s) => s.tMs)).toEqual([
      1000, 2000, 3000,
    ]);
  });

  it("leaves a gap in the offsets when recording skipped a stretch", () => {
    // What a pause looks like from in here: the caller simply does not call.
    const recorder = createRideRecorder(START);
    recorder.record(reading(), 1, START + 1000);
    recorder.record(reading(), 1, START + 61_000);
    expect(recorder.snapshot().samples.map((s) => s.tMs)).toEqual([1000, 61_000]);
  });

  it("integrates distance from speed", () => {
    // 36 kph is exactly 10 m/s, so 10 seconds is 100 metres.
    const recorder = createRideRecorder(START);
    rideFor(recorder, 10);
    expect(recorder.snapshot().distanceM).toBeCloseTo(100, 6);
  });

  it("carries cumulative distance on every sample", () => {
    const recorder = createRideRecorder(START);
    rideFor(recorder, 3);
    const distances = recorder.snapshot().samples.map((s) => s.distanceM);
    expect(distances[0]).toBeCloseTo(10, 6);
    expect(distances[2]).toBeCloseTo(30, 6);
  });

  it("scales distance by the tick's dt, not by sample count", () => {
    const recorder = createRideRecorder(START);
    recorder.record(reading(), 5, START + 5000);
    expect(recorder.snapshot().distanceM).toBeCloseTo(50, 6);
  });

  it("treats a trainer that reports no speed as covering no ground", () => {
    // A single NaN here would poison every later cumulative value.
    const recorder = createRideRecorder(START);
    rideFor(recorder, 10, reading({ speedKph: null }));
    const snapshot = recorder.snapshot();
    expect(snapshot.distanceM).toBe(0);
    expect(snapshot.samples.every((s) => Number.isFinite(s.distanceM))).toBe(true);
  });

  it("keeps null channels null rather than inventing zeroes", () => {
    const recorder = createRideRecorder(START);
    rideFor(recorder, 1, reading({ cadence: null, hr: null }));
    const [sample] = recorder.snapshot().samples;
    expect(sample.cadence).toBeNull();
    expect(sample.hr).toBeNull();
    expect(sample.watts).toBe(200);
  });

  it("reports the start it was given", () => {
    const recorder = createRideRecorder(START);
    rideFor(recorder, 1);
    expect(recorder.snapshot().startedAtMs).toBe(START);
  });

  it("hands out a snapshot the caller cannot write back into", () => {
    const recorder = createRideRecorder(START);
    rideFor(recorder, 2);
    const snapshot = recorder.snapshot();
    snapshot.samples.push(snapshot.samples[0]);
    expect(recorder.snapshot().samples).toHaveLength(2);
  });

  it("handles an hour of riding", () => {
    const recorder = createRideRecorder(START);
    rideFor(recorder, 3600);
    expect(recorder.snapshot().samples).toHaveLength(3600);
  });
});

describe("recordingStats", () => {
  const recording = (watts: number[]): RideRecording => ({
    startedAtMs: 0,
    distanceM: 0,
    samples: watts.map((w, i) => ({
      tMs: i * 1000,
      watts: w,
      cadence: null,
      speedKph: null,
      hr: null,
      distanceM: 0,
    })),
  });

  it("returns null for a recording with no samples", () => {
    expect(recordingStats(recording([]))).toBeNull();
  });

  it("averages and peaks the watts channel", () => {
    expect(recordingStats(recording([100, 200, 300]))).toEqual({
      avgWatts: 200,
      maxWatts: 300,
    });
  });

  it("rounds the average to whole watts", () => {
    expect(recordingStats(recording([100, 101]))?.avgWatts).toBe(101);
  });

  it("counts zero-watt coasting in the average", () => {
    // Coasting is riding. Dropping zeros would flatter every descent.
    expect(recordingStats(recording([0, 200]))?.avgWatts).toBe(100);
  });
});

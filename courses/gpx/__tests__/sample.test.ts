import type { TrackPoint } from "@/courses/gpx/geo";
import { sampleGrades } from "@/courses/gpx/sample";

/**
 * A ladder of points due north of each other, spaced so the total distance is
 * a known round number. One degree of latitude is ~111194.9 m, so 100 m is
 * 100 / 111194.9 degrees.
 */
const DEG_PER_M = 1 / 111194.9;

const ladder = (elevations: number[], spacingM: number): TrackPoint[] =>
  elevations.map((eleM, index) => ({
    lat: 45 + index * spacingM * DEG_PER_M,
    lon: 7,
    eleM,
  }));

describe("sampleGrades", () => {
  it("cuts a route into 100 m samples", () => {
    // Six points 100 m apart: 500 m of route.
    const samples = sampleGrades(ladder([0, 0, 0, 0, 0, 0], 100));

    expect(samples).toHaveLength(5);
    samples.forEach((sample) => expect(sample.distanceM).toBeCloseTo(100, 1));
  });

  it("computes grade as rise over run", () => {
    // Each 100 m gains 5 m: a 5% grade.
    const samples = sampleGrades(ladder([0, 5, 10, 15, 20, 25], 100));

    samples.forEach((sample) => expect(sample.gradePct).toBeCloseTo(5, 3));
  });

  it("interpolates elevation between trackpoints", () => {
    // Points 200 m apart, so every sample boundary lands mid-point.
    const samples = sampleGrades(ladder([0, 20, 40], 200));

    expect(samples).toHaveLength(4);
    samples.forEach((sample) => expect(sample.gradePct).toBeCloseTo(10, 3));
  });

  it("gives a trailing remainder of 50 m or more its own sample", () => {
    // 450 m of route: four 100 m samples and one 50 m sample.
    const samples = sampleGrades(ladder([0, 0, 0, 0, 0], 112.5));

    expect(samples).toHaveLength(5);
    expect(samples[4].distanceM).toBeCloseTo(50, 1);
  });

  it("folds a trailing remainder under 50 m into the sample before it", () => {
    // 430 m of route: three 100 m samples and one 130 m sample.
    const samples = sampleGrades(ladder([0, 0, 0, 0, 0], 107.5));

    expect(samples).toHaveLength(4);
    expect(samples[3].distanceM).toBeCloseTo(130, 1);
  });

  it("clamps a grade steeper than 15% and flags it", () => {
    // Each 100 m gains 25 m: a 25% grade, well past the cap.
    const samples = sampleGrades(ladder([0, 25, 50], 100));

    expect(samples[0].gradePct).toBe(15);
    expect(samples[0].clamped).toBe(true);
  });

  it("clamps a descent steeper than -15%", () => {
    const samples = sampleGrades(ladder([50, 25, 0], 100));

    expect(samples[0].gradePct).toBe(-15);
    expect(samples[0].clamped).toBe(true);
  });

  it("leaves a grade inside the cap alone", () => {
    const samples = sampleGrades(ladder([0, 12, 24], 100));

    expect(samples[0].gradePct).toBeCloseTo(12, 3);
    expect(samples[0].clamped).toBe(false);
  });

  it("keeps the unclamped grade alongside the clamped one", () => {
    // Each 100 m gains 25 m: a 25% grade, well past the cap.
    const samples = sampleGrades(ladder([0, 25, 50], 100));

    expect(samples[0].gradePct).toBe(15);
    expect(samples[0].rawPct).toBeCloseTo(25, 3);
  });

  it("keeps the raw grade on a descent too", () => {
    const samples = sampleGrades(ladder([50, 25, 0], 100));

    expect(samples[0].gradePct).toBe(-15);
    expect(samples[0].rawPct).toBeCloseTo(-25, 3);
  });

  it("matches the clamped grade when nothing was clamped", () => {
    const samples = sampleGrades(ladder([0, 12, 24], 100));

    expect(samples[0].rawPct).toBeCloseTo(samples[0].gradePct, 9);
  });
});

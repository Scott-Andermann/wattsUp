import type { GradeSample } from "@/courses/gpx/sample";
import { mergeSamples } from "@/courses/gpx/merge";

const sample = (gradePct: number, distanceM = 100): GradeSample => ({
  distanceM,
  gradePct,
  rawPct: gradePct,
  clamped: false,
});

describe("mergeSamples", () => {
  it("collapses a steady run into one segment", () => {
    const segments = mergeSamples([
      sample(5),
      sample(5),
      sample(5),
      sample(5),
    ]);

    expect(segments).toHaveLength(1);
    expect(segments[0].distanceM).toBe(400);
    expect(segments[0].gradePct).toBe(5);
  });

  it("keeps samples together while they stay inside the tolerance", () => {
    // Every sample is within 1.5% of the running average.
    const segments = mergeSamples([sample(5), sample(6), sample(6.4)]);

    expect(segments).toHaveLength(1);
  });

  it("starts a new segment when a sample breaks the tolerance", () => {
    const segments = mergeSamples([sample(1), sample(1), sample(8)]);

    expect(segments).toHaveLength(2);
    expect(segments[0].distanceM).toBe(200);
    expect(segments[1].distanceM).toBe(100);
    expect(segments[1].gradePct).toBe(8);
  });

  it("averages a segment's grade weighted by distance", () => {
    // 300 m at 6% then 100 m at 5%: (6*300 + 5*100) / 400 = 5.75 -> 5.8
    const segments = mergeSamples([
      sample(6, 300),
      sample(5, 100),
    ]);

    expect(segments).toHaveLength(1);
    expect(segments[0].gradePct).toBe(5.8);
  });

  it("gives every segment a stable id in order", () => {
    const segments = mergeSamples([sample(0), sample(8), sample(0)]);

    expect(segments.map((s) => s.id)).toEqual(["s0", "s1", "s2"]);
  });

  it("names segments by terrain and numbers each kind separately", () => {
    const segments = mergeSamples([
      sample(6), // Climb 1
      sample(0), // Flat 1
      sample(7), // Climb 2
      sample(-4), // Descent 1
      sample(1), // Rise 1
    ]);

    expect(segments.map((s) => s.name)).toEqual([
      "Climb 1",
      "Flat 1",
      "Climb 2",
      "Descent 1",
      "Rise 1",
    ]);
  });

  it("returns nothing for no samples", () => {
    expect(mergeSamples([])).toEqual([]);
  });

  it("compares against the running average, not the first sample", () => {
    // The average after two samples is 5.5. A fixed first-sample anchor of 5
    // would break here at |6.9 - 5| = 1.9 > 1.5; the running average keeps the
    // run together at |6.9 - 5.5| = 1.4.
    const segments = mergeSamples([sample(5), sample(6), sample(6.9)]);

    expect(segments).toHaveLength(1);
  });
});

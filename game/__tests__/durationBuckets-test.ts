import { bucketDuration } from "@/game/durationBuckets";

describe("bucketDuration", () => {
  it("returns a standard duration unchanged", () => {
    expect(bucketDuration(240)).toBe(240);
  });

  it("snaps a near-miss up to the nearest standard duration", () => {
    expect(bucketDuration(243)).toBe(240);
  });

  it("snaps a near-miss down to the nearest standard duration", () => {
    expect(bucketDuration(236)).toBe(240);
  });

  it("leaves a duration outside tolerance unbucketed", () => {
    // 200s is 16.7% off 240 and 33% off 180 — outside the 10% tolerance of both.
    expect(bucketDuration(200)).toBe(200);
  });

  it("picks the closest bucket when two are within tolerance", () => {
    // 60 is within 10% of nothing else; 63 is within tolerance of 60 only.
    expect(bucketDuration(63)).toBe(60);
  });

  it("rounds a fractional unbucketed duration", () => {
    expect(bucketDuration(200.4)).toBe(200);
  });
});

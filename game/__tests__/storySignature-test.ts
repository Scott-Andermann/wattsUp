import { interval } from "@/game/__tests__/helpers";
import {
  mulberry32,
  resolveTargetWatts,
  seedFromSignature,
  storySignature,
} from "@/game/storySignature";

describe("resolveTargetWatts", () => {
  it("passes absolute watts through", () => {
    expect(resolveTargetWatts(interval(240, 300), 250)).toBe(300);
  });

  it("resolves a percentage against FTP", () => {
    expect(resolveTargetWatts(interval(240, 120, "percent"), 250)).toBe(300);
  });

  it("rounds a fractional percentage result", () => {
    expect(resolveTargetWatts(interval(240, 105, "percent"), 255)).toBe(268);
  });
});

describe("storySignature", () => {
  const workout = [interval(600, 150), interval(240, 300), interval(240, 300)];

  it("is stable across calls", () => {
    expect(storySignature(workout, 250)).toBe(storySignature(workout, 250));
  });

  it("ignores durations that bucket to the same value", () => {
    const jittered = [interval(600, 150), interval(243, 300), interval(236, 300)];
    expect(storySignature(jittered, 250)).toBe(storySignature(workout, 250));
  });

  it("changes when the intervals are reordered", () => {
    const reordered = [interval(240, 300), interval(240, 300), interval(600, 150)];
    expect(storySignature(reordered, 250)).not.toBe(storySignature(workout, 250));
  });

  it("changes when a power target changes", () => {
    const harder = [interval(600, 150), interval(240, 320), interval(240, 300)];
    expect(storySignature(harder, 250)).not.toBe(storySignature(workout, 250));
  });

  it("returns 8 hex characters", () => {
    expect(storySignature(workout, 250)).toMatch(/^[0-9a-f]{8}$/);
  });

  it("returns a stable value for an empty workout", () => {
    expect(storySignature([], 250)).toMatch(/^[0-9a-f]{8}$/);
  });
});

describe("mulberry32", () => {
  it("produces the same sequence for the same seed", () => {
    const a = mulberry32(12345);
    const b = mulberry32(12345);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });

  it("produces a different sequence for a different seed", () => {
    const a = mulberry32(12345);
    const b = mulberry32(54321);
    expect(a()).not.toBe(b());
  });

  it("stays within [0, 1)", () => {
    const rng = mulberry32(seedFromSignature(storySignature([], 250)));
    for (let i = 0; i < 100; i++) {
      const value = rng();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });
});

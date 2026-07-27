import { STAGE_1X300 as stage } from "@/game/testing/helpers";
import { landmarkAtElapsed, nextSample } from "@/game/simulatedFeed";
import { mulberry32 } from "@/game/storySignature";

// STAGE_1X300: warmup 60s@150, work 300s@350, cooldown 60s@150 (420s total).
const options = { noiseWatts: 10, compliance: 1 };

describe("landmarkAtElapsed", () => {
  it("returns the first landmark at the start", () => {
    expect(landmarkAtElapsed(stage, 0)?.index).toBe(0);
  });

  it("returns the landmark spanning the elapsed second", () => {
    expect(landmarkAtElapsed(stage, 75)?.index).toBe(1);
  });

  it("returns null past the end of the stage", () => {
    expect(landmarkAtElapsed(stage, 500)).toBeNull();
  });
});

describe("nextSample", () => {
  it("tracks the current landmark's target", () => {
    const sample = nextSample(stage, 75, mulberry32(1), options);
    expect(sample).not.toBeNull();
    expect(Math.abs((sample as { watts: number }).watts - 350)).toBeLessThanOrEqual(10);
  });

  it("scales power down when compliance is below 1", () => {
    const sample = nextSample(stage, 75, mulberry32(1), { noiseWatts: 0, compliance: 0.5 });
    expect((sample as { watts: number }).watts).toBe(175);
  });

  it("never returns negative watts", () => {
    const rng = mulberry32(7);
    for (let i = 0; i < 50; i++) {
      const sample = nextSample(stage, 10, rng, { noiseWatts: 500, compliance: 0 });
      expect((sample as { watts: number }).watts).toBeGreaterThanOrEqual(0);
    }
  });

  it("is deterministic for a given seed", () => {
    const a = nextSample(stage, 75, mulberry32(42), options);
    const b = nextSample(stage, 75, mulberry32(42), options);
    expect(a).toEqual(b);
  });

  it("returns null past the end of the stage", () => {
    expect(nextSample(stage, 999, mulberry32(1), options)).toBeNull();
  });

  it("produces a plausible heart rate", () => {
    const sample = nextSample(stage, 75, mulberry32(3), options) as { hr: number };
    expect(sample.hr).toBeGreaterThan(60);
    expect(sample.hr).toBeLessThan(220);
  });
});

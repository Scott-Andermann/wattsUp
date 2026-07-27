import { STAGE_1X300 as stage } from "@/game/testing/helpers";
import { landmarkAtElapsed, nextSample, simulateRide } from "@/game/simulatedFeed";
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

describe("simulateRide pause handling", () => {
  // STAGE_1X300: warmup 60s@150, work 300s@350, cooldown 60s@150.
  afterEach(() => {
    jest.useRealTimers();
  });

  it("keeps the stage position frozen while paused, resuming where it left off", () => {
    jest.useFakeTimers();

    const ticks: { watts: number }[] = [];
    let paused = false;
    const stop = simulateRide(stage, (action) => ticks.push({ watts: action.watts }), {
      noiseWatts: 0,
      compliance: 1,
      seed: 1,
      isPaused: () => paused,
    });

    // 55 ticks (elapsedSec 0..54): still inside the 60s warmup, at 150W.
    jest.advanceTimersByTime(55_000);
    expect(ticks).toHaveLength(55);
    expect(ticks[54].watts).toBe(150);

    // Pause for 5 ticks with elapsedSec frozen at 55. Without the fix, the
    // feed would silently run ahead into the work landmark while paused.
    paused = true;
    jest.advanceTimersByTime(5_000);
    expect(ticks).toHaveLength(60);
    for (let i = 55; i < 60; i++) {
      expect(ticks[i].watts).toBe(150); // frozen at elapsedSec 55, still warmup
    }

    // Resume: elapsedSec picks back up from 55 (not from 60, where it would
    // be had the feed kept running during the pause), so the next 5 ticks
    // (55..59) are still warmup, and only the 6th crosses into work at 60.
    paused = false;
    jest.advanceTimersByTime(6_000);
    expect(ticks).toHaveLength(66);
    for (let i = 60; i < 65; i++) {
      expect(ticks[i].watts).toBe(150);
    }
    expect(ticks[65].watts).toBe(350);

    stop();
  });

  it("behaves exactly as before when no isPaused option is supplied", () => {
    jest.useFakeTimers();

    const ticks: { watts: number }[] = [];
    const stop = simulateRide(stage, (action) => ticks.push({ watts: action.watts }), {
      noiseWatts: 0,
      compliance: 1,
      seed: 1,
    });

    jest.advanceTimersByTime(61_000);
    expect(ticks).toHaveLength(61);
    expect(ticks[59].watts).toBe(150);
    expect(ticks[60].watts).toBe(350);

    stop();
  });
});

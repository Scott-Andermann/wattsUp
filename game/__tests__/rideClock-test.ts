import {
  MAX_TICK_DT_SEC,
  resolveTickDt,
  resolveTickSample,
  SAMPLE_STALE_MS,
} from "@/game/rideClock";

describe("resolveTickSample", () => {
  const sample = {
    watts: 240,
    cadence: 90,
    speedKph: 32.5,
    hr: 148,
    atMs: 1000,
  };

  it("passes a fresh reading through whole", () => {
    expect(resolveTickSample(sample, 1500)).toEqual({
      watts: 240,
      cadence: 90,
      speedKph: 32.5,
      hr: 148,
      fresh: true,
    });
  });

  it("holds the reading right up to the staleness boundary", () => {
    expect(resolveTickSample(sample, 1000 + SAMPLE_STALE_MS).watts).toBe(240);
    expect(resolveTickSample(sample, 1000 + SAMPLE_STALE_MS).fresh).toBe(true);
  });

  it("zeroes watts and nulls every other channel once stale", () => {
    // A held-over cadence would read as still pedalling, exactly as a held-over
    // wattage would keep the effort budget burning.
    expect(resolveTickSample(sample, 1001 + SAMPLE_STALE_MS)).toEqual({
      watts: 0,
      cadence: null,
      speedKph: null,
      hr: null,
      fresh: false,
    });
  });

  it("reads a missing sample as not pedalling", () => {
    expect(resolveTickSample(null, 5000)).toEqual({
      watts: 0,
      cadence: null,
      speedKph: null,
      hr: null,
      fresh: false,
    });
  });

  it("floors negative watts at zero", () => {
    expect(resolveTickSample({ watts: -30, atMs: 1000 }, 1500).watts).toBe(0);
  });

  it("nulls channels the trainer does not report", () => {
    // FTMS only sends cadence and speed when the machine sets the matching
    // flag, and no trainer in this app reports heart rate at all.
    expect(resolveTickSample({ watts: 200, atMs: 1000 }, 1500)).toEqual({
      watts: 200,
      cadence: null,
      speedKph: null,
      hr: null,
      fresh: true,
    });
  });
});

describe("resolveTickDt", () => {
  it("measures ride time from the wall clock", () => {
    expect(resolveTickDt(1000, 2500)).toBe(1.5);
  });

  it("clamps a long suspension so the app cannot fast-forward the workout", () => {
    expect(resolveTickDt(1000, 1000 + 600_000)).toBe(MAX_TICK_DT_SEC);
  });

  it("advances nothing when the clock has not moved or ran backwards", () => {
    expect(resolveTickDt(2000, 2000)).toBe(0);
    expect(resolveTickDt(2000, 1000)).toBe(0);
  });
});

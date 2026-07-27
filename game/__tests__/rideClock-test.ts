import {
  MAX_TICK_DT_SEC,
  resolveTickDt,
  resolveTickWatts,
  SAMPLE_STALE_MS,
} from "@/game/rideClock";

describe("resolveTickWatts", () => {
  it("credits a fresh sample", () => {
    expect(resolveTickWatts({ watts: 240, atMs: 1000 }, 1500)).toBe(240);
  });

  it("holds the last sample right up to the staleness edge", () => {
    expect(
      resolveTickWatts({ watts: 240, atMs: 1000 }, 1000 + SAMPLE_STALE_MS),
    ).toBe(240);
  });

  it("reads a stale sample as zero, not as still-pedalling", () => {
    expect(
      resolveTickWatts({ watts: 240, atMs: 1000 }, 1001 + SAMPLE_STALE_MS),
    ).toBe(0);
  });

  it("reads no sample at all as zero", () => {
    expect(resolveTickWatts(null, 5000)).toBe(0);
  });

  it("floors a negative reading at zero", () => {
    expect(resolveTickWatts({ watts: -30, atMs: 1000 }, 1500)).toBe(0);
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

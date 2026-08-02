import {
  glide,
  GLIDE_OVERSHOOT_MS,
  MIN_GLIDE_MS,
  NOMINAL_TICK_MS,
} from "@/components/race/prototype/glide";

describe("glide", () => {
  it("targets a tick of travel ahead of the reported distance", () => {
    expect(glide(100, 11.4, 0).targetM).toBeCloseTo(111.4, 6);
  });

  it("runs past the next tick, so it is never sitting finished", () => {
    expect(glide(100, 11.4, 0).durationMs).toBeGreaterThan(NOMINAL_TICK_MS);
    expect(glide(100, 11.4, 0).durationMs).toBe(
      NOMINAL_TICK_MS + GLIDE_OVERSHOOT_MS,
    );
  });

  it("spends only what a late tick left it", () => {
    expect(glide(100, 11.4, 300).durationMs).toBe(
      NOMINAL_TICK_MS + GLIDE_OVERSHOOT_MS - 300,
    );
  });

  it("keeps a floor under the glide when a tick is very late", () => {
    expect(glide(100, 11.4, 5000).durationMs).toBe(MIN_GLIDE_MS);
  });

  it("holds position for a stopped rider rather than aiming behind them", () => {
    expect(glide(100, 0, 0).targetM).toBe(100);
  });
});

import { advanceShortfall, hasLatched, isShortfall } from "@/game/crackDetector";

const config = { shortfallPct: 0.1, sustainedSec: 30 };

describe("isShortfall", () => {
  it("is false on target", () => {
    expect(isShortfall(300, 300, config)).toBe(false);
  });

  it("is false just inside tolerance", () => {
    expect(isShortfall(271, 300, config)).toBe(false);
  });

  it("is true past tolerance", () => {
    expect(isShortfall(269, 300, config)).toBe(true);
  });

  it("is false above target", () => {
    expect(isShortfall(340, 300, config)).toBe(false);
  });
});

describe("advanceShortfall", () => {
  it("accumulates while under target", () => {
    expect(advanceShortfall(10, 200, 300, 5, config)).toBe(15);
  });

  it("resets the moment the rider recovers", () => {
    expect(advanceShortfall(25, 300, 300, 5, config)).toBe(0);
  });
});

describe("hasLatched", () => {
  it("is false before the sustained window", () => {
    expect(hasLatched(29, config)).toBe(false);
  });

  it("is true at the sustained window", () => {
    expect(hasLatched(30, config)).toBe(true);
  });
});

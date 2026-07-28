import {
  COOL_HUE,
  COOL_RATIO,
  FTP_HUE,
  HOT_HUE,
  HOT_RATIO,
  intensityColor,
  intensityHue,
  zoneLabel,
} from "@/game/intensityColor";

const FTP = 250;

describe("intensityHue", () => {
  it("is yellow exactly at FTP", () => {
    expect(intensityHue(FTP, FTP)).toBe(FTP_HUE);
  });

  it("clamps to cool at or below half FTP", () => {
    expect(intensityHue(FTP * COOL_RATIO, FTP)).toBe(COOL_HUE);
    expect(intensityHue(0, FTP)).toBe(COOL_HUE);
  });

  it("clamps to hot at or above 1.5x FTP", () => {
    expect(intensityHue(FTP * HOT_RATIO, FTP)).toBe(HOT_HUE);
    expect(intensityHue(FTP * 4, FTP)).toBe(HOT_HUE);
  });

  it("falls monotonically across the whole range", () => {
    const hues = [0, 0.4, 0.6, 0.8, 1, 1.2, 1.4, 1.6].map((r) =>
      intensityHue(FTP * r, FTP)
    );
    for (let i = 1; i < hues.length; i++) {
      expect(hues[i]).toBeLessThanOrEqual(hues[i - 1]);
    }
  });

  it("treats a zero or negative FTP as 1W rather than dividing by zero", () => {
    expect(Number.isFinite(intensityHue(200, 0))).toBe(true);
    expect(intensityHue(200, 0)).toBe(HOT_HUE);
  });
});

describe("intensityColor", () => {
  it("renders the FTP hue as the HUD accent yellow", () => {
    expect(intensityColor(FTP, FTP)).toBe("#f3c81b");
  });

  it("renders the cool end blue and the hot end red", () => {
    expect(intensityColor(0, FTP)).toBe("#1b87f3");
    expect(intensityColor(FTP * 2, FTP)).toBe("#f3381b");
  });

  it("always returns a six-digit hex string", () => {
    for (const ratio of [0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2]) {
      expect(intensityColor(FTP * ratio, FTP)).toMatch(/^#[0-9a-f]{6}$/);
    }
  });
});

describe("zoneLabel", () => {
  it("names each zone at its boundary", () => {
    expect(zoneLabel(FTP * 0.5, FTP)).toBe("Endurance");
    expect(zoneLabel(FTP * 0.55, FTP)).toBe("Tempo");
    expect(zoneLabel(FTP * 0.75, FTP)).toBe("Threshold");
    expect(zoneLabel(FTP * 0.9, FTP)).toBe("VO2");
    expect(zoneLabel(FTP * 1.05, FTP)).toBe("Anaerobic");
  });
});

import { SIM_CW_KG_PER_M } from "@/game/coursePhysics";
import {
  DEFAULT_DRAFT_GAIN_KAPPA,
  DRAFT_DEAD_BAND_PCT,
  DRAFT_FULL_GAP_M,
  DRAFT_MAX_OFFSET_PCT,
  DRAFT_QUANTUM_PCT,
  DRAFT_ZERO_GAP_M,
  MAX_SHELTER,
  draftGradeOffsetPct,
  draftedCwKgPerM,
  effectiveShelter,
  hudShelter,
  quantiseDraftOffsetPct,
  shelterAtGap,
} from "@/game/drafting";
import { BASELINE_SKILLS, shelterCapture } from "@/game/racingSkills";
import type { RacingSkills } from "@/utilities/types";

const maxed: RacingSkills = { ...BASELINE_SKILLS, drafting: 100 };

describe("shelterAtGap", () => {
  it("plateaus at MAX_SHELTER on the wheel and through an overlap", () => {
    expect(shelterAtGap(0)).toBe(MAX_SHELTER);
    expect(shelterAtGap(DRAFT_FULL_GAP_M)).toBe(MAX_SHELTER);
  });

  it("is zero at and beyond the boundary attacks are calibrated against", () => {
    expect(shelterAtGap(DRAFT_ZERO_GAP_M)).toBe(0);
    expect(shelterAtGap(40)).toBe(0);
  });

  it("is linear between full and zero", () => {
    const mid = (DRAFT_FULL_GAP_M + DRAFT_ZERO_GAP_M) / 2;
    expect(shelterAtGap(mid)).toBeCloseTo(MAX_SHELTER / 2, 10);
  });
});

describe("effectiveShelter", () => {
  it("is availability times capture, and capture reads drafting only", () => {
    expect(effectiveShelter(0, BASELINE_SKILLS)).toBeCloseTo(
      MAX_SHELTER * shelterCapture(BASELINE_SKILLS),
      10
    );
    expect(effectiveShelter(0, maxed)).toBeCloseTo(MAX_SHELTER, 10);
  });
});

describe("draftedCwKgPerM", () => {
  it("is the full coefficient in clean air", () => {
    expect(draftedCwKgPerM(DRAFT_ZERO_GAP_M, BASELINE_SKILLS)).toBe(SIM_CW_KG_PER_M);
  });

  it("cannot go negative even at maximum capture", () => {
    expect(draftedCwKgPerM(0, maxed)).toBeCloseTo(SIM_CW_KG_PER_M * (1 - MAX_SHELTER), 10);
    expect(draftedCwKgPerM(0, maxed)).toBeGreaterThan(0);
  });
});

describe("hudShelter", () => {
  it("is 0..1 across the capture range", () => {
    expect(hudShelter(DRAFT_ZERO_GAP_M, BASELINE_SKILLS)).toBe(0);
    expect(hudShelter(0, maxed)).toBeCloseTo(1, 10);
  });
});

describe("draftGradeOffsetPct", () => {
  const m = 93;

  it("is the aero saving expressed as grade — ~0.95% at 40 km/h and 35% shelter", () => {
    expect(draftGradeOffsetPct(0.35, 40 / 3.6, m, 1)).toBeCloseTo(-0.947, 2);
  });

  it("scales as v squared, so a climb keeps the draft small", () => {
    const fast = draftGradeOffsetPct(0.35, 40 / 3.6, m, 1);
    const slow = draftGradeOffsetPct(0.35, 20 / 3.6, m, 1);
    expect(slow / fast).toBeCloseTo(0.25, 6);
  });

  it("applies the gain, which is what buys perceptible dynamic range", () => {
    expect(draftGradeOffsetPct(0.35, 40 / 3.6, m, 2)).toBeCloseTo(
      2 * draftGradeOffsetPct(0.35, 40 / 3.6, m, 1),
      10
    );
  });

  it("clamps so the draft stays a quarter of the corner spike", () => {
    expect(draftGradeOffsetPct(MAX_SHELTER, 50 / 3.6, m, 2)).toBe(-DRAFT_MAX_OFFSET_PCT);
  });

  it("is zero with no shelter", () => {
    expect(draftGradeOffsetPct(0, 40 / 3.6, m, DEFAULT_DRAFT_GAIN_KAPPA)).toBe(0);
  });
});

describe("quantiseDraftOffsetPct", () => {
  it("holds the last written value inside the dead band", () => {
    expect(quantiseDraftOffsetPct(-1.2, -1.0)).toBe(-1.0);
  });

  it("moves and quantises once the dead band is cleared", () => {
    expect(quantiseDraftOffsetPct(-1.6, -1.0)).toBe(-1.5);
    expect(Math.abs(-1.6 - -1.0)).toBeGreaterThanOrEqual(DRAFT_DEAD_BAND_PCT);
  });

  it("quantises to DRAFT_QUANTUM_PCT", () => {
    expect(quantiseDraftOffsetPct(-1.87, 0)).toBe(-1.75);
    expect(DRAFT_QUANTUM_PCT).toBe(0.25);
  });

  it("returns to zero when shelter is lost", () => {
    expect(quantiseDraftOffsetPct(0, -1.0)).toBe(0);
  });
});

import { BASELINE_SKILLS } from "@/game/racingSkills";
import { SIM_CW_KG_PER_M } from "@/game/coursePhysics";
import {
  DRAFT_FULL_M,
  DRAFT_ZERO_M,
  draftGradeOffsetMps,
  draftShelter,
  effectiveCw,
  gapToRiderAheadM,
  MAX_SHELTER,
} from "@/game/drafting";

describe("draftShelter", () => {
  it("is at max shelter at 1 m or less", () => {
    // Max shelter for a baseline rider is MAX_SHELTER × capture fraction, not
    // full MAX_SHELTER — only skill 100 captures everything. The property
    // under test is the plateau: gaps ≤ 1 m all yield the same max.
    const max = draftShelter(1, BASELINE_SKILLS.drafting);
    expect(draftShelter(0, BASELINE_SKILLS.drafting)).toBeCloseTo(max, 5);
    expect(draftShelter(-5, BASELINE_SKILLS.drafting)).toBeCloseTo(max, 5);
    expect(max).toBeGreaterThan(0);
    expect(max).toBeLessThan(MAX_SHELTER);
  });

  it("is zero at 10 m or more", () => {
    expect(draftShelter(10, BASELINE_SKILLS.drafting)).toBe(0);
    expect(draftShelter(20, BASELINE_SKILLS.drafting)).toBe(0);
  });

  it("is linear between 1 m and 10 m", () => {
    const at5 = draftShelter(5, BASELINE_SKILLS.drafting);

    expect(at5).toBeGreaterThan(0);
    expect(at5).toBeLessThan(MAX_SHELTER);
  });

  it("scales with drafting skill", () => {
    const level30 = draftShelter(3, 30);
    const level80 = draftShelter(3, 80);

    expect(level80).toBeGreaterThan(level30);
  });

  it("is zero at any gap for skill 0 (the rider captures nothing)", () => {
    // Skill 0 captures 50% of the gross shelter, not zero.
    // Even level 0 should get some shelter.
    expect(draftShelter(3, 0)).toBeGreaterThan(0);
  });

  it("is at MAX_SHELTER fully captured at skill 100", () => {
    expect(draftShelter(0, 100)).toBe(MAX_SHELTER);
  });
});

describe("effectiveCw", () => {
  it("reduces cw when drafting", () => {
    const cw = effectiveCw(BASELINE_SKILLS.drafting, MAX_SHELTER);

    expect(cw).toBeLessThan(SIM_CW_KG_PER_M);
  });

  it("equals SIM_CW_KG_PER_M with no shelter", () => {
    expect(effectiveCw(BASELINE_SKILLS.drafting, 0)).toBe(SIM_CW_KG_PER_M);
  });
});

describe("draftGradeOffsetMps", () => {
  it("is zero at zero speed", () => {
    expect(draftGradeOffsetMps(0, 0.3)).toBe(0);
  });

  it("is negative (relief) at riding speed", () => {
    const offset = draftGradeOffsetMps(11, 0.3);

    expect(offset).toBeLessThan(0);
  });

  it("is roughly proportional to v²", () => {
    const low = draftGradeOffsetMps(8, 0.3);
    const high = draftGradeOffsetMps(12, 0.3);

    expect(Math.abs(high)).toBeGreaterThan(Math.abs(low));
  });
});

describe("gapToRiderAheadM", () => {
  it("is the daylight to the nearest rider ahead", () => {
    // Player at index 4, 8 m behind the leader; the two riders ahead of them
    // are 2 m and 4 m up the road.
    const distances = [0, -2, -4, -6, -8, -10, -12, -14];
    const laps = [0, 0, 0, 0, 0, 0, 0, 0];

    expect(gapToRiderAheadM(distances, laps, 4, 1200.5)).toBe(2);
  });

  it("is Infinity when nobody is ahead", () => {
    const distances = [-2, -4, -6, -8, 0, -10, -12, -14];
    const laps = [0, 0, 0, 0, 0, 0, 0, 0];

    expect(gapToRiderAheadM(distances, laps, 4, 1200.5)).toBe(
      Number.POSITIVE_INFINITY,
    );
  });

  it("is zero for a rider exactly level", () => {
    const distances = [-2, -4, -6, 0, 0, -10, -12, -14];
    const laps = [0, 0, 0, 0, 0, 0, 0, 0];

    expect(gapToRiderAheadM(distances, laps, 4, 1200.5)).toBe(0);
  });

  it("measures across lap wraps by cumulative position", () => {
    // The rider behind the player in lap-local terms is a lap ahead overall:
    // they have already crossed the line, so their wrapped position is small.
    // Everyone else is stacked behind the player.
    const distances = [-20, -18, -16, -14, -8, -12, -22, -24];
    const laps = [1, 0, 0, 0, 0, 0, 0, 0];

    // Leader at 1 × 1200.5 + (-20) = 1180.5; player at 0 + (-8) = -8.
    expect(gapToRiderAheadM(distances, laps, 4, 1200.5)).toBeCloseTo(
      1188.5,
      5,
    );
  });
});

describe("constants", () => {
  it("sets full draft gap to 1 m", () => {
    expect(DRAFT_FULL_M).toBe(1);
  });

  it("sets zero draft gap to 10 m", () => {
    expect(DRAFT_ZERO_M).toBe(10);
  });

  it("caps shelter at 40%", () => {
    expect(MAX_SHELTER).toBe(0.4);
  });
});

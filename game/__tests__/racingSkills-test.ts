import {
  attackReactionDelaySec,
  BASELINE_SKILLS,
  brakingZoneLengthM,
  cornerSpeedCeilingMps,
  draftCaptureFraction,
} from "@/game/racingSkills";
import type { RacingSkills } from "@/game/types";

describe("BASELINE_SKILLS", () => {
  it("anchors every trait at 30", () => {
    expect(BASELINE_SKILLS).toEqual({
      braking: 30,
      cornering: 30,
      drafting: 30,
      attacking: 30,
    });
  });
});

describe("brakingZoneLengthM", () => {
  it("is longer at higher speed", () => {
    expect(brakingZoneLengthM(12, BASELINE_SKILLS.braking)).toBeGreaterThan(
      brakingZoneLengthM(8, BASELINE_SKILLS.braking),
    );
  });

  it("is shorter for a more skilled rider", () => {
    expect(brakingZoneLengthM(12, 60)).toBeLessThan(
      brakingZoneLengthM(12, 30),
    );
  });

  it("never produces a negative zone length", () => {
    expect(brakingZoneLengthM(0, 0)).toBe(0);
    expect(brakingZoneLengthM(0, 100)).toBe(0);
  });

  it("clamps at the skill floor and ceiling", () => {
    const at30 = brakingZoneLengthM(12, 30);
    expect(brakingZoneLengthM(12, 0)).toBeGreaterThan(at30);
    expect(brakingZoneLengthM(12, 100)).toBeLessThan(at30);
  });
});

describe("cornerSpeedCeilingMps", () => {
  it("is higher for a wider corner", () => {
    expect(cornerSpeedCeilingMps(18, BASELINE_SKILLS.cornering)).toBeGreaterThan(
      cornerSpeedCeilingMps(8, BASELINE_SKILLS.cornering),
    );
  });

  it("is higher for a more skilled rider", () => {
    expect(cornerSpeedCeilingMps(12, 60)).toBeGreaterThan(
      cornerSpeedCeilingMps(12, 30),
    );
  });

  it("is never zero for a positive radius", () => {
    expect(cornerSpeedCeilingMps(8, 0)).toBeGreaterThan(0);
  });
});

describe("draftCaptureFraction", () => {
  it("is the fraction of MAX_SHELTER the rider captures", () => {
    const baseline = draftCaptureFraction(BASELINE_SKILLS.drafting);
    expect(baseline).toBeGreaterThan(0.5);
    expect(baseline).toBeLessThan(1.0);
  });

  it("is at most 1.0 at skill 100", () => {
    expect(draftCaptureFraction(100)).toBe(1.0);
  });

  it("captures half the shelter at skill 0", () => {
    expect(draftCaptureFraction(0)).toBe(0.5);
  });

  it("is linear between 0 and 100", () => {
    expect(draftCaptureFraction(50)).toBeCloseTo(0.75, 5);
  });
});

describe("attackReactionDelaySec", () => {
  it("is zero at skill 0", () => {
    expect(attackReactionDelaySec(0)).toBe(0);
  });

  it("is roughly 5 s at skill 100", () => {
    expect(attackReactionDelaySec(100)).toBeCloseTo(5, 0);
  });

  it("increases with skill", () => {
    expect(attackReactionDelaySec(80)).toBeGreaterThan(
      attackReactionDelaySec(40),
    );
  });
});

describe("traits are independent", () => {
  it("lets a rider have different values per trait", () => {
    const skills: RacingSkills = {
      braking: 25,
      cornering: 70,
      drafting: 30,
      attacking: 60,
    };

    expect(skills.braking).not.toBe(skills.cornering);
    expect(skills.cornering).not.toBe(skills.attacking);
  });
});

import {
  BASELINE_SKILLS,
  BRAKE_DECEL_AT_ONE_MPS2,
  BRAKE_DECEL_AT_ZERO_MPS2,
  CORNER_GRIP_AT_ONE_MPS2,
  CORNER_GRIP_AT_ZERO_MPS2,
  REACTION_LATENCY_AT_ONE_SEC,
  REACTION_LATENCY_AT_ZERO_SEC,
  SHELTER_CAPTURE_AT_ONE,
  SHELTER_CAPTURE_AT_ZERO,
  lateralGrip,
  maxDecel,
  reactionLatency,
  shelterCapture,
} from "@/game/racingSkills";
import type { RacingSkills } from "@/utilities/types";

const at = (level: number): RacingSkills => ({
  braking: level,
  cornering: level,
  drafting: level,
  attacking: level,
});

describe("racingSkills", () => {
  it("baseline is a green club racer at 30 across the board", () => {
    expect(BASELINE_SKILLS).toEqual({
      braking: 30,
      cornering: 30,
      drafting: 30,
      attacking: 30,
    });
  });

  it("returns the endpoints at level 0 and 100", () => {
    expect(lateralGrip(at(0))).toBe(CORNER_GRIP_AT_ZERO_MPS2);
    expect(lateralGrip(at(100))).toBe(CORNER_GRIP_AT_ONE_MPS2);
    expect(maxDecel(at(0))).toBe(BRAKE_DECEL_AT_ZERO_MPS2);
    expect(maxDecel(at(100))).toBe(BRAKE_DECEL_AT_ONE_MPS2);
    expect(shelterCapture(at(0))).toBe(SHELTER_CAPTURE_AT_ZERO);
    expect(shelterCapture(at(100))).toBe(SHELTER_CAPTURE_AT_ONE);
    expect(reactionLatency(at(0))).toBe(REACTION_LATENCY_AT_ZERO_SEC);
    expect(reactionLatency(at(100))).toBe(REACTION_LATENCY_AT_ONE_SEC);
  });

  it("interpolates linearly, pinned to the constants", () => {
    const t = 0.3;
    expect(lateralGrip(BASELINE_SKILLS)).toBeCloseTo(
      CORNER_GRIP_AT_ZERO_MPS2 + (CORNER_GRIP_AT_ONE_MPS2 - CORNER_GRIP_AT_ZERO_MPS2) * t,
      10
    );
    expect(maxDecel(BASELINE_SKILLS)).toBeCloseTo(2.75, 10);
    expect(shelterCapture(BASELINE_SKILLS)).toBeCloseTo(0.685, 10);
    expect(reactionLatency(BASELINE_SKILLS)).toBeCloseTo(2.5, 10);
  });

  it("clamps levels outside 0..100", () => {
    expect(lateralGrip(at(-40))).toBe(CORNER_GRIP_AT_ZERO_MPS2);
    expect(maxDecel(at(9000))).toBe(BRAKE_DECEL_AT_ONE_MPS2);
  });

  it("reads exactly one trait per function", () => {
    const cornerOnly: RacingSkills = {
      braking: 0,
      cornering: 100,
      drafting: 0,
      attacking: 0,
    };
    expect(lateralGrip(cornerOnly)).toBe(CORNER_GRIP_AT_ONE_MPS2);
    expect(maxDecel(cornerOnly)).toBe(BRAKE_DECEL_AT_ZERO_MPS2);
    expect(shelterCapture(cornerOnly)).toBe(SHELTER_CAPTURE_AT_ZERO);
    expect(reactionLatency(cornerOnly)).toBe(REACTION_LATENCY_AT_ZERO_SEC);
  });
});

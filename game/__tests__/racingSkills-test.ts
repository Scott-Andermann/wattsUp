import {
  BASELINE_SKILLS,
  REACTION_LATENCY_AT_ONE_SEC,
  REACTION_LATENCY_AT_ZERO_SEC,
  SHELTER_CAPTURE_AT_ONE,
  SHELTER_CAPTURE_AT_ZERO,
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
    expect(shelterCapture(at(0))).toBe(SHELTER_CAPTURE_AT_ZERO);
    expect(shelterCapture(at(100))).toBe(SHELTER_CAPTURE_AT_ONE);
    expect(reactionLatency(at(0))).toBe(REACTION_LATENCY_AT_ZERO_SEC);
    expect(reactionLatency(at(100))).toBe(REACTION_LATENCY_AT_ONE_SEC);
  });

  it("interpolates linearly, pinned to the constants", () => {
    expect(shelterCapture(BASELINE_SKILLS)).toBeCloseTo(0.685, 10);
    expect(reactionLatency(BASELINE_SKILLS)).toBeCloseTo(2.5, 10);
  });

  it("clamps levels outside 0..100", () => {
    expect(shelterCapture(at(-40))).toBe(SHELTER_CAPTURE_AT_ZERO);
    expect(reactionLatency(at(9000))).toBe(REACTION_LATENCY_AT_ONE_SEC);
  });

  it("reads one trait each — a drafting specialist gains no reaction latency", () => {
    const draftOnly = { braking: 0, cornering: 0, drafting: 100, attacking: 0 };
    expect(shelterCapture(draftOnly)).toBe(SHELTER_CAPTURE_AT_ONE);
    expect(reactionLatency(draftOnly)).toBe(REACTION_LATENCY_AT_ZERO_SEC);
  });
});

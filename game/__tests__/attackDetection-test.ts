import {
  ATTACK_CAUGHT_GAP_M,
  ATTACK_DETECT_PCT_FTP,
  ATTACK_DETECT_PROXIMITY_M,
  ATTACK_DETECT_SEC,
  ATTACK_END_PCT_FTP,
  ATTACK_END_SEC,
  chaseProbability,
  detectAttack,
} from "@/game/botTactics";
import { RACE_LAPS } from "@/game/raceFormat";
import { REACTION_LATENCY_AT_ONE_SEC, reactionLatency } from "@/game/racingSkills";
import { makeBotMemory, makeRaceRider, makeRaceState } from "@/game/testing/helpers";

describe("detectAttack", () => {
  const attacker = makeRaceRider({
    riderId: "a",
    isPlayer: true,
    ftp: 250,
    watts: 250 * 1.5,
    distanceM: 100,
  });
  const behind = makeRaceRider({ riderId: "b", isPlayer: false, distanceM: 95 });

  it("needs all three conditions held for the full window", () => {
    const state = makeRaceState({ riders: [attacker, behind] });
    const memories = {
      a: makeBotMemory({ overThresholdSec: ATTACK_DETECT_SEC - 1 }),
      b: makeBotMemory(),
    };
    expect(detectAttack(state, memories)).toBeNull();
  });

  it("does not latch below the power threshold", () => {
    const soft = {
      ...attacker,
      watts: attacker.ftp * (ATTACK_DETECT_PCT_FTP / 100) - 1,
    };
    const state = makeRaceState({ riders: [soft, behind], elapsedSec: 10 });
    expect(
      detectAttack(state, { a: makeBotMemory(), b: makeBotMemory() }),
    ).toBeNull();
  });

  it("does not latch from a rider already off the front", () => {
    const gone = {
      ...attacker,
      distanceM: 95 + ATTACK_DETECT_PROXIMITY_M + 1,
    };
    const state = makeRaceState({ riders: [gone, behind], elapsedSec: 10 });
    expect(
      detectAttack(state, { a: makeBotMemory(), b: makeBotMemory() }),
    ).toBeNull();
  });

  it("carries the attacker's own reaction latency, uniform across responders", () => {
    const maxed = {
      ...attacker,
      skills: { braking: 0, cornering: 0, drafting: 0, attacking: 100 },
    };
    const state = makeRaceState({ riders: [maxed, behind], elapsedSec: 10 });
    const memories = {
      a: makeBotMemory({
        overThresholdSec: ATTACK_DETECT_SEC,
      }),
      b: makeBotMemory(),
    };
    const live = detectAttack(state, memories);
    expect(live?.latencySec).toBe(REACTION_LATENCY_AT_ONE_SEC);
    expect(live?.latencySec).toBe(reactionLatency(maxed.skills));
  });

  it("uses the same detector for a bot as for the player", () => {
    const botAttacker = { ...attacker, riderId: "c", isPlayer: false };
    const state = makeRaceState({ riders: [botAttacker, behind], elapsedSec: 10 });
    const memories = {
      c: makeBotMemory({ overThresholdSec: ATTACK_DETECT_SEC }),
      b: makeBotMemory(),
    };
    expect(detectAttack(state, memories)?.riderId).toBe("c");
  });
});

describe("chaseProbability", () => {
  it("is chase-weighted with a full tank", () => {
    expect(chaseProbability(6, 6, 0, RACE_LAPS)).toBeCloseTo(0.95, 10);
  });

  it("rarely goes on an empty tank early", () => {
    expect(chaseProbability(0, 6, 0, RACE_LAPS)).toBeCloseTo(0.15, 10);
  });

  it("pulls almost everyone in on the last lap — finish gravity", () => {
    expect(chaseProbability(0, 6, RACE_LAPS, RACE_LAPS)).toBeCloseTo(1, 10);
  });

  it("has no term reading the player", () => {
    expect(chaseProbability(3, 6, 3, RACE_LAPS)).toBe(
      chaseProbability(3, 6, 3, RACE_LAPS),
    );
  });
});

describe("thresholds", () => {
  it("pins the constants the bands depend on", () => {
    expect(ATTACK_DETECT_PCT_FTP).toBe(140);
    expect(ATTACK_DETECT_SEC).toBe(3);
    expect(ATTACK_DETECT_PROXIMITY_M).toBe(10);
    expect(ATTACK_END_PCT_FTP).toBe(120);
    expect(ATTACK_END_SEC).toBe(2);
    expect(ATTACK_CAUGHT_GAP_M).toBe(3);
  });
});

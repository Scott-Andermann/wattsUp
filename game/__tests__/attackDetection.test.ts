import {
  ATTACK_HOLD_SEC,
  ATTACK_NEAR_M,
  ATTACK_WATTS_PCT,
  CAUGHT_M,
  chaseProbability,
  chaseRoll,
  declineRecoveryProbability,
  detectAttack,
  END_ATTACK_HOLD_SEC,
  END_ATTACK_WATTS_PCT,
  endAttack,
} from "@/game/attackDetection";
import {
  BOT_MATCH_CEILING,
  initBotState,
  type BotState,
  type RiderSnapshot,
} from "@/game/botTactics";
import { BASELINE_SKILLS } from "@/game/racingSkills";
import { defaultBudgetConfig } from "@/game/effortBudget";

const FTP = 250;

const baseRider: RiderSnapshot = {
  index: 0,
  distanceM: 100,
  lap: 1,
  speedMps: 11,
  isPlayer: false,
  attacking: false,
  cracked: false,
};

function snap(over: Partial<RiderSnapshot>): RiderSnapshot {
  return { ...baseRider, ...over };
}

function emptyField(count: number): RiderSnapshot[] {
  return Array.from({ length: count }, (_, i) => ({
    index: i,
    distanceM: -i * 2,
    lap: 0,
    speedMps: 10,
    isPlayer: i === 4,
    attacking: false,
    cracked: false,
  }));
}

function mockBot(ftp: number = FTP): BotState {
  return initBotState(BASELINE_SKILLS, ftp, defaultBudgetConfig(ftp));
}

describe("detectAttack", () => {
  it("detects an attack latched at ≥140% FTP for 3 s, near a rider, gap opening", () => {
    const attacker = snap({ index: 0, distanceM: 100, speedMps: 12 });
    const behind = snap({ index: 1, distanceM: 92, speedMps: 10 });

    expect(detectAttack(attacker, [attacker, behind], 3)).toBe(true);
  });

  it("needs the full 3 s above threshold before latching", () => {
    const attacker = snap({ index: 0, distanceM: 100, speedMps: 12 });
    const behind = snap({ index: 1, distanceM: 92, speedMps: 10 });

    expect(detectAttack(attacker, [attacker, behind], 2)).toBe(false);
  });

  it("does not detect when the rider is alone (>10 m from anyone)", () => {
    const attacker = snap({ index: 0, distanceM: 100, speedMps: 12 });
    const farBehind = snap({ index: 1, distanceM: 80, speedMps: 10 });

    expect(detectAttack(attacker, [attacker, farBehind], 3)).toBe(false);
  });

  it("does not detect while the gap behind is not opening", () => {
    const attacker = snap({ index: 0, distanceM: 100, speedMps: 10 });
    const behind = snap({ index: 1, distanceM: 92, speedMps: 12 });

    expect(detectAttack(attacker, [attacker, behind], 3)).toBe(false);
  });

  it("does not detect a cracked rider", () => {
    const attacker = snap({ index: 0, distanceM: 100, speedMps: 12, cracked: true });
    const behind = snap({ index: 1, distanceM: 92, speedMps: 10 });

    expect(detectAttack(attacker, [attacker, behind], 3)).toBe(false);
  });

  it("does not re-fire for a rider already attacking", () => {
    const attacker = snap({ index: 0, distanceM: 100, speedMps: 12, attacking: true });
    const behind = snap({ index: 1, distanceM: 92, speedMps: 10 });

    expect(detectAttack(attacker, [attacker, behind], 3)).toBe(false);
  });

  it("pins the latch thresholds", () => {
    expect(ATTACK_WATTS_PCT).toBe(1.4);
    expect(ATTACK_HOLD_SEC).toBe(3);
    expect(ATTACK_NEAR_M).toBe(10);
  });
});

describe("endAttack", () => {
  it("ends when watts stay under 120% FTP for 2 s", () => {
    const rider = snap({ attacking: true });

    expect(endAttack(rider, [rider], 2)).toBe(true);
    expect(endAttack(rider, [rider], 1)).toBe(false);
  });

  it("ends when the rider is caught within 3 m from behind", () => {
    const rider = snap({ index: 0, distanceM: 100, attacking: true });
    const chaser = snap({ index: 1, distanceM: 98, speedMps: 12 });

    expect(endAttack(rider, [rider, chaser], 0)).toBe(true);
  });

  it("does not end while the nearest rider behind is farther than 3 m", () => {
    const rider = snap({ index: 0, distanceM: 100, attacking: true });
    const chaser = snap({ index: 1, distanceM: 95, speedMps: 12 });

    expect(endAttack(rider, [rider, chaser], 0)).toBe(false);
  });

  it("ends when the rider cracks", () => {
    const rider = snap({ attacking: true, cracked: true });

    expect(endAttack(rider, [rider], 0)).toBe(true);
  });

  it("does not end a rider who is not attacking", () => {
    const rider = snap({ attacking: false, cracked: true });

    expect(endAttack(rider, [rider], 10)).toBe(false);
  });

  it("pins the release thresholds", () => {
    expect(END_ATTACK_WATTS_PCT).toBe(1.2);
    expect(END_ATTACK_HOLD_SEC).toBe(2);
    expect(CAUGHT_M).toBe(3);
  });
});

describe("chaseProbability", () => {
  it("makes a bot near the front with matches remaining chase with probability near 1", () => {
    const fresh = mockBot(FTP);

    expect(chaseProbability(fresh, emptyField(8), 1)).toBeGreaterThan(0.9);
    expect(chaseProbability(fresh, emptyField(8), 2)).toBeGreaterThan(0.9);
  });

  it("makes a bot at the back with no matches chase with probability near 0", () => {
    const spent = { ...mockBot(FTP), effort: { burnedJ: 999999, peakBurnedJ: 999999 } };

    expect(chaseProbability(spent, emptyField(8), 8)).toBeLessThan(0.2);
  });
});

describe("chaseRoll", () => {
  it("is deterministic for the same prng state and inputs", () => {
    const bot = { ...mockBot(FTP), effort: { burnedJ: 10000, peakBurnedJ: 12000 } };
    const a = chaseRoll(bot, emptyField(8), 1, 12345);
    const b = chaseRoll(bot, emptyField(8), 1, 12345);

    expect(a.chase).toBe(b.chase);
    expect(a.prngState).toBe(b.prngState);
  });

  it("threads the prng so the next roll draws fresh randomness", () => {
    const bot = mockBot(FTP);
    const { prngState } = chaseRoll(bot, emptyField(8), 1, 12345);
    const again = chaseRoll(bot, emptyField(8), 1, prngState);

    expect(again.prngState).not.toBe(prngState);
  });

  it("recovers a declined bot on a later attack (two-roll system)", () => {
    const spent = { ...mockBot(FTP), effort: { burnedJ: 999999, peakBurnedJ: 999999 } };
    const state = 2432; // first draw ≥ P1 (decline), second draw < recovery P

    const first = chaseRoll(spent, emptyField(8), 8, state, 0);
    const recovered = chaseRoll(spent, emptyField(8), 8, state, 4);

    expect(first.chase).toBe(false);
    expect(recovered.chase).toBe(true);
  });
});

describe("declineRecoveryProbability", () => {
  it("is zero for a bot that has never declined", () => {
    expect(declineRecoveryProbability(0)).toBe(0);
  });

  it("rises with each declined attack (finish gravity)", () => {
    expect(declineRecoveryProbability(1)).toBeGreaterThan(0);
    expect(declineRecoveryProbability(2)).toBeGreaterThan(declineRecoveryProbability(1));
    expect(declineRecoveryProbability(4)).toBeGreaterThan(declineRecoveryProbability(2));
  });

  it("stays below 1 so a decline can still stick", () => {
    expect(declineRecoveryProbability(10)).toBeLessThan(1);
  });
});

describe("constants", () => {
  it("anchors the chase formula to the design values", () => {
    expect(chaseProbability(mockBot(FTP), emptyField(8), 4)).toBeGreaterThan(0);
  });

  it("uses the standard match ceiling for a bot", () => {
    expect(BOT_MATCH_CEILING).toBe(6);
  });
});

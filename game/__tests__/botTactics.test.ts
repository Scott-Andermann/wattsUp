import { initBotState, tickBot, type BotState, type RiderSnapshot } from "@/game/botTactics";
import { BASELINE_SKILLS } from "@/game/racingSkills";
import { defaultBudgetConfig } from "@/game/effortBudget";

const config = defaultBudgetConfig(250);

describe("initBotState", () => {
  it("starts in the sitting-in state", () => {
    const bot = initBotState(BASELINE_SKILLS, 250, config);

    expect(bot.tactical).toBe("sitting in");
  });

  it("has a fresh effort budget", () => {
    const bot = initBotState(BASELINE_SKILLS, 250, config);

    expect(bot.effort.burnedJ).toBe(0);
    expect(bot.cracked).toBe(false);
  });

  it("carries the bot's skills and FTP", () => {
    const bot = initBotState({ ...BASELINE_SKILLS, attacking: 70 }, 220, config);

    expect(bot.skills.attacking).toBe(70);
    expect(bot.config.ftp).toBe(220);
  });
});

describe("tickBot — sitting in", () => {
  it("outputs 75–95% FTP while sitting in", () => {
    const bot = initBotState(BASELINE_SKILLS, 250, config);
    const field = emptyField(8);
    const { bot: next } = tickBot(bot, field, 42);

    expect(next.targetWatts).toBeGreaterThanOrEqual(250 * 0.75);
    expect(next.targetWatts).toBeLessThanOrEqual(250 * 0.95);
  });

  it("stays sitting in when the pack is calm", () => {
    const bot = initBotState(BASELINE_SKILLS, 250, config);
    const field = emptyField(8);
    const { bot: next } = tickBot(bot, field, 42);

    expect(next.tactical).toBe("sitting in");
  });
});

describe("tickBot — cracking", () => {
  it("transitions to cracked when the match ceiling is reached", () => {
    const bot = initBotState(BASELINE_SKILLS, 250, config);
    // Simulate a near-ceiling effort.
    bot.effort.burnedJ = 99999;
    const field = emptyField(8);
    const { bot: next } = tickBot(bot, field, 42);

    expect(next.tactical).toBe("cracked");
    expect(next.cracked).toBe(true);
  });

  it("soft-pedals at 50–70% FTP while cracked", () => {
    const bot = initBotState(BASELINE_SKILLS, 250, config);
    bot.effort.burnedJ = 99999;
    bot.tactical = "cracked";
    bot.cracked = true;
    const field = emptyField(8);
    const { bot: next } = tickBot(bot, field, 42);

    expect(next.targetWatts).toBeLessThanOrEqual(250 * 0.70);
  });
});

describe("tickBot — covering", () => {
  it.todo("transitions to covering when an attack is detected");
  it.todo("outputs 95–130% FTP while covering");
  it.todo("returns to sitting in when the attack ends");
});

describe("tickBot — attacking", () => {
  it.todo("outputs 120–200% FTP while attacking");
  it.todo("cracks if the effort budget is exceeded during the attack");
});

describe("tickBot — chasing", () => {
  it.todo("chases at 100–160% FTP after the reaction delay");
});

describe("exit kick", () => {
  it.todo("spends 3 s at 110–130% FTP after returning from attacking");
});

describe("token pull", () => {
  it.todo("consumes the bot's once-per-race attack token");
  it.todo("cannot pull the token twice");
});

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

import type { RacingSkills } from "@/game/types";
import type { EffortBudgetConfig, EffortBudgetState } from "@/utilities/types";
import { initBudget, updateBudget, MATCH_JOULES_PER_FTP_WATT } from "@/game/effortBudget";

export type BotTacticalState =
  | "sitting in"
  | "covering"
  | "attacking"
  | "chasing"
  | "cracked";

/** The bot's budget config, anchored to its own FTP rather than the player's. */
export interface BotConfig extends EffortBudgetConfig {
  ftp: number;
}

export interface BotState {
  tactical: BotTacticalState;
  skills: RacingSkills;
  config: BotConfig;
  effort: EffortBudgetState;
  cracked: boolean;
  targetWatts: number;
  exitKickRemainingSec: number;
  tokenAvailable: boolean;
  attackCooldownSec: number;
}

export interface RiderSnapshot {
  index: number;
  distanceM: number;
  lap: number;
  speedMps: number;
  isPlayer: boolean;
  attacking: boolean;
  cracked: boolean;
}

/* %FTP bands, from the racing-mode design. Exported so they stay tunable. */
export const SITTING_IN_BAND_PCT = [0.75, 0.95] as const;
export const COVERING_BAND_PCT = [0.95, 1.3] as const;
export const ATTACKING_BAND_PCT = [1.2, 2.0] as const;
export const CHASING_BAND_PCT = [1.0, 1.6] as const;
export const CRACKED_BAND_PCT = [0.5, 0.7] as const;
export const EXIT_KICK_BAND_PCT = [1.1, 1.3] as const;
export const EXIT_KICK_SEC = 3;

/**
 * How many matches a bot can burn before the ceiling latch cracks it.
 * Standard difficulty from the design; a tunable default for a bot that does
 * not yet know its difficulty.
 */
export const BOT_MATCH_CEILING = 6;

function bandForState(state: BotTacticalState): readonly [number, number] {
  switch (state) {
    case "sitting in":
      return SITTING_IN_BAND_PCT;
    case "covering":
      return COVERING_BAND_PCT;
    case "attacking":
      return ATTACKING_BAND_PCT;
    case "chasing":
      return CHASING_BAND_PCT;
    case "cracked":
      return CRACKED_BAND_PCT;
  }
}

/** Seeded xorshift32, identical to the race reducer's PRNG. */
function nextRand(state: number): [number, number] {
  let x = state | 0;
  x ^= x << 13;
  x ^= x >> 17;
  x ^= x << 5;
  return [x >>> 0, (x >>> 0) / 4294967296];
}

/** Pick one second's target watts inside a %FTP band, threading the PRNG. */
function pickTargetWatts(
  band: readonly [number, number],
  ftp: number,
  prngState: number,
): [number, number] {
  const [nextPrng, unit] = nextRand(prngState);
  const lo = ftp * band[0];
  const hi = ftp * band[1];
  return [lo + unit * (hi - lo), nextPrng];
}

export function initBotState(
  skills: RacingSkills,
  ftp: number,
  config: EffortBudgetConfig,
  playerIndex?: number,
): BotState {
  void playerIndex;
  return {
    tactical: "sitting in",
    skills,
    config: {
      ...config,
      ftp,
      thresholdWatts: ftp,
      joulesPerMatch: ftp * MATCH_JOULES_PER_FTP_WATT,
    },
    effort: initBudget(),
    cracked: false,
    targetWatts: 0,
    exitKickRemainingSec: 0,
    tokenAvailable: true,
    attackCooldownSec: 0,
  };
}

/**
 * Advance one bot by one second. The crack latch reads the effort entering the
 * tick, so a bot that hit its match ceiling going hard is caught and switched
 * to the soft-pedal band before it emits another watt.
 */
export function tickBot(
  bot: BotState,
  field: RiderSnapshot[],
  prngState: number,
): { bot: BotState; prngState: number } {
  void field;
  let prng = prngState;

  const ceilingJ = bot.config.joulesPerMatch * BOT_MATCH_CEILING;
  const latchCracked = !bot.cracked && bot.effort.burnedJ >= ceilingJ;

  let tactical = bot.tactical;
  let cracked = bot.cracked;
  let exitKickRemainingSec = bot.exitKickRemainingSec;

  if (latchCracked) {
    tactical = "cracked";
    cracked = true;
    exitKickRemainingSec = 0;
  }

  const [targetWatts, nextPrng] = pickTargetWatts(
    bandForState(tactical),
    bot.config.ftp,
    prng,
  );
  prng = nextPrng;

  const effort = updateBudget(
    bot.effort,
    targetWatts,
    1,
    bot.config,
  );

  return {
    bot: {
      ...bot,
      tactical,
      cracked,
      exitKickRemainingSec,
      targetWatts,
      effort,
    },
    prngState: prng,
  };
}

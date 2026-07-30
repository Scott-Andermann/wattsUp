import type { EffortBudgetConfig, EffortBudgetState } from "@/utilities/types";

export const DEFAULT_REGEN_FACTOR = 0.35;

/** Matches are sized off FTP so the number reads as a handful, not a five-figure joule count. */
export const MATCH_JOULES_PER_FTP_WATT = 20;

export function defaultBudgetConfig(ftp: number): EffortBudgetConfig {
  return {
    thresholdWatts: ftp,
    regenFactor: DEFAULT_REGEN_FACTOR,
    joulesPerMatch: ftp * MATCH_JOULES_PER_FTP_WATT,
  };
}

export function initBudget(): EffortBudgetState {
  return { burnedJ: 0, peakBurnedJ: 0 };
}

/**
 * Fold one power sample into the burn accumulator. Above threshold the rider
 * spends joules in proportion to the overshoot; below it they claw some back.
 */
export function updateBudget(
  state: EffortBudgetState,
  watts: number,
  dtSec: number,
  config: EffortBudgetConfig
): EffortBudgetState {
  const delta =
    watts >= config.thresholdWatts
      ? (watts - config.thresholdWatts) * dtSec
      : -(config.thresholdWatts - watts) * dtSec * config.regenFactor;

  const burnedJ = Math.max(0, state.burnedJ + delta);
  return { burnedJ, peakBurnedJ: Math.max(state.peakBurnedJ, burnedJ) };
}

export function toMatches(burnedJ: number, config: EffortBudgetConfig): number {
  return Math.floor(burnedJ / config.joulesPerMatch);
}

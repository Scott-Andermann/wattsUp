export interface CrackConfig {
  /** How far under target counts as a shortfall, as a fraction of target. */
  shortfallPct: number;
  /** Consecutive shortfall seconds required before the ride latches as cracked. */
  sustainedSec: number;
}

/** Guesses pending real-ride tuning — exported so they are easy to change. */
export const DEFAULT_CRACK_CONFIG: CrackConfig = {
  shortfallPct: 0.1,
  sustainedSec: 30,
};

export function isShortfall(
  watts: number,
  targetWatts: number,
  config: CrackConfig
): boolean {
  return watts < targetWatts * (1 - config.shortfallPct);
}

/**
 * Advance the consecutive-shortfall timer. Any sample back on target resets it,
 * which is what makes the detector require a *sustained* drop rather than a dip.
 */
export function advanceShortfall(
  shortfallSec: number,
  watts: number,
  targetWatts: number,
  dtSec: number,
  config: CrackConfig
): number {
  return isShortfall(watts, targetWatts, config) ? shortfallSec + dtSec : 0;
}

export function hasLatched(shortfallSec: number, config: CrackConfig): boolean {
  return shortfallSec >= config.sustainedSec;
}

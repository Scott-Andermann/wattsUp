import { toMatches } from "@/game/effortBudget";
import type { EffortSetResult, RideState } from "@/game/rideReducer";
import type { Landmark } from "@/game/types";

export function selectCurrentLandmark(state: RideState): Landmark | null {
  return state.stage.landmarks[state.currentLandmarkIndex] ?? null;
}

export function selectStoryProgressPct(state: RideState): number {
  const total = state.stage.totalDurationSec;
  if (total <= 0) return 0;
  return Math.min(100, (state.elapsedSec / total) * 100);
}

export function selectMatchesBurned(state: RideState): number {
  return toMatches(state.effort.burnedJ, state.config.budget);
}

export function selectPaused(state: RideState): boolean {
  return state.paused;
}

export function selectCracked(state: RideState): boolean {
  return state.cracked;
}

/**
 * True only when the detector latched on a ride the rider actually finished.
 * A rider who exited early already gave a reason, and a clean ride has nothing
 * to confirm — neither should be asked.
 */
export function selectNeedsCrackConfirmation(state: RideState): boolean {
  return state.status === "ended" && state.endReason === "completed" && state.cracked;
}

export function selectSetResults(state: RideState): EffortSetResult[] {
  return state.setResults;
}

export function selectNewPRs(state: RideState): EffortSetResult[] {
  return state.setResults.filter((result) => result.isNewPR);
}

export interface RideTotals {
  avgWatts: number;
  maxWatts: number;
  /** Seconds actually credited to a landmark — excludes paused time. */
  ridingSec: number;
  timeInZoneSec: number;
  timeInZonePct: number;
}

/**
 * Whole-ride figures for the post-ride summary, folded from the per-landmark
 * accumulators. Averaging over `weightedSec` rather than `elapsedSec` keeps a
 * ride that ended mid-interval honest: only time that was actually credited to
 * a landmark counts, so a partial last interval cannot drag the average down.
 */
export function selectRideTotals(state: RideState): RideTotals {
  let wattSum = 0;
  let weightedSec = 0;
  let maxWatts = 0;
  let timeInZoneSec = 0;

  for (const acc of state.perLandmark) {
    wattSum += acc.wattSum;
    weightedSec += acc.weightedSec;
    maxWatts = Math.max(maxWatts, acc.maxWatts);
    timeInZoneSec += acc.timeInZoneSec;
  }

  return {
    avgWatts: weightedSec > 0 ? Math.round(wattSum / weightedSec) : 0,
    maxWatts: Math.round(maxWatts),
    ridingSec: weightedSec,
    timeInZoneSec,
    timeInZonePct: weightedSec > 0 ? (timeInZoneSec / weightedSec) * 100 : 0,
  };
}

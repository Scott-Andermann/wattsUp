import {
  initBudget,
  updateBudget,
  type EffortBudgetConfig,
  type EffortBudgetState,
} from "@/game/effortBudget";

/**
 * A ride with no plan. Deliberately much smaller than `RideState`: with no
 * targets there is nothing for landmarks, zone accounting, the shortfall
 * detector or effort sets to measure against, so none of them exist here.
 */
export interface FreeRideState {
  config: EffortBudgetConfig;
  /** Riding seconds. Paused time is tracked separately and never counted here. */
  elapsedSec: number;
  pausedSec: number;
  /** Watt-seconds. Divide by elapsedSec for a time-weighted average. */
  wattSum: number;
  maxWatts: number;
  effort: EffortBudgetState;
  paused: boolean;
  status: "active" | "ended";
}

export type FreeRideAction =
  | { type: "tick"; watts: number; dt: number }
  | { type: "pause" }
  | { type: "resume" }
  | { type: "end" };

export function initFreeRideState(config: EffortBudgetConfig): FreeRideState {
  return {
    config,
    elapsedSec: 0,
    pausedSec: 0,
    wattSum: 0,
    maxWatts: 0,
    effort: initBudget(),
    paused: false,
    status: "active",
  };
}

export function freeRideReducer(
  state: FreeRideState,
  action: FreeRideAction
): FreeRideState {
  switch (action.type) {
    case "tick": {
      if (state.status === "ended") return state;

      // Paused time is real time but not ride time: crediting it would dilute
      // the average with a stretch the rider was not pedalling through.
      if (state.paused) {
        return { ...state, pausedSec: state.pausedSec + action.dt };
      }

      const { watts, dt } = action;
      return {
        ...state,
        elapsedSec: state.elapsedSec + dt,
        wattSum: state.wattSum + watts * dt,
        maxWatts: Math.max(state.maxWatts, watts),
        effort: updateBudget(state.effort, watts, dt, state.config),
      };
    }

    case "pause":
      if (state.status === "ended" || state.paused) return state;
      return { ...state, paused: true };

    case "resume":
      if (state.status === "ended" || !state.paused) return state;
      return { ...state, paused: false };

    case "end":
      if (state.status === "ended") return state;
      return { ...state, status: "ended", paused: false };

    default:
      return state;
  }
}

export function freeRideAvgWatts(state: FreeRideState): number {
  return state.elapsedSec > 0
    ? Math.round(state.wattSum / state.elapsedSec)
    : 0;
}

import {
  advanceShortfall,
  DEFAULT_CRACK_CONFIG,
  hasLatched,
  type CrackConfig,
} from "@/game/crackDetector";
import {
  defaultBudgetConfig,
  initBudget,
  updateBudget,
  type EffortBudgetConfig,
  type EffortBudgetState,
} from "@/game/effortBudget";
import { detectEffortSets } from "@/game/effortSets";
import type { EffortSet, Landmark, Stage } from "@/game/types";

export interface LandmarkAccumulator {
  /** Watt-seconds. Divide by weightedSec for a time-weighted average. */
  wattSum: number;
  weightedSec: number;
  maxWatts: number;
  timeInZoneSec: number;
  elapsedSec: number;
}

export interface SetAccumulator {
  wattSum: number;
  weightedSec: number;
  completedReps: number;
}

export interface EffortSetResult {
  patternKey: string;
  avgWatts: number;
  isNewPR: boolean;
}

export interface RideConfig {
  budget: EffortBudgetConfig;
  crack: CrackConfig;
  /** Fraction of target counted as "in zone" for time-in-zone accounting. */
  zoneTolerance: number;
}

export interface RideState {
  stage: Stage;
  effortSets: EffortSet[];
  /** landmark index -> effort set index, or -1 when the landmark is not part of a set. */
  landmarkToSet: number[];
  loadedPRs: Record<string, number>;
  config: RideConfig;
  elapsedSec: number;
  currentLandmarkIndex: number;
  landmarkProgressSec: number;
  perLandmark: LandmarkAccumulator[];
  perSet: SetAccumulator[];
  setResults: EffortSetResult[];
  effort: EffortBudgetState;
  shortfallSec: number;
  paused: boolean;
  pausedSec: number;
  cracked: boolean;
  burnAtCrackJ: number | null;
  crackAtElapsedSec: number | null;
  status: "active" | "ended";
  endReason: "completed" | "abandoned" | null;
}

export type RideAction =
  | { type: "tick"; watts: number; hr: number; dt: number }
  | { type: "pause" }
  | { type: "resume" }
  | { type: "end"; reason: "abandoned" | "cracked" }
  | { type: "reclassify"; cracked: boolean };

export const DEFAULT_ZONE_TOLERANCE = 0.05;

export function defaultRideConfig(ftp: number): RideConfig {
  return {
    budget: defaultBudgetConfig(ftp),
    crack: DEFAULT_CRACK_CONFIG,
    zoneTolerance: DEFAULT_ZONE_TOLERANCE,
  };
}

export function initRideState(
  stage: Stage,
  config: RideConfig,
  loadedPRs: Record<string, number>
): RideState {
  const effortSets = detectEffortSets(stage.landmarks);

  const landmarkToSet = stage.landmarks.map(() => -1);
  effortSets.forEach((set, setIndex) => {
    for (const landmarkIndex of set.landmarkIndices) {
      landmarkToSet[landmarkIndex] = setIndex;
    }
  });

  return {
    stage,
    effortSets,
    landmarkToSet,
    loadedPRs,
    config,
    elapsedSec: 0,
    currentLandmarkIndex: 0,
    landmarkProgressSec: 0,
    perLandmark: stage.landmarks.map(() => ({
      wattSum: 0,
      weightedSec: 0,
      maxWatts: 0,
      timeInZoneSec: 0,
      elapsedSec: 0,
    })),
    perSet: effortSets.map(() => ({ wattSum: 0, weightedSec: 0, completedReps: 0 })),
    setResults: [],
    effort: initBudget(),
    shortfallSec: 0,
    paused: false,
    pausedSec: 0,
    cracked: false,
    burnAtCrackJ: null,
    crackAtElapsedSec: null,
    status: "active",
    endReason: null,
  };
}

function isInZone(watts: number, landmark: Landmark, tolerance: number): boolean {
  return Math.abs(watts - landmark.targetWatts) <= landmark.targetWatts * tolerance;
}

function handleTick(
  state: RideState,
  action: Extract<RideAction, { type: "tick" }>
): RideState {
  if (state.status === "ended") return state;

  if (state.paused) {
    return { ...state, pausedSec: state.pausedSec + action.dt };
  }

  const landmark = state.stage.landmarks[state.currentLandmarkIndex];
  if (!landmark) return state;

  const { watts, dt } = action;

  const perLandmark = [...state.perLandmark];
  const acc = perLandmark[state.currentLandmarkIndex];
  perLandmark[state.currentLandmarkIndex] = {
    wattSum: acc.wattSum + watts * dt,
    weightedSec: acc.weightedSec + dt,
    maxWatts: Math.max(acc.maxWatts, watts),
    timeInZoneSec:
      acc.timeInZoneSec + (isInZone(watts, landmark, state.config.zoneTolerance) ? dt : 0),
    elapsedSec: acc.elapsedSec + dt,
  };

  const setIndex = state.landmarkToSet[state.currentLandmarkIndex];
  const perSet = [...state.perSet];
  if (setIndex >= 0) {
    const setAcc = perSet[setIndex];
    perSet[setIndex] = {
      ...setAcc,
      wattSum: setAcc.wattSum + watts * dt,
      weightedSec: setAcc.weightedSec + dt,
    };
  }

  const effort = updateBudget(state.effort, watts, dt, state.config.budget);
  const elapsedSec = state.elapsedSec + dt;

  let shortfallSec = state.shortfallSec;
  let cracked = state.cracked;
  let burnAtCrackJ = state.burnAtCrackJ;
  let crackAtElapsedSec = state.crackAtElapsedSec;

  if (landmark.isWork) {
    shortfallSec = advanceShortfall(
      shortfallSec,
      watts,
      landmark.targetWatts,
      dt,
      state.config.crack
    );
    if (!cracked && hasLatched(shortfallSec, state.config.crack)) {
      cracked = true;
      burnAtCrackJ = effort.burnedJ;
      crackAtElapsedSec = elapsedSec;
    }
  } else {
    shortfallSec = 0;
  }

  let currentLandmarkIndex = state.currentLandmarkIndex;
  let landmarkProgressSec = state.landmarkProgressSec + dt;
  let setResults = state.setResults;
  let status: RideState["status"] = state.status;
  let endReason: RideState["endReason"] = state.endReason;

  if (landmarkProgressSec >= landmark.durationSec) {
    if (setIndex >= 0) {
      const set = state.effortSets[setIndex];
      perSet[setIndex] = {
        ...perSet[setIndex],
        completedReps: perSet[setIndex].completedReps + 1,
      };

      const isLastRep =
        set.landmarkIndices[set.landmarkIndices.length - 1] === state.currentLandmarkIndex;

      if (isLastRep) {
        const finished = perSet[setIndex];
        const avgWatts =
          finished.weightedSec > 0 ? Math.round(finished.wattSum / finished.weightedSec) : 0;

        // A workout can produce more than one set sharing a patternKey (e.g.
        // [2x60, 1x120, 2x60] — detectEffortSets closes a set on any duration
        // change). The baseline for "is this a PR" must fold in the best
        // *already-finalized* result this ride shares the same key, not just
        // the loaded PR, or a later weaker set of the same shape would
        // wrongly flag as a new record against the untouched loaded value.
        const loadedPR = state.loadedPRs[set.patternKey];
        const bestThisRide = setResults.reduce<number | null>(
          (best, result) =>
            result.patternKey === set.patternKey
              ? Math.max(best ?? -Infinity, result.avgWatts)
              : best,
          null
        );
        const baseline =
          loadedPR === undefined && bestThisRide === null
            ? null
            : Math.max(loadedPR ?? -Infinity, bestThisRide ?? -Infinity);

        setResults = [
          ...setResults,
          {
            patternKey: set.patternKey,
            avgWatts,
            isNewPR: baseline === null || avgWatts > baseline,
          },
        ];
      }
    }

    currentLandmarkIndex += 1;
    landmarkProgressSec = 0;
    shortfallSec = 0;

    if (currentLandmarkIndex >= state.stage.landmarks.length) {
      status = "ended";
      endReason = "completed";
    }
  }

  return {
    ...state,
    elapsedSec,
    currentLandmarkIndex,
    landmarkProgressSec,
    perLandmark,
    perSet,
    setResults,
    effort,
    shortfallSec,
    cracked,
    burnAtCrackJ,
    crackAtElapsedSec,
    status,
    endReason,
  };
}

export function rideReducer(state: RideState, action: RideAction): RideState {
  switch (action.type) {
    case "tick":
      return handleTick(state, action);

    case "pause":
      if (state.status === "ended" || state.paused) return state;
      return { ...state, paused: true };

    case "resume":
      if (state.status === "ended" || !state.paused) return state;
      // Reset the shortfall timer so a dip from before the break cannot carry across it.
      return { ...state, paused: false, shortfallSec: 0 };

    case "end": {
      if (state.status === "ended") return state;
      const cracked = action.reason === "cracked";
      return {
        ...state,
        status: "ended",
        endReason: "abandoned",
        paused: false,
        // The rider's stated reason is the final word on an early exit: "I have to
        // go" clears any latch the detector set, and "I'm cooked" keeps the original
        // latch moment if there was one.
        cracked,
        burnAtCrackJ: cracked ? state.burnAtCrackJ ?? state.effort.burnedJ : null,
        crackAtElapsedSec: cracked ? state.crackAtElapsedSec ?? state.elapsedSec : null,
      };
    }

    case "reclassify": {
      if (state.status !== "ended") return state;
      return action.cracked
        ? {
            ...state,
            cracked: true,
            burnAtCrackJ: state.burnAtCrackJ ?? state.effort.burnedJ,
            crackAtElapsedSec: state.crackAtElapsedSec ?? state.elapsedSec,
          }
        : { ...state, cracked: false, burnAtCrackJ: null, crackAtElapsedSec: null };
    }

    default:
      return state;
  }
}

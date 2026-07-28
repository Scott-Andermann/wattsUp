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
  | { type: "loadPRs"; prs: Record<string, number> }
  | { type: "applyFlavors"; flavors: string[] }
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

/**
 * Fold one patternKey's newly-finalized avgWatts into `setResults`, using the
 * max of the loaded PR and the best already-finalized result this ride shares
 * the same patternKey as the baseline (see Fix 2: a workout can finalize more
 * than one set under the same key, e.g. [2x60, 1x120, 2x60]).
 */
function finalizeSetResult(
  setResults: EffortSetResult[],
  patternKey: string,
  avgWatts: number,
  loadedPRs: Record<string, number>
): EffortSetResult[] {
  const loadedPR = loadedPRs[patternKey];
  const bestThisRide = setResults.reduce<number | null>(
    (best, result) =>
      result.patternKey === patternKey ? Math.max(best ?? -Infinity, result.avgWatts) : best,
    null
  );
  const baseline =
    loadedPR === undefined && bestThisRide === null
      ? null
      : Math.max(loadedPR ?? -Infinity, bestThisRide ?? -Infinity);

  return [
    ...setResults,
    { patternKey, avgWatts, isNewPR: baseline === null || avgWatts > baseline },
  ];
}

function handleTick(
  state: RideState,
  action: Extract<RideAction, { type: "tick" }>
): RideState {
  if (state.status === "ended") return state;

  if (state.paused) {
    return { ...state, pausedSec: state.pausedSec + action.dt };
  }

  const { watts, dt } = action;

  // The budget and the ride clock always take the whole tick exactly once,
  // no matter how many landmarks it spans below.
  const effort = updateBudget(state.effort, watts, dt, state.config.budget);
  const elapsedSec = state.elapsedSec + dt;

  const perLandmark = [...state.perLandmark];
  const perSet = [...state.perSet];
  let setResults = state.setResults;
  let currentLandmarkIndex = state.currentLandmarkIndex;
  let landmarkProgressSec = state.landmarkProgressSec;
  let shortfallSec = state.shortfallSec;
  let cracked = state.cracked;
  let burnAtCrackJ = state.burnAtCrackJ;
  let crackAtElapsedSec = state.crackAtElapsedSec;
  let status: RideState["status"] = state.status;
  let endReason: RideState["endReason"] = state.endReason;

  // A tick's dt is not necessarily bounded by one landmark: real Bluetooth
  // delivers variable (and sometimes multi-second) dt, so a single tick can
  // span several landmarks. Walk forward, giving each landmark only the
  // portion of dt that actually falls inside it -- both for accumulation
  // (proportional watt-seconds) and for crack detection (each landmark's own
  // isWork/target) -- carrying any overshoot into the next landmark in the
  // same tick.
  let remainingDt = dt;

  while (remainingDt > 0) {
    const landmark = state.stage.landmarks[currentLandmarkIndex];
    if (!landmark) break;

    const portion = Math.min(remainingDt, landmark.durationSec - landmarkProgressSec);

    const acc = perLandmark[currentLandmarkIndex];
    perLandmark[currentLandmarkIndex] = {
      wattSum: acc.wattSum + watts * portion,
      weightedSec: acc.weightedSec + portion,
      maxWatts: Math.max(acc.maxWatts, watts),
      timeInZoneSec:
        acc.timeInZoneSec +
        (isInZone(watts, landmark, state.config.zoneTolerance) ? portion : 0),
      elapsedSec: acc.elapsedSec + portion,
    };

    const setIndex = state.landmarkToSet[currentLandmarkIndex];
    if (setIndex >= 0) {
      const setAcc = perSet[setIndex];
      perSet[setIndex] = {
        ...setAcc,
        wattSum: setAcc.wattSum + watts * portion,
        weightedSec: setAcc.weightedSec + portion,
      };
    }

    if (landmark.isWork) {
      shortfallSec = advanceShortfall(
        shortfallSec,
        watts,
        landmark.targetWatts,
        portion,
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

    remainingDt -= portion;
    landmarkProgressSec += portion;

    if (landmarkProgressSec >= landmark.durationSec) {
      if (setIndex >= 0) {
        const set = state.effortSets[setIndex];
        perSet[setIndex] = {
          ...perSet[setIndex],
          completedReps: perSet[setIndex].completedReps + 1,
        };

        const isLastRep =
          set.landmarkIndices[set.landmarkIndices.length - 1] === currentLandmarkIndex;

        if (isLastRep) {
          const finished = perSet[setIndex];
          const avgWatts =
            finished.weightedSec > 0 ? Math.round(finished.wattSum / finished.weightedSec) : 0;
          setResults = finalizeSetResult(setResults, set.patternKey, avgWatts, state.loadedPRs);
        }
      }

      currentLandmarkIndex += 1;
      landmarkProgressSec -= landmark.durationSec;
      shortfallSec = 0;

      if (currentLandmarkIndex >= state.stage.landmarks.length) {
        status = "ended";
        endReason = "completed";
        break;
      }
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

    /**
     * The rider's stored bests arrive from Firestore after the ride is already
     * rolling, so the baseline is swapped in rather than fixed at init. Sets
     * that finalized before they landed keep the verdict they were given —
     * re-judging them here would flip a badge the rider has already seen.
     */
    case "loadPRs":
      return { ...state, loadedPRs: action.prs };

    /**
     * Story flavor arrives off the critical path after `embellishStage`. Patch
     * landmarks in place so the HUD/toast can read `landmark.flavor` without
     * resetting ride progress.
     */
    case "applyFlavors": {
      if (action.flavors.length !== state.stage.landmarks.length) return state;
      return {
        ...state,
        stage: {
          ...state.stage,
          landmarks: state.stage.landmarks.map((landmark, index) => ({
            ...landmark,
            flavor: action.flavors[index],
          })),
        },
      };
    }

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

import type { ExpandedSegment } from "@/courses/types";
import { advanceVirtualSpeed } from "@/game/coursePhysics";
import {
  creditSplit,
  initSplits,
  type CourseSplit,
} from "@/game/courseSplits";
import { courseTotalDistanceM, trackPosition } from "@/game/courseTracker";
import {
  initBudget,
  updateBudget,
  type EffortBudgetConfig,
  type EffortBudgetState,
} from "@/game/effortBudget";

/**
 * A ride over terrain. The free-ride state plus a position: with no power
 * targets there is still nothing for landmarks, zone accounting, the shortfall
 * detector or effort sets to measure against, so none of them exist here
 * either.
 */
export interface CourseRideState {
  config: EffortBudgetConfig;
  segments: ExpandedSegment[];
  totalDistanceM: number;
  /** Rider plus bike. Frozen for the whole ride. */
  massKg: number;
  /** Riding seconds. Paused time is tracked separately and never counted here. */
  elapsedSec: number;
  pausedSec: number;
  /** Watt-seconds. Divide by elapsedSec for a time-weighted average. */
  wattSum: number;
  maxWatts: number;
  effort: EffortBudgetState;
  distanceM: number;
  speedMps: number;
  segmentIndex: number;
  splits: CourseSplit[];
  paused: boolean;
  status: "active" | "ended";
  endReason: "completed" | "abandoned" | null;
}

export type CourseRideAction =
  | { type: "tick"; watts: number; dt: number }
  | { type: "pause" }
  | { type: "resume" }
  | { type: "end" };

export function initCourseRideState(
  segments: ExpandedSegment[],
  config: EffortBudgetConfig,
  massKg: number,
): CourseRideState {
  return {
    config,
    segments,
    totalDistanceM: courseTotalDistanceM(segments),
    massKg,
    elapsedSec: 0,
    pausedSec: 0,
    wattSum: 0,
    maxWatts: 0,
    effort: initBudget(),
    distanceM: 0,
    speedMps: 0,
    segmentIndex: 0,
    splits: initSplits(segments),
    paused: false,
    status: "active",
    endReason: null,
  };
}

export function courseRideReducer(
  state: CourseRideState,
  action: CourseRideAction,
): CourseRideState {
  switch (action.type) {
    case "tick": {
      if (state.status === "ended") return state;

      // Paused time is real time but not ride time: crediting it would dilute
      // the average with a stretch the rider was not pedalling through, and
      // move them down a course they were standing still on.
      if (state.paused) {
        return { ...state, pausedSec: state.pausedSec + action.dt };
      }

      const { watts, dt } = action;
      const gradePct = trackPosition(state.segments, state.distanceM)?.gradePct ?? 0;

      const speedMps = advanceVirtualSpeed({
        watts,
        gradePct,
        massKg: state.massKg,
        speedMps: state.speedMps,
        dt,
      });
      const distanceM = Math.min(
        state.distanceM + speedMps * dt,
        state.totalDistanceM,
      );
      const completed = distanceM >= state.totalDistanceM;

      return {
        ...state,
        elapsedSec: state.elapsedSec + dt,
        wattSum: state.wattSum + watts * dt,
        maxWatts: Math.max(state.maxWatts, watts),
        effort: updateBudget(state.effort, watts, dt, state.config),
        speedMps,
        distanceM,
        // Credit the segment the rider was on when the tick began; resolve the
        // index afterwards so the next tick starts from where they now are.
        splits: creditSplit(state.splits, state.segmentIndex, watts, dt),
        segmentIndex:
          trackPosition(state.segments, distanceM)?.segmentIndex ??
          state.segmentIndex,
        status: completed ? "ended" : state.status,
        endReason: completed ? "completed" : state.endReason,
        paused: completed ? false : state.paused,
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
      return {
        ...state,
        status: "ended",
        endReason: "abandoned",
        paused: false,
      };

    default:
      return state;
  }
}

export function courseRideAvgWatts(state: CourseRideState): number {
  return state.elapsedSec > 0 ? Math.round(state.wattSum / state.elapsedSec) : 0;
}

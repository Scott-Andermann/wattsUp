import type { CourseRideState } from "@/game/courseReducer";
import { splitAvgWatts } from "@/game/courseSplits";
import { trackPosition } from "@/game/courseTracker";
import type { BuildRideCommitOptions, RideCommit } from "@/game/rideCommit";

/** Distinguishes a course outcome from a workout signature in one namespace. */
export const COURSE_SIGNATURE_PREFIX = "course:";

/** Riding seconds a course ride must reach before it counts toward the tally. */
export const MIN_COUNTED_COURSE_RIDE_SEC = 300;

export interface CourseSplitResult {
  segmentId: string;
  lap: number;
  name: string;
  elapsedSec: number;
  avgWatts: number;
}

export interface CourseResult {
  courseId: string;
  /** False for a DNF. */
  completed: boolean;
  finishTimeSec: number | null;
  elevationGainM: number;
  /** One row per segment instance, so a crit shows every lap separately. */
  splits: CourseSplitResult[];
}

export interface CourseRecordCandidates {
  finishTimeSec: number | null;
  /** Keyed by authored segment id — a record is independent of lap. */
  bestSegmentSec: Record<string, number>;
}

export interface BuildCourseCommitOptions extends BuildRideCommitOptions {
  courseId: string;
  courseName: string;
}

/**
 * The outcome document's signature for a course.
 *
 * Catalog ids already carry the `course:` prefix (`COURSE_ID_PREFIX` in
 * `courses/catalog.ts`), so this is normally the identity. The guard exists so
 * a future id from another source still lands in the same namespace rather
 * than colliding with a workout's structure hash.
 */
export function courseSignature(courseId: string): string {
  return courseId.startsWith(COURSE_SIGNATURE_PREFIX)
    ? courseId
    : `${COURSE_SIGNATURE_PREFIX}${courseId}`;
}

/**
 * Flatten a finished course ride into the payload the persistence layer
 * writes, so `services/` never depends on reducer internals.
 *
 * `cracked` is hardcoded false for the same reason `buildFreeRideCommit`
 * hardcodes it: the shortfall detector measures against an interval's target,
 * and a course has none. That is also why `freeRide` is true — the capacity
 * model must not read this as a survived burn.
 */
export function buildCourseCommit(
  state: CourseRideState,
  options: BuildCourseCommitOptions,
): { commit: RideCommit; result: CourseResult } {
  const completed = state.endReason === "completed";

  const result: CourseResult = {
    courseId: options.courseId,
    completed,
    finishTimeSec: completed ? Math.round(state.elapsedSec) : null,
    elevationGainM: Math.round(
      trackPosition(state.segments, state.distanceM)?.elevationGainM ?? 0,
    ),
    splits: state.splits
      .filter((split) => split.elapsedSec > 0)
      .map((split) => ({
        segmentId: split.segmentId,
        lap: split.lap,
        name: split.name,
        elapsedSec: Math.round(split.elapsedSec),
        avgWatts: splitAvgWatts(split),
      })),
  };

  const commit: RideCommit = {
    rideId: options.rideId,
    workoutSignature: courseSignature(options.courseId),
    workoutName: options.courseName,
    endedAtMs: options.endedAtMs,
    ftpAtRide: options.ftpAtRide,
    totalBurnJ: state.effort.burnedJ,
    peakBurnJ: state.effort.peakBurnedJ,
    cracked: false,
    burnAtCrackJ: null,
    crackAtElapsedSec: null,
    pausedSec: state.pausedSec,
    elapsedSec: state.elapsedSec,
    distanceM: options.distanceM,
    endReason: completed ? "completed" : "abandoned",
    records: [],
    countsAsCompletedRide:
      completed && state.elapsedSec >= MIN_COUNTED_COURSE_RIDE_SEC,
    freeRide: true,
    courseResult: result,
  };

  return { commit, result };
}

/**
 * What this ride offers the record book.
 *
 * A ride crosses the same segment once per lap, so several splits share one
 * `segmentId`; only the fastest can be a candidate. Records are keyed by
 * segment rather than by lap deliberately — a record is about the effort, not
 * about where in the ride it sat, the same reasoning that keeps `archetype`
 * out of `patternKey` in `game/effortSets.ts`.
 *
 * A DNF offers nothing at all. Its last split is a partial, and the segments
 * before it were ridden under different pacing than a full attempt.
 */
export function courseRecordCandidates(
  result: CourseResult,
): CourseRecordCandidates {
  if (!result.completed) {
    return { finishTimeSec: null, bestSegmentSec: {} };
  }

  const bestSegmentSec: Record<string, number> = {};
  for (const split of result.splits) {
    const existing = bestSegmentSec[split.segmentId];
    if (existing === undefined || split.elapsedSec < existing) {
      bestSegmentSec[split.segmentId] = split.elapsedSec;
    }
  }

  return { finishTimeSec: result.finishTimeSec, bestSegmentSec };
}

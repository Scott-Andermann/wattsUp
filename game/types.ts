/**
 * Shared domain types for the game layer. No logic.
 *
 * A type belongs here once more than one module reads it, plus anything such a
 * type structurally contains — a state shape and its field types have to travel
 * together, or this file would have to import back from the module it was
 * extracted from and re-create the import cycle the extraction removed.
 *
 * Single-module types (action unions, per-module option bags) deliberately stay
 * next to the code that owns them.
 */

import type { ExpandedSegment } from "@/courses/types";

/**
 * One row of the Build screen. Owned by `workouts/types.ts` — the workout model
 * is the builder's domain and the game layer is its consumer. Re-exported here
 * so existing `@/game/types` imports keep working.
 */
export type { PowerType, RideInterval } from "@/workouts/types";

// ---------------------------------------------------------------------------
// Story: the workout as a narrated stage
// ---------------------------------------------------------------------------

export type LandmarkArchetype =
  | "warmup"
  | "climb"
  | "sprint"
  | "tempo"
  | "recovery"
  | "cooldown";

/** One interval rendered as a story beat. */
export interface Landmark {
  index: number;
  name: string;
  archetype: LandmarkArchetype;
  durationSec: number;
  targetWatts: number;
  isWork: boolean;
  flavor?: string;
}

export interface Stage {
  workoutSignature: string;
  theme: string;
  landmarks: Landmark[];
  totalDurationSec: number;
}

/**
 * A run of consecutive equal-duration work efforts, e.g. 4x2min.
 * `archetype` is metadata only and is deliberately NOT part of `patternKey`,
 * so "best 4x2min" stays unified across climb and sprint variants.
 */
export interface EffortSet {
  patternKey: string;
  reps: number;
  durationSec: number;
  landmarkIndices: number[];
  archetype: LandmarkArchetype;
}

export const WORK_ARCHETYPES: readonly LandmarkArchetype[] = [
  "climb",
  "sprint",
  "tempo",
];

export function isWorkArchetype(archetype: LandmarkArchetype): boolean {
  return WORK_ARCHETYPES.includes(archetype);
}

// ---------------------------------------------------------------------------
// Effort budget: the match-burning model every ride kind shares
// ---------------------------------------------------------------------------

export interface EffortBudgetConfig {
  /** Burn accrues above this, regen below it. Defaults to FTP at ride time. */
  thresholdWatts: number;
  /** 0..1 scaling of below-threshold recovery. */
  regenFactor: number;
  /** Display unit: burnedJ / joulesPerMatch gives whole "matches". */
  joulesPerMatch: number;
}

export interface EffortBudgetState {
  /** Running total, floored at 0. Deliberately has no ceiling. */
  burnedJ: number;
  /** High-water mark, so a deep dig survives a later recovery. */
  peakBurnedJ: number;
}

// ---------------------------------------------------------------------------
// Crack detection
// ---------------------------------------------------------------------------

export interface CrackConfig {
  /** How far under target counts as a shortfall, as a fraction of target. */
  shortfallPct: number;
  /** Consecutive shortfall seconds required before the ride latches as cracked. */
  sustainedSec: number;
}

// ---------------------------------------------------------------------------
// Workout ride state
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Free ride state
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Course ride state
// ---------------------------------------------------------------------------

/**
 * One traversal of one segment, as ridden.
 *
 * Keyed by instance, not by authored segment: a crit records eight rows for
 * the same `segmentId`, one per lap, so the summary can show lap 1 against
 * lap 8. Folding those down to one record per segment is `courseCommit`'s job,
 * not this module's.
 */
export interface CourseSplit {
  segmentId: string;
  lap: number;
  name: string;
  elapsedSec: number;
  /** Watt-seconds. Divide by elapsedSec for a time-weighted average. */
  wattSum: number;
}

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

// ---------------------------------------------------------------------------
// Commit payloads: what `services/` persists
// ---------------------------------------------------------------------------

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

export interface RideCommitRecord {
  patternKey: string;
  bestAvgWatts: number;
}

export interface RideCommit {
  rideId: string;
  workoutSignature: string;
  workoutName: string;
  endedAtMs: number;
  ftpAtRide: number;
  totalBurnJ: number;
  peakBurnJ: number;
  cracked: boolean;
  burnAtCrackJ: number | null;
  crackAtElapsedSec: number | null;
  pausedSec: number;
  /** Active ride time in seconds (excludes paused time). */
  elapsedSec: number;
  /** Metres covered, integrated from trainer speed by the recorder. */
  distanceM: number;
  endReason: "completed" | "abandoned";
  /** Only the results that beat their loaded record. */
  records: RideCommitRecord[];
  /** Whether this ride counts toward the rider's ride tally. */
  countsAsCompletedRide: boolean;
  /** True for an unstructured ride: no plan, no targets, no effort records. */
  freeRide: boolean;
  /**
   * Present only on a course ride. Optional for the same reason `distanceM`
   * is optional on `StoredRideOutcome`: every ride written before courses
   * existed has none.
   */
  courseResult?: CourseResult;
}

export interface BuildRideCommitOptions {
  rideId: string;
  ftpAtRide: number;
  endedAtMs: number;
  /** From the recorder's snapshot. No game rule reads it. */
  distanceM: number;
}

// ---------------------------------------------------------------------------
// Ride clock and recording
// ---------------------------------------------------------------------------

/** A reading after the staleness rule has been applied to it. */
export interface ResolvedTick {
  watts: number;
  cadence: number | null;
  speedKph: number | null;
  hr: number | null;
  /** False once the last sample aged out — the rider stopped or the link dropped. */
  fresh: boolean;
}

/**
 * One second of a ride, as recorded.
 *
 * `null` means the sensor did not report that channel — distinct from zero,
 * which means it reported nothing happening.
 */
export interface RideSample {
  /** Offset from the recording's startedAtMs. Wall clock, so a pause is a gap. */
  tMs: number;
  watts: number;
  cadence: number | null;
  speedKph: number | null;
  hr: number | null;
  /** Cumulative metres at this sample. */
  distanceM: number;
}

export interface RideRecording {
  startedAtMs: number;
  samples: RideSample[];
  distanceM: number;
}

// ---------------------------------------------------------------------------
// Capacity model
// ---------------------------------------------------------------------------

/** One ride's contribution to the capacity model. */
export interface RideOutcome {
  rideId: string;
  endedAtMs: number;
  ftpAtRide: number;
  totalBurnJ: number;
  cracked: boolean;
  burnAtCrackJ: number | null;
  endReason: "completed" | "abandoned";
  /**
   * Optional so documents written before free ride existed still count.
   * Free rides are excluded entirely: with no target there is no shortfall to
   * detect, so `cracked` is structurally false even for a ride the rider blew
   * up on — which would inflate the survived-burn lower bound.
   */
  freeRide?: boolean;
}

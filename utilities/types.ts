/**
 * Domain types shared across more than one top-level directory. No logic.
 *
 * A type lives here once `app/`, `components/`, `constants/`, `game/`,
 * `hooks/`, `services/` or `workouts/` read it from outside its home
 * directory, plus anything such a type structurally contains — a state shape
 * and its field types have to travel together, or this file would import back
 * from the directory it was extracted from and create a cycle.
 *
 * Types read by exactly one directory stay in that directory's own `types.ts`.
 */

// ---------------------------------------------------------------------------
// Workout model: the authored form and its expansion
// ---------------------------------------------------------------------------

export type PowerType = "watts" | "percent";

/** The flat, expanded unit of a workout. */
export interface RideInterval {
  id: string;
  duration: number; // seconds
  powerValue: number; // start power
  powerEndValue: number | null; // present => linear ramp from powerValue to this value
  powerType: PowerType;
  targetRpm: number | null;
}

/** A repeated group. Holds intervals only — repeat blocks never nest. */
export interface RepeatBlock {
  kind: "repeat";
  id: string;
  reps: number;
  children: RideInterval[];
}

export interface IntervalSegment {
  kind: "interval";
  id: string;
  interval: RideInterval;
}

export type WorkoutSegment = IntervalSegment | RepeatBlock;

/** The authored form. This is what is stored; the flat list is derived. */
export interface Workout {
  id: string;
  name: string;
  description: string;
  segments: WorkoutSegment[];
  source: "catalog" | "user";
  authorUid?: string;
  createdAt?: unknown; // Firestore timestamp
  updatedAt?: unknown;
  /**
   * Set when the workout's intervals are generated at ride time rather than
   * authored. A generated workout has no `segments`, no profile, and no
   * derived metadata — the ride screen builds its intervals from the rider's
   * own numbers when the ride starts.
   */
  mode?: "ftpRamp";
}

/**
 * Intensity bands, ascending. The vocabulary the whole app classifies effort
 * in: `workouts/zones.ts` owns the thresholds and the classifier, the Library
 * filters on it, and the profile chart and card colour by it.
 */
export type Zone =
  | "recovery"
  | "endurance"
  | "tempo"
  | "sweetSpot"
  | "threshold"
  | "vo2max"
  | "anaerobic";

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
// Course model: the authored terrain and its expansion
// ---------------------------------------------------------------------------

export type CourseArchetype = "climb" | "rolling" | "crit" | "flat";

/** One authored stretch of road at a constant gradient. */
export interface CourseSegment {
  id: string;
  name: string; // "The Wall", "False flat"
  distanceM: number;
  /** Percentage: 6.5 means 6.5%. Descents are negative. */
  gradePct: number;
}

export interface Course {
  id: string;
  name: string;
  description: string;
  archetype: CourseArchetype;
  /** Where the course came from. Imported GPX courses are `"user"`. */
  source: "catalog" | "user";
  segments: CourseSegment[];
  /** The segment list repeats this many times. Absent means one pass. */
  laps?: number;
}

/**
 * One traversal of one authored segment, placed on the course.
 *
 * Two identities, deliberately separate. `lap` distinguishes instances so the
 * splits table can show lap 1 against lap 8; `segmentId` is stable across laps
 * so records do not fragment — a record is about the effort, not about where
 * in the ride it sat. Nothing suffixes an id.
 */
export interface ExpandedSegment {
  segmentId: string;
  lap: number;
  name: string;
  startDistanceM: number;
  distanceM: number;
  gradePct: number;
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
// Tracks: the derived side. `tracks/types.ts` owns the authored side.
// ---------------------------------------------------------------------------

/** One authored element flattened onto the lap's distance axis. */
export interface TrackSegment {
  startM: number;
  lengthM: number;
  gradePct: number;
}

/**
 * A corner as the physics reads it. `radiusM` is the physical primitive —
 * there is no severity dial anywhere in the model.
 */
export interface TrackCorner {
  /** 1-based — "T1". */
  index: number;
  /** Where braking must be finished. */
  entryDistanceM: number;
  exitDistanceM: number;
  radiusM: number;
  /** Signed: positive right, negative left. */
  turnDeg: number;
  /** The corner's own length on the distance axis. */
  arcLengthM: number;
  gradePct: number;
  /** Gate speed in m/s. Authored as kph; converted once, here. */
  gateSpeedMps: number;
  /** Road before `entryDistanceM` over which the gate wall is held. */
  gateLeadM: number;
}

/** One lap. Laps wrap rather than expand, so there is only ever one of these. */
export interface Track {
  slug: string;
  name: string;
  description: string;
  lapDistanceM: number;
  segments: TrackSegment[];
  corners: TrackCorner[];
  elevationGainM: number;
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

/** What the summary screen badges. */
export interface CourseRecordDelta {
  finishTimeIsPR: boolean;
  previousFinishTimeSec: number | null;
  /** Authored segment ids this ride improved on. */
  segmentPRs: string[];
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
  /** Present only on a race ride. */
  raceResult?: RaceResult;
  /** Present only on a run. */
  runResult?: RunResult;
}

// ---------------------------------------------------------------------------
// Sensors and devices
// ---------------------------------------------------------------------------

export type SensorRole = "trainer" | "heartRate";

export type ConnectionStatus =
  | "idle"
  | "scanning"
  | "connecting"
  | "connected"
  | "disconnected"
  | "error"
  | "bluetoothOff"
  | "permissionDenied";

export interface PersistedDevice {
  role: SensorRole;
  deviceId: string;
  name: string;
}

export interface ScannedDevice {
  id: string;
  name: string;
  rssi: number | null;
}

/** Tick shape shared with the future gamification feed seam. */
export interface SensorTick {
  watts: number;
  cadence?: number;
  /** Instantaneous speed, only sent when the machine clears the More Data flag. */
  speedKph?: number;
  hr?: number;
  dt: number;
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

/**
 * The shape actually persisted to a `rideOutcomes` document: `RideOutcome`
 * plus the extra fields this collection carries that the capacity model
 * (`RideOutcome`) does not need. Written by `commitRideOutcome` and read back
 * (widened down to `RideOutcome`) by `loadRecentOutcomes`. Typing both ends
 * against this one contract means a field added to `RideOutcome` fails to
 * compile here instead of silently feeding `undefined` into
 * `estimateCapacity`, where an untyped `undefined` can turn a `Math.max`/
 * `Math.min` into `NaN` and defeat every `!== null` guard in that module.
 */
export type StoredRideOutcome = RideOutcome & {
  workoutSignature: string;
  peakBurnJ: number;
  crackAtElapsedSec: number | null;
  pausedSec: number;
  workoutName?: string;
  /** Active ride time in seconds (excludes paused time). */
  elapsedSec: number;
  /**
   * Optional because rides recorded before the sample recorder existed have no
   * distance at all. Always written for new rides.
   */
  distanceM?: number;
  /**
   * Effort-set records this ride set, frozen at commit time. Stored rather
   * than looked up so a medal survives the record being beaten later.
   * Absent on every ride committed before this field existed.
   */
  records?: RideCommitRecord[];
  /**
   * Course records this ride set. Written by `saveCourseRecordDelta` after the
   * outcome itself, because the delta is only known once the ride has been
   * folded into the course's record document.
   */
  courseRecord?: CourseRecordDelta;
  /** Present only on a course ride. */
  courseResult?: CourseResult;
  /** Present only on a race ride. */
  raceResult?: RaceResult;
  /** Present only on a run. */
  runResult?: RunResult;
};

// ---------------------------------------------------------------------------
// Racing skills: the trait-to-physics boundary for racing mode
// ---------------------------------------------------------------------------

/**
 * Four independent traits, integer levels 0..100. One trait, one physical
 * quantity, no cross-terms — the interaction between them is emergent through
 * the physics. `game/racingSkills.ts` owns what a level means; nothing else
 * may re-derive it.
 *
 * Lives here rather than in `game/types.ts` because `RaceRider` carries it and
 * the HUD reads `RaceRider`.
 */
export interface RacingSkills {
  braking: number;
  cornering: number;
  drafting: number;
  attacking: number;
}

/** Moves bot means and ceilings only. Never the %FTP bands, never the player. */
export type RaceDifficulty = "easy" | "standard" | "hard";

// ---------------------------------------------------------------------------
// Racing: ride-time state. The HUD reads these.
// ---------------------------------------------------------------------------

/**
 * The gate a rider is serving. One at a time, deliberately: a held gate blocks
 * the next corner from arming, which is what makes "the wall persists past the
 * corner until met" fall out of the ordering rather than needing its own rule.
 */
export interface RiderGate {
  cornerIndex: number;
  /** True while the wall is on. Cleared by reaching the gate speed. */
  held: boolean;
  /**
   * Absolute, cumulative distance of the corner exit — not lap-local. Disarming
   * against an absolute distance is what keeps the rule free of lap-wrap cases.
   */
  exitDistanceM: number;
}

/**
 * One rider. The player and every bot carry the same fields and run the same
 * physics kernel — a bot is a rider with different numbers, which is what makes
 * bot difficulty and player progression the same dial.
 */
export interface RaceRider {
  riderId: string;
  name: string;
  isPlayer: boolean;
  ftp: number;
  skills: RacingSkills;
  matchCeiling: number;
  /** Counts up across laps; the finish is absolute. */
  distanceM: number;
  speedMps: number;
  watts: number;
  effort: EffortBudgetState;
  budget: EffortBudgetConfig;
  /** Latched for the whole race once crossed. No mid-race recovery. */
  cracked: boolean;
  attacking: boolean;
  /** The speed gate being served, if any. */
  gate: RiderGate | null;
  finishTimeSec: number | null;
  lapTimesSec: number[];
}

export interface LiveAttack {
  riderId: string;
  latchedAtSec: number;
  latencySec: number;
}

export interface RaceState {
  trackSlug: string;
  lapDistanceM: number;
  laps: number;
  difficulty: RaceDifficulty;
  seed: number;
  /** Advances only on the 1 Hz tactical phase. Sub-steps are sterile. */
  rngCursor: number;
  /** Wire-only draft gain, carried here so `buildRaceCommit` can record it. */
  draftGainKappa: number;
  massKg: number;
  /**
   * The rolling neutral in front of the line. While `"neutral"` the field is
   * pinned in formation and nothing is at stake; racing begins the instant it
   * flips, which is also when `elapsedSec` starts moving.
   */
  phase: "neutral" | "racing";
  neutralRemainingSec: number;
  elapsedSec: number;
  pausedSec: number;
  paused: boolean;
  riders: RaceRider[];
  /** Bot memories, keyed by riderId. Stored in state so they survive tick replay. */
  botMemories: Record<string, import("@/game/types").BotMemory>;
  /** The live attack, if any. */
  liveAttack: LiveAttack | null;
  status: "active" | "ended";
  endReason: "completed" | "abandoned" | null;
}

export type RaceAction =
  | { type: "tick"; watts: number; dtSec: number }
  | { type: "pause" }
  | { type: "resume" }
  | { type: "end"; reason: "completed" | "abandoned" };

export interface RaceRiderResult {
  riderId: string;
  name: string;
  isPlayer: boolean;
  /** 1-based. */
  position: number;
  /** Null for a rider still on the road when the player finished. */
  finishTimeSec: number | null;
  ftp: number;
  cracked: boolean;
}

/**
 * All eight rows are stored rather than re-derived from the seed: determinism
 * makes a replay valid only against the code that produced it, and the first
 * tuning commit to `botTactics` would make every stored race unreadable.
 *
 * No `RacingSkills` here, deliberately — `ftp` is what makes a result readable a
 * month later, skills are never shown to the rider, and keeping them out is what
 * lets this type stay free of ride-time detail.
 */
export interface RaceResult {
  trackId: string;
  laps: number;
  fieldSize: number;
  difficulty: RaceDifficulty;
  seed: number;
  /** Wire-only draft gain in force for this ride. Without it, races are not comparable. */
  draftGainKappa: number;
  finishPosition: number;
  finishTimeSec: number | null;
  /** The player's. */
  lapTimesSec: number[];
  riders: RaceRiderResult[];
}

// ---------------------------------------------------------------------------
// Roguelike run: ride-time state. The run screen and HUD read these.
// ---------------------------------------------------------------------------

export type RunRoomKind = "hold" | "climb" | "sprint" | "grind" | "ramp";

/** Every card a draft can offer. Order is CARD_POOL's (`game/runCards.ts`). */
export type RunCardId =
  | "metronome"
  | "mountainGoat"
  | "kick"
  | "snowball"
  | "pyro"
  | "steady"
  | "secondWind"
  | "tailwind"
  | "deepBreath"
  | "allIn"
  | "glassLegs";

/** What the trainer should hold right now. The screen writes it on change. */
export type TrainerCommand =
  | { mode: "sim"; gradePct: number }
  | { mode: "erg"; watts: number };

/** A room as it closed. */
export interface RunRoomResult {
  /** 1-based. */
  index: number;
  kind: RunRoomKind;
  /** The room's `roomIntensity`: 1 in the main run, rising in endless. */
  intensity: number;
  /** Unrounded, as the room accrued them. */
  basePoints: number;
  score: number;
  /** False when the room was cut short. */
  cleared: boolean;
  /** Total shortfall seconds in the room, unbroken or not. */
  shortfallSec: number;
}

export type RunPhase =
  | { kind: "warmup"; elapsedSec: number }
  | {
      kind: "room";
      /** 1-based. */
      index: number;
      roomKind: RunRoomKind;
      elapsedSec: number;
      /** Unrounded; the room's score rounds it when the room closes. */
      basePoints: number;
      /** Virtual speed; it moves only in a Climb, which opens at par. 0 elsewhere. */
      speedMps: number;
      /** A Climb's par speed, fixed when the room opens. 0 elsewhere. */
      parSpeedMps: number;
      /** Unbroken shortfall against the crack floor; latches at the crack config's sustainedSec. */
      shortfallSec: number;
      /** Every shortfall second this room, unbroken or not. */
      shortfallTotalSec: number;
      /** The last SPRINT_PEAK_WINDOW_SEC of samples, kept only in a Sprint. Empty elsewhere. */
      recent: { watts: number; dtSec: number }[];
      /** One-shots taken from the draft before this room; they last this room only. */
      tailwind: boolean;
      allIn: boolean;
    }
  | {
      kind: "draft";
      /** 1-based index of the room the window leads into. */
      nextIndex: number;
      /** Three distinct cards; the first is taken if the window runs out without a selection. */
      offer: RunCardId[];
      /** Pending choice until Ready or expiry. */
      picked: RunCardId | null;
      /** Ready has committed the choice; no further changes are allowed. */
      locked: boolean;
      remainingSec: number;
    }
  | { kind: "cooldown" };

export interface RunState {
  seed: number;
  ftp: number;
  /** Rider plus bike, for virtual speed. */
  massKg: number;
  status: "running" | "ended";
  paused: boolean;
  phase: RunPhase;
  /** Every unpaused second, warmup and cooldown included. */
  elapsedSec: number;
  pausedSec: number;
  /** Drafted cards in drafted order, duplicates included. */
  cards: { id: RunCardId; consumed: boolean }[];
  /**
   * One-shots drafted but not yet used: Tailwind and All In go onto the next
   * room, Deep Breath onto the next draft window. One-shots never join `cards`.
   */
  pending: { tailwind: boolean; allIn: boolean; deepBreath: boolean };
  /** Every closed room, in order. */
  rooms: RunRoomResult[];
  /** Sum of the closed rooms' scores. */
  score: number;
  /** Score when room MAIN_ROOM_COUNT closed; null until the finish. */
  scoreAtFinish: number | null;
  /**
   * What sent the run to cooldown: the rider's End, or the first unforgiven
   * latch in endless. Null until then.
   */
  endCause: "rider-ended" | "endless-crack" | null;
  /** Burn off FTP over every phase but the warmup. Pyro reads its peak. */
  effort: EffortBudgetState;
}

export type RunAction =
  | { type: "tick"; watts: number; dtSec: number }
  | { type: "pick"; card: RunCardId } // one per draft window
  | { type: "ready" } // after a pick: cut the window to DRAFT_SKIP_LEAD_SEC
  | { type: "end" } // rider taps End → the room banks uncleared → cooldown
  | { type: "done" } // rider taps Done in cooldown → status ended
  | { type: "pause" }
  | { type: "resume" };

/** A run as saved with its ride. Personal best reads `score`. */
export interface RunResult {
  seed: number;
  score: number;
  /** Null when the run stopped short of the finish. */
  scoreAtFinish: number | null;
  roomsRidden: number;
  roomsCleared: number;
  /** As on the run state. */
  endCause: RunState["endCause"];
  /** Cards drafted, in pick order. Empty until the draft window exists. */
  cards: string[];
  rooms: RunRoomResult[];
}

// ---------------------------------------------------------------------------
// Rider profile
// ---------------------------------------------------------------------------

export interface UserProfile {
  name?: string;
  age?: number;
  weight?: number;
  height?: number;
  ftp?: number;
  /** ISO timestamp of the last in-app FTP ramp completion. */
  ftpTestCompletedAt?: string;
  updatedAt?: any;
  rides?: number;
}

import { useQuery } from '@tanstack/react-query';
import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';

import { expandCourse } from '@/courses/expand';
import type { Course } from '@/courses/types';
import { buildCourseCommit } from '@/game/courseCommit';
import {
  advanceVirtualSpeed,
  mpsToKph,
  totalMassKg,
} from '@/game/coursePhysics';
import {
  courseRideAvgWatts,
  courseRideReducer,
  initCourseRideState,
} from '@/game/courseReducer';
import type { CourseRideState } from '@/game/courseReducer';
import { trackPosition, type CoursePosition } from '@/game/courseTracker';
import { DEFAULT_FTP } from '@/game/defaultWorkout';
import { defaultBudgetConfig, toMatches } from '@/game/effortBudget';
import { useRideClock } from '@/hooks/useRideClock';
import { saveSamplesQuietly, useRideRecorder } from '@/hooks/useRideRecorder';
import type { CommitStatus } from '@/hooks/useRideSession';
import {
  commitCourseRecords,
  type CourseRecordDelta,
} from '@/services/courseRecords';
import { commitRideOutcome, commitRideRecords } from '@/services/effortRecords';
import { getUserProfile } from '@/services/firestore';
import type { SensorTick } from '@/services/sensors/types';

/**
 * Belt-and-braces floor on control-point writes. Grade only changes at segment
 * boundaries, so the unchanged-grade check below already does the throttling;
 * this stops a pathological course of very short segments flooding the link.
 */
const SIM_WRITE_MIN_INTERVAL_MS = 1000;

export interface CourseSession {
  state: CourseRideState;
  course: Course;
  ftp: number;
  massKg: number;
  elapsedSec: number;
  pausedSec: number;
  avgWatts: number;
  maxWatts: number;
  matchesBurned: number;
  distanceM: number;
  remainingM: number;
  totalDistanceM: number;
  elevationGainM: number;
  speedKph: number;
  gradePct: number;
  segmentIndex: number;
  position: CoursePosition | null;
  paused: boolean;
  ended: boolean;
  completed: boolean;
  commitStatus: CommitStatus;
  commitError: string | null;
  /** Set when the ride saved but its recording did not. Never blocks the ride. */
  sampleError: string | null;
  /** Null until the records are written, and after a failed record write. */
  recordDelta: CourseRecordDelta | null;
  pause: () => void;
  resume: () => void;
  /** Ends the ride early. Finishing the course ends it on its own. */
  end: () => void;
  retryCommit: () => void;
}

export interface CourseSessionOptions {
  /** Writes grade to the trainer. Absent in tests and on a dumb trainer. */
  onSimGrade?: (gradePct: number) => void;
}

/**
 * Runs one course off the live trainer feed. Same clock, same effort budget and
 * same commit seam as a free ride; the terrain is what is added.
 */
export function useCourseSession(
  lastTick: SensorTick | null,
  course: Course,
  options: CourseSessionOptions = {},
): CourseSession {
  const { onSimGrade } = options;

  const { data: profile } = useQuery({
    queryKey: ['userProfile'],
    queryFn: getUserProfile,
  });
  const liveFtp = profile?.ftp && profile.ftp > 0 ? profile.ftp : DEFAULT_FTP;

  // Frozen at first render, as both other ride types freeze their own config: a
  // late profile fetch must not re-scale a burn total already accumulating, nor
  // re-weight a rider already halfway up a climb.
  const seedFtpRef = useRef<number | null>(null);
  if (seedFtpRef.current === null) seedFtpRef.current = liveFtp;
  const ftp = seedFtpRef.current;

  const seedMassRef = useRef<number | null>(null);
  if (seedMassRef.current === null)
    seedMassRef.current = totalMassKg(profile?.weight);
  const massKg = seedMassRef.current;

  const segments = useMemo(() => expandCourse(course), [course]);

  const [state, dispatch] = useReducer(courseRideReducer, null, () =>
    initCourseRideState(segments, defaultBudgetConfig(ftp), massKg),
  );

  const ended = state.status === 'ended';

  // `stateRef` keeps the commit effect off `state`, which changes every tick,
  // and lets the tick callback below read the live position without
  // re-subscribing.
  const stateRef = useRef(state);
  stateRef.current = state;

  const recorder = useRideRecorder();

  useRideClock(lastTick, !ended, (tick, dt) => {
    const current = stateRef.current;
    dispatch({ type: 'tick', watts: tick.watts, dt });

    if (current.paused || current.status === 'ended') return;

    // Recompute the step the reducer is about to take. Both run the same pure
    // function over the same inputs, so the recorded speed is identical to the
    // reducer's, not merely close — and the recording's distance therefore
    // matches the ride's.
    const gradePct =
      trackPosition(current.segments, current.distanceM)?.gradePct ?? 0;
    const speedMps = advanceVirtualSpeed({
      watts: tick.watts,
      gradePct,
      massKg: current.massKg,
      speedMps: current.speedMps,
      dt,
    });

    // Substituting virtual speed is what keeps the recorder's trainer-speed
    // integration honest for a course; the recorder itself needs no course
    // branch.
    recorder.record({ ...tick, speedKph: mpsToKph(speedMps) }, dt, Date.now());
  });

  const position = useMemo(
    () => trackPosition(state.segments, state.distanceM),
    [state.segments, state.distanceM],
  );

  // Hold the trainer on the current segment's gradient. Writes only on change,
  // with a hard floor between them.
  // `atMs: -Infinity` so the opening write — which puts the trainer on the
  // first segment's gradient — is never swallowed by the interval floor.
  const lastSimWrite = useRef({ gradePct: Number.NaN, atMs: -Infinity });
  const gradePct = position?.gradePct ?? 0;

  useEffect(() => {
    if (ended || !onSimGrade) return;

    const now = Date.now();
    const last = lastSimWrite.current;
    if (gradePct === last.gradePct) return;
    if (now - last.atMs < SIM_WRITE_MIN_INTERVAL_MS) return;

    lastSimWrite.current = { gradePct, atMs: now };
    onSimGrade(gradePct);
  }, [ended, gradePct, onSimGrade]);

  const pause = useCallback(() => dispatch({ type: 'pause' }), []);
  const resume = useCallback(() => dispatch({ type: 'resume' }), []);
  const end = useCallback(() => dispatch({ type: 'end' }), []);

  const [commitStatus, setCommitStatus] = useState<CommitStatus>('pending');
  const [commitError, setCommitError] = useState<string | null>(null);
  const [sampleError, setSampleError] = useState<string | null>(null);
  const [recordDelta, setRecordDelta] = useState<CourseRecordDelta | null>(null);
  const rideId = useRef(
    `course-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
  ).current;

  const committed = useRef(false);

  const commit = useCallback(async () => {
    setCommitStatus('saving');
    setCommitError(null);
    setSampleError(null);

    let result;
    try {
      const recording = recorder.snapshot();
      const built = buildCourseCommit(stateRef.current, {
        rideId,
        courseId: course.id,
        courseName: course.name,
        ftpAtRide: ftp,
        endedAtMs: Date.now(),
        distanceM: recording.distanceM,
      });
      result = built.result;

      await commitRideRecords(built.commit);
      await commitRideOutcome(built.commit);
      setCommitStatus('saved');

      setSampleError(await saveSamplesQuietly(rideId, recording));
    } catch (e) {
      setCommitStatus('error');
      setCommitError(
        e instanceof Error ? e.message : 'Could not save this ride',
      );
      return;
    }

    // Records are supplementary, like samples: by the time this runs the ride
    // is already saved, so a failure here must not report it as lost.
    try {
      setRecordDelta(await commitCourseRecords(rideId, result));
    } catch (e) {
      console.error('Failed to save course records', e);
      setRecordDelta(null);
    }
  }, [course.id, course.name, ftp, rideId, recorder]);

  useEffect(() => {
    if (!ended || committed.current) return;
    committed.current = true;
    commit();
  }, [ended, commit]);

  const retryCommit = useCallback(() => {
    if (commitStatus === 'saving') return;
    commit();
  }, [commit, commitStatus]);

  return {
    state,
    course,
    ftp,
    massKg,
    elapsedSec: state.elapsedSec,
    pausedSec: state.pausedSec,
    avgWatts: courseRideAvgWatts(state),
    maxWatts: Math.round(state.maxWatts),
    matchesBurned: toMatches(state.effort.burnedJ, state.config),
    distanceM: state.distanceM,
    remainingM: position?.remainingM ?? state.totalDistanceM,
    totalDistanceM: state.totalDistanceM,
    elevationGainM: position?.elevationGainM ?? 0,
    speedKph: mpsToKph(state.speedMps),
    gradePct,
    segmentIndex: state.segmentIndex,
    position,
    paused: state.paused,
    ended,
    completed: state.endReason === 'completed',
    commitStatus,
    commitError,
    sampleError,
    recordDelta,
    pause,
    resume,
    end,
    retryCommit,
  };
}

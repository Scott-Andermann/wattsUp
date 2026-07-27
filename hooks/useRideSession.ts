import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';

import { DEFAULT_FTP, DEFAULT_WORKOUT } from '@/game/defaultWorkout';
import { detectEffortSets } from '@/game/effortSets';
import { buildRideCommit } from '@/game/rideCommit';
import {
  resolveTickDt,
  resolveTickWatts,
  type TimestampedSample,
} from '@/game/rideClock';
import {
  defaultRideConfig,
  initRideState,
  rideReducer,
  type EffortSetResult,
  type RideState,
} from '@/game/rideReducer';
import {
  selectCurrentLandmark,
  selectMatchesBurned,
  selectNeedsCrackConfirmation,
  selectRideTotals,
  selectStoryProgressPct,
  type RideTotals,
} from '@/game/selectors';
import { generateStage } from '@/game/storyGenerator';
import type { Landmark, RideInterval } from '@/game/types';
import {
  commitRideOutcome,
  commitRideRecords,
  loadEffortPRs,
} from '@/services/effortRecords';
import { getUserProfile } from '@/services/firestore';
import type { SensorTick } from '@/services/sensors/types';

const TICK_INTERVAL_MS = 1000;

/**
 * Why the rider stopped early. Their stated reason outranks the detector: "I
 * have to go" clears a latch the shortfall detector already set, because
 * soft-pedalling through a conversation is indistinguishable from blowing up.
 */
export type ExitReason = 'cooked' | 'gotta-go';

export type CommitStatus = 'pending' | 'saving' | 'saved' | 'error';

export interface RideSession {
  state: RideState;
  ftp: number;
  landmark: Landmark | null;
  landmarkIndex: number;
  landmarkCount: number;
  /** Seconds into the current landmark, and how many are left in it. */
  landmarkElapsedSec: number;
  landmarkRemainingSec: number;
  landmarkProgressPct: number;
  elapsedSec: number;
  totalDurationSec: number;
  storyProgressPct: number;
  matchesBurned: number;
  totals: RideTotals;
  setResults: EffortSetResult[];
  newPRs: EffortSetResult[];
  paused: boolean;
  ended: boolean;
  cracked: boolean;
  completed: boolean;
  pausedSec: number;
  /** True while the rider still owes an answer on a latch from a ride they finished. */
  needsCrackConfirmation: boolean;
  commitStatus: CommitStatus;
  commitError: string | null;
  pause: () => void;
  resume: () => void;
  end: (reason: ExitReason) => void;
  confirmCrack: (cracked: boolean) => void;
  retryCommit: () => void;
}

/**
 * Runs one workout through the game reducer off the live trainer feed.
 *
 * The trainer is the power source but not the clock: `lastTick` is held in a
 * ref and sampled on a fixed interval, so a silent or dropped link still
 * advances the ride (at zero watts) instead of freezing it mid-interval.
 */
export function useRideSession(
  lastTick: SensorTick | null,
  intervals: RideInterval[] = DEFAULT_WORKOUT,
): RideSession {
  const { data: profile } = useQuery({
    queryKey: ['userProfile'],
    queryFn: getUserProfile,
  });
  const ftp = profile?.ftp && profile.ftp > 0 ? profile.ftp : DEFAULT_FTP;

  const stage = useMemo(() => generateStage(intervals, ftp), [intervals, ftp]);

  const [state, dispatch] = useReducer(
    rideReducer,
    null,
    // PRs land asynchronously below; starting from {} only means the first
    // effort set cannot be flagged as a PR before Firestore answers.
    () => initRideState(stage, defaultRideConfig(ftp), {}),
  );

  const { data: loadedPRs } = useQuery({
    queryKey: ['effortPRs', stage.workoutSignature],
    queryFn: () =>
      loadEffortPRs(detectEffortSets(stage.landmarks).map((set) => set.patternKey)),
  });

  // Records arrive after the ride is already rolling; swapping the baseline in
  // beats re-initialising and throwing away everything accumulated so far.
  useEffect(() => {
    if (loadedPRs) dispatch({ type: 'loadPRs', prs: loadedPRs });
  }, [loadedPRs]);

  const sampleRef = useRef<TimestampedSample | null>(null);
  useEffect(() => {
    if (!lastTick) return;
    sampleRef.current = { watts: lastTick.watts, atMs: Date.now() };
  }, [lastTick]);

  const ended = state.status === 'ended';

  useEffect(() => {
    if (ended) return;

    let lastTickMs = Date.now();
    const timer = setInterval(() => {
      const now = Date.now();
      const dt = resolveTickDt(lastTickMs, now);
      lastTickMs = now;
      if (dt <= 0) return;

      dispatch({
        type: 'tick',
        watts: resolveTickWatts(sampleRef.current, now),
        // The reducer's tick carries hr for future use; nothing consumes it yet
        // and no FTMS trainer in this app reports it.
        hr: 0,
        dt,
      });
    }, TICK_INTERVAL_MS);

    return () => clearInterval(timer);
  }, [ended]);

  const pause = useCallback(() => dispatch({ type: 'pause' }), []);
  const resume = useCallback(() => dispatch({ type: 'resume' }), []);
  const end = useCallback(
    (reason: ExitReason) =>
      dispatch({
        type: 'end',
        reason: reason === 'cooked' ? 'cracked' : 'abandoned',
      }),
    [],
  );

  // A latch the rider has answered stops being a question, even when they
  // agreed with it and `cracked` stayed true.
  const [crackAnswered, setCrackAnswered] = useState(false);
  const confirmCrack = useCallback((cracked: boolean) => {
    dispatch({ type: 'reclassify', cracked });
    setCrackAnswered(true);
  }, []);
  const needsCrackConfirmation =
    selectNeedsCrackConfirmation(state) && !crackAnswered;

  const [commitStatus, setCommitStatus] = useState<CommitStatus>('pending');
  const [commitError, setCommitError] = useState<string | null>(null);
  const rideId = useRef(
    `ride-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
  ).current;

  // Written once the label is final: persistence runs *after* any
  // reclassification, so the corrected outcome is what reaches the capacity
  // model. `stateRef` keeps the effect off `state`, which changes every tick.
  const stateRef = useRef(state);
  stateRef.current = state;
  const committed = useRef(false);

  const commit = useCallback(async () => {
    setCommitStatus('saving');
    setCommitError(null);
    const payload = buildRideCommit(stateRef.current, {
      rideId,
      ftpAtRide: ftp,
      endedAtMs: Date.now(),
    });

    try {
      await commitRideRecords(payload);
      await commitRideOutcome(payload);
      setCommitStatus('saved');
    } catch (e) {
      setCommitStatus('error');
      setCommitError(e instanceof Error ? e.message : 'Could not save this ride');
    }
  }, [ftp, rideId]);

  useEffect(() => {
    if (!ended || needsCrackConfirmation || committed.current) return;
    committed.current = true;
    commit();
  }, [ended, needsCrackConfirmation, commit]);

  const retryCommit = useCallback(() => {
    if (commitStatus === 'saving') return;
    commit();
  }, [commit, commitStatus]);

  const landmark = selectCurrentLandmark(state);
  const landmarkRemainingSec = landmark
    ? Math.max(landmark.durationSec - state.landmarkProgressSec, 0)
    : 0;

  return {
    state,
    ftp,
    landmark,
    landmarkIndex: state.currentLandmarkIndex,
    landmarkCount: stage.landmarks.length,
    landmarkElapsedSec: state.landmarkProgressSec,
    landmarkRemainingSec,
    landmarkProgressPct: landmark
      ? Math.min((state.landmarkProgressSec / landmark.durationSec) * 100, 100)
      : 100,
    elapsedSec: state.elapsedSec,
    totalDurationSec: stage.totalDurationSec,
    storyProgressPct: selectStoryProgressPct(state),
    matchesBurned: selectMatchesBurned(state),
    totals: selectRideTotals(state),
    setResults: state.setResults,
    newPRs: state.setResults.filter((result) => result.isNewPR),
    paused: state.paused,
    ended,
    cracked: state.cracked,
    completed: state.endReason === 'completed',
    pausedSec: state.pausedSec,
    needsCrackConfirmation,
    commitStatus,
    commitError,
    pause,
    resume,
    end,
    confirmCrack,
    retryCommit,
  };
}

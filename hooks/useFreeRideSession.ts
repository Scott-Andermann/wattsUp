import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';

import { DEFAULT_FTP } from '@/game/defaultWorkout';
import { defaultBudgetConfig, toMatches } from '@/game/effortBudget';
import { buildFreeRideCommit } from '@/game/freeRideCommit';
import {
  freeRideAvgWatts,
  freeRideReducer,
  initFreeRideState,
  type FreeRideState,
} from '@/game/freeRideReducer';
import { createRideRecorder, type RideRecorder } from '@/game/rideRecorder';
import { useRideClock } from '@/hooks/useRideClock';
import type { CommitStatus } from '@/hooks/useRideSession';
import { commitRideOutcome, commitRideRecords } from '@/services/effortRecords';
import { getUserProfile } from '@/services/firestore';
import { saveRideSamples } from '@/services/rideSamples';
import type { SensorTick } from '@/services/sensors/types';

export interface FreeRideSession {
  state: FreeRideState;
  ftp: number;
  elapsedSec: number;
  pausedSec: number;
  avgWatts: number;
  maxWatts: number;
  matchesBurned: number;
  paused: boolean;
  ended: boolean;
  commitStatus: CommitStatus;
  commitError: string | null;
  /** Set when the ride saved but its recording did not. Never blocks the ride. */
  sampleError: string | null;
  pause: () => void;
  resume: () => void;
  /**
   * Takes no reason, unlike `useRideSession.end`. That answer only exists to
   * set or clear a crack latch, and a free ride has none.
   */
  end: () => void;
  retryCommit: () => void;
}

/**
 * Runs an unstructured ride off the live trainer feed. Same clock and same
 * effort budget as a workout ride; none of the plan.
 */
export function useFreeRideSession(
  lastTick: SensorTick | null,
): FreeRideSession {
  const { data: profile } = useQuery({
    queryKey: ['userProfile'],
    queryFn: getUserProfile,
  });
  const liveFtp = profile?.ftp && profile.ftp > 0 ? profile.ftp : DEFAULT_FTP;

  // Frozen at first render, as the workout path freezes its own config: a late
  // profile fetch must not re-scale a burn total that is already accumulating.
  // Held in a ref (not just the reducer's lazy initializer) so the same
  // frozen number can also be what we report as `ftp` and pass as
  // `ftpAtRide` — one seed, three consumers, matching `useRideSession`'s own
  // "where it freezes, it reports what it froze" rule.
  const seedFtpRef = useRef<number | null>(null);
  if (seedFtpRef.current === null) {
    seedFtpRef.current = liveFtp;
  }
  const ftp = seedFtpRef.current;

  const [state, dispatch] = useReducer(freeRideReducer, null, () =>
    initFreeRideState(defaultBudgetConfig(ftp)),
  );

  const ended = state.status === 'ended';

  // `stateRef` keeps the commit effect off `state`, which changes every tick,
  // and lets the tick callback below read `paused` without re-subscribing.
  const stateRef = useRef(state);
  stateRef.current = state;

  // Lazy rather than useRef(createRideRecorder(Date.now())).current — that form
  // builds and discards a recorder on every render.
  const recorderRef = useRef<RideRecorder | null>(null);
  if (recorderRef.current === null) {
    recorderRef.current = createRideRecorder(Date.now());
  }
  const recorder = recorderRef.current;

  useRideClock(lastTick, !ended, (tick, dt) => {
    dispatch({ type: 'tick', watts: tick.watts, dt });
    // The reducer credits paused time to pausedSec and never advances
    // elapsedSec; skipping the record here keeps the two in step.
    if (!stateRef.current.paused) recorder.record(tick, dt, Date.now());
  });

  const pause = useCallback(() => dispatch({ type: 'pause' }), []);
  const resume = useCallback(() => dispatch({ type: 'resume' }), []);
  const end = useCallback(() => dispatch({ type: 'end' }), []);

  const [commitStatus, setCommitStatus] = useState<CommitStatus>('pending');
  const [commitError, setCommitError] = useState<string | null>(null);
  const [sampleError, setSampleError] = useState<string | null>(null);
  const rideId = useRef(
    `free-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
  ).current;

  const committed = useRef(false);

  const commit = useCallback(async () => {
    setCommitStatus('saving');
    setCommitError(null);

    try {
      const recording = recorder.snapshot();
      const payload = buildFreeRideCommit(stateRef.current, {
        rideId,
        ftpAtRide: ftp,
        endedAtMs: Date.now(),
        distanceM: recording.distanceM,
      });
      await commitRideRecords(payload);
      await commitRideOutcome(payload);
      setCommitStatus('saved');

      // Samples are supplementary and deliberately last: the outcome is already
      // safe, so a failure here must not report the ride as lost. Doc ids are
      // fixed and the writes are sets, so retryCommit recovers it. Skipped
      // entirely for a zero-tick ride: there is nothing to write.
      if (recording.samples.length > 0) {
        try {
          await saveRideSamples(rideId, recording);
          setSampleError(null);
        } catch (e) {
          console.error('Failed to save ride samples', e);
          setSampleError(
            e instanceof Error ? e.message : 'Could not save this ride data',
          );
        }
      }
    } catch (e) {
      setCommitStatus('error');
      setCommitError(e instanceof Error ? e.message : 'Could not save this ride');
    }
  }, [ftp, rideId, recorder]);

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
    ftp,
    elapsedSec: state.elapsedSec,
    pausedSec: state.pausedSec,
    avgWatts: freeRideAvgWatts(state),
    maxWatts: Math.round(state.maxWatts),
    matchesBurned: toMatches(state.effort.burnedJ, state.config),
    paused: state.paused,
    ended,
    commitStatus,
    commitError,
    sampleError,
    pause,
    resume,
    end,
    retryCommit,
  };
}

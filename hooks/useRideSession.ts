import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { DEFAULT_FTP, DEFAULT_WORKOUT } from '@/game/defaultWorkout';
import { detectEffortSets } from '@/game/effortSets';
import {
  buildFtpRampStage,
  computeFtpFromRide,
  type FtpRampResult,
} from '@/game/ftpRamp';
import { buildRideCommit } from '@/game/rideCommit';
import {
  defaultRideConfig,
  initRideState,
  rideReducer,
  type EffortSetResult,
  type RideState,
} from '@/game/rideReducer';
import { createRideRecorder, type RideRecorder } from '@/game/rideRecorder';
import {
  selectCurrentLandmark,
  selectMatchesBurned,
  selectNeedsCrackConfirmation,
  selectRideTotals,
  selectStoryProgressPct,
  type RideTotals,
} from '@/game/selectors';
import { generateStage } from '@/game/storyGenerator';
import { embellishStage } from '@/game/storyEmbellish';
import { stubFlavorProvider } from '@/game/stubFlavorProvider';
import type { Landmark, RideInterval } from '@/game/types';
import { useRideClock } from '@/hooks/useRideClock';
import {
  commitRideOutcome,
  commitRideRecords,
  loadEffortPRs,
} from '@/services/effortRecords';
import { getUserProfile } from '@/services/firestore';
import { saveFtpResult } from '@/services/ftp';
import { saveRideSamples } from '@/services/rideSamples';
import type { SensorTick } from '@/services/sensors/types';

/**
 * Why the rider stopped early. Their stated reason outranks the detector: "I
 * have to go" clears a latch the shortfall detector already set, because
 * soft-pedalling through a conversation is indistinguishable from blowing up.
 */
export type ExitReason = 'cooked' | 'gotta-go';

export type CommitStatus = 'pending' | 'saving' | 'saved' | 'error';

export type RideMode = 'standard' | 'ftpRamp';

export type RideSessionOptions = {
  mode?: RideMode;
};

export interface RideSession {
  state: RideState;
  mode: RideMode;
  ftp: number;
  /** Prior profile FTP when the ramp started (for summary delta). */
  previousFtp: number | null;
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
  /** Set after an ftpRamp ride ends — null until then or when no valid result. */
  ftpResult: FtpRampResult | null;
  paused: boolean;
  ended: boolean;
  cracked: boolean;
  completed: boolean;
  pausedSec: number;
  /** True while the rider still owes an answer on a latch from a ride they finished. */
  needsCrackConfirmation: boolean;
  commitStatus: CommitStatus;
  commitError: string | null;
  /** Set when the ride saved but its recording did not. Never blocks the ride. */
  sampleError: string | null;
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
  options: RideSessionOptions = {},
): RideSession {
  const mode: RideMode = options.mode ?? 'standard';
  const isFtpRamp = mode === 'ftpRamp';
  const queryClient = useQueryClient();

  const { data: profile } = useQuery({
    queryKey: ['userProfile'],
    queryFn: getUserProfile,
  });
  const profileFtp =
    profile?.ftp && profile.ftp > 0 ? profile.ftp : null;
  const ftp = profileFtp ?? DEFAULT_FTP;

  // Freeze the seed used for ramp construction so a late profile fetch cannot
  // rebuild the stage under a ride that is already rolling.
  const seedFtpRef = useRef<number | null>(null);
  if (isFtpRamp && seedFtpRef.current === null) {
    seedFtpRef.current = ftp;
  }
  const seedFtp = isFtpRamp ? (seedFtpRef.current ?? ftp) : ftp;
  const previousFtpRef = useRef<number | null>(null);
  if (isFtpRamp && previousFtpRef.current === null) {
    previousFtpRef.current = profileFtp;
  }

  const stage = useMemo(
    () =>
      isFtpRamp ? buildFtpRampStage(seedFtp) : generateStage(intervals, ftp),
    [isFtpRamp, intervals, ftp, seedFtp],
  );

  const [state, dispatch] = useReducer(
    rideReducer,
    null,
    // PRs land asynchronously below; starting from {} only means the first
    // effort set cannot be flagged as a PR before Firestore answers.
    () => initRideState(stage, defaultRideConfig(seedFtp), {}),
  );

  const { data: loadedPRs } = useQuery({
    queryKey: ['effortPRs', stage.workoutSignature],
    queryFn: () =>
      loadEffortPRs(detectEffortSets(stage.landmarks).map((set) => set.patternKey)),
    enabled: !isFtpRamp,
  });

  // Records arrive after the ride is already rolling; swapping the baseline in
  // beats re-initialising and throwing away everything accumulated so far.
  useEffect(() => {
    if (loadedPRs) dispatch({ type: 'loadPRs', prs: loadedPRs });
  }, [loadedPRs]);

  // Story flavor is optional and never blocks the ride. Skip FTP ramp (protocol,
  // not a story). Ignore stale results if the signature changes or we unmount.
  useEffect(() => {
    if (isFtpRamp) return;

    let cancelled = false;
    const signature = stage.workoutSignature;

    void embellishStage(stage, stubFlavorProvider).then((embellished) => {
      if (cancelled) return;
      if (embellished.workoutSignature !== signature) return;

      const flavors = embellished.landmarks.map((landmark) => landmark.flavor);
      if (flavors.some((flavor) => typeof flavor !== 'string')) return;

      dispatch({ type: 'applyFlavors', flavors: flavors as string[] });
    });

    return () => {
      cancelled = true;
    };
  }, [isFtpRamp, stage]);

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
    // hr rides along for the recorder's benefit; the reducer still ignores it,
    // and no FTMS trainer in this app reports it today.
    dispatch({ type: 'tick', watts: tick.watts, hr: tick.hr ?? 0, dt });
    // The reducer credits paused time to pausedSec and never advances
    // elapsedSec; skipping the record here keeps the two in step.
    if (!stateRef.current.paused) recorder.record(tick, dt, Date.now());
  });

  // Ramp failure: the crack latch means the test is over — end immediately.
  useEffect(() => {
    if (!isFtpRamp || ended || !state.cracked) return;
    dispatch({ type: 'end', reason: 'cracked' });
  }, [isFtpRamp, ended, state.cracked]);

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
    !isFtpRamp &&
    selectNeedsCrackConfirmation(state) &&
    !crackAnswered;

  const [commitStatus, setCommitStatus] = useState<CommitStatus>('pending');
  const [commitError, setCommitError] = useState<string | null>(null);
  const [sampleError, setSampleError] = useState<string | null>(null);
  const [ftpResult, setFtpResult] = useState<FtpRampResult | null>(null);
  const rideId = useRef(
    `ride-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
  ).current;

  // Written once the label is final: persistence runs *after* any
  // reclassification, so the corrected outcome is what reaches the capacity
  // model.
  const committed = useRef(false);

  const commit = useCallback(async () => {
    setCommitStatus('saving');
    setCommitError(null);
    const current = stateRef.current;

    try {
      if (isFtpRamp) {
        const result = computeFtpFromRide(current);
        setFtpResult(result);
        if (result.ftp != null) {
          await saveFtpResult(result.ftp);
          await queryClient.invalidateQueries({ queryKey: ['userProfile'] });
        }
        setCommitStatus('saved');
        return;
      }

      const recording = recorder.snapshot();
      const payload = buildRideCommit(current, {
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
  }, [ftp, rideId, isFtpRamp, queryClient, recorder]);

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
    mode,
    ftp: isFtpRamp ? seedFtp : ftp,
    previousFtp: previousFtpRef.current,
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
    ftpResult,
    paused: state.paused,
    ended,
    cracked: state.cracked,
    completed: state.endReason === 'completed',
    pausedSec: state.pausedSec,
    needsCrackConfirmation,
    commitStatus,
    commitError,
    sampleError,
    pause,
    resume,
    end,
    confirmCrack,
    retryCommit,
  };
}

import { useCallback, useEffect, useReducer, useRef, useState } from 'react';

import { gradeSpikePct, nextCornerEntry } from '@/game/cornering';
import { advanceVirtualSpeed, mpsToKph } from '@/game/coursePhysics';
import {
  draftGradeOffsetMps,
  draftShelter,
  gapToRiderAheadM,
} from '@/game/drafting';
import { toMatches } from '@/game/effortBudget';
import type { RaceDifficulty } from '@/game/raceFormat';
import { initRaceState, raceGeometry, raceReducer } from '@/game/raceReducer';
import { BASELINE_SKILLS } from '@/game/racingSkills';
import { useRideClock } from '@/hooks/useRideClock';
import { saveSamplesQuietly, useRideRecorder } from '@/hooks/useRideRecorder';
import type { CommitStatus } from '@/hooks/useRideSession';
import { commitRideOutcome, commitRideRecords } from '@/services/effortRecords';
import type { Trainer } from '@/services/types';
import { gradeAtDistance } from '@/tracks/geometry';
import type { RaceRideState, RideCommit, SensorTick } from '@/utilities/types';

export interface RaceSessionResult {
  state: RaceRideState;
  /** The ride clock: active seconds and paused seconds, kept in lockstep. */
  elapsedSec: number;
  pausedSec: number;
  avgWatts: number;
  maxWatts: number;
  matchesBurned: number;
  /** The player's position on the current lap. */
  distanceM: number;
  lap: number;
  speedKph: number;
  /** Terrain grade under the player, for the HUD and the map. */
  gradePct: number;
  paused: boolean;
  ended: boolean;
  completed: boolean;
  commitStatus: CommitStatus;
  commitError: string | null;
  /** Set when the ride saved but its recording did not. Never blocks the ride. */
  sampleError: string | null;
  pause: () => void;
  resume: () => void;
  endRide: () => void;
  retryCommit: () => void;
}

/**
 * The three components a race tick sends the trainer. Terrain comes from the
 * track, the brake spike from the next corner's braking zone, and the draft
 * offset from the gap to the nearest rider ahead. The trainer combines them;
 * the hook only computes the parts.
 */
interface RaceGradeComponents {
  terrainGradePct: number;
  brakeSpikePct: number;
  draftOffsetPct: number;
}

function raceGradeFor(state: RaceRideState): RaceGradeComponents {
  const distanceM = state.riderDistancesM[state.playerIndex];
  const corner = nextCornerEntry(raceGeometry, distanceM);
  return {
    terrainGradePct: gradeAtDistance(raceGeometry, distanceM),
    brakeSpikePct: corner
      ? gradeSpikePct(distanceM, corner, BASELINE_SKILLS.braking)
      : 0,
    draftOffsetPct: draftGradeOffsetMps(
      state.speedMps,
      draftShelter(
        gapToRiderAheadM(
          state.riderDistancesM,
          state.riderLaps,
          state.playerIndex,
          raceGeometry.lapDistanceM,
        ),
        BASELINE_SKILLS.drafting,
      ),
    ),
  };
}

/**
 * Flatten a finished race into the payload the persistence layer writes.
 *
 * Temporary stand-in for `game/raceCommit.ts` (plan Task 13), which will add
 * the race-specific `RaceResult` and ride ordering. A race has no intervals,
 * so like a course ride it stores no records, never cracks, and must not feed
 * the capacity model.
 */
function buildRaceCommit(
  state: RaceRideState,
  options: {
    rideId: string;
    ftpAtRide: number;
    endedAtMs: number;
    distanceM: number;
  },
): RideCommit {
  const endReason = state.endReason ?? 'abandoned';
  return {
    rideId: options.rideId,
    workoutSignature: `race:${state.seed}`,
    workoutName: 'Race',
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
    endReason,
    records: [],
    countsAsCompletedRide: endReason === 'completed',
    freeRide: true,
  };
}

/**
 * Runs one race through the reducer off the live trainer feed. Same clock and
 * same commit seam as the other ride modes; what is added is the trainer
 * write — every tick publishes the composite terrain + brake + draft grade, so
 * the corner and the draft are felt through the legs, not just shown on screen.
 */
export function useRaceSession(
  lastTick: SensorTick | null,
  seed: number,
  difficulty: RaceDifficulty,
  playerFtp: number,
  massKg: number,
  trainer: Trainer | null,
): RaceSessionResult {
  const [state, dispatch] = useReducer(raceReducer, null, () =>
    initRaceState(seed, difficulty, playerFtp, massKg),
  );

  const ended = state.status === 'ended';

  // `stateRef` keeps the commit effect off `state`, which changes every tick,
  // and lets the tick callback below read the live position without
  // re-subscribing.
  const stateRef = useRef(state);
  stateRef.current = state;

  const recorder = useRideRecorder();

  // A race is simulated resistance from the first pedal stroke: release any
  // ERG hold left over from an earlier workout ride so it cannot fight the
  // grade. Same fire-and-forget shape as the course ride screen's releaseErg.
  useEffect(() => {
    if (!trainer) return;
    void trainer.setErgEnabled(false).catch(() => {});
  }, [trainer]);

  useRideClock(lastTick, !ended, (tick, dt) => {
    const current = stateRef.current;
    dispatch({ type: 'tick', watts: tick.watts, dt });

    if (current.paused || current.status === 'ended') return;

    // Recompute the step the reducer is about to take. Both run the same pure
    // function over the same inputs, so the recorded speed is identical to the
    // reducer's — and the recording's distance therefore tracks the player.
    const speedMps = advanceVirtualSpeed({
      watts: tick.watts,
      gradePct: gradeAtDistance(
        raceGeometry,
        current.riderDistancesM[current.playerIndex],
      ),
      massKg: current.massKg,
      speedMps: current.speedMps,
      dt,
    });
    recorder.record({ ...tick, speedKph: mpsToKph(speedMps) }, dt, Date.now());

    if (!trainer) return;
    const grade = raceGradeFor(current);
    // Fire-and-forget: the reconciler rejects a superseded snapshot, and a
    // dropped link rejects every write until it reconnects — neither may stop
    // the ride clock. A reconnect converges to whatever the ride wants now.
    void trainer
      .setRaceSim(grade.terrainGradePct, grade.brakeSpikePct, grade.draftOffsetPct)
      .catch(() => {});
  });

  const pause = useCallback(() => dispatch({ type: 'pause' }), []);
  const resume = useCallback(() => dispatch({ type: 'resume' }), []);
  const endRide = useCallback(() => dispatch({ type: 'end' }), []);

  const [commitStatus, setCommitStatus] = useState<CommitStatus>('pending');
  const [commitError, setCommitError] = useState<string | null>(null);
  const [sampleError, setSampleError] = useState<string | null>(null);
  const rideId = useRef(
    `race-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
  ).current;

  const committed = useRef(false);

  const commit = useCallback(async () => {
    setCommitStatus('saving');
    setCommitError(null);
    setSampleError(null);

    try {
      const recording = recorder.snapshot();
      const commitPayload = buildRaceCommit(stateRef.current, {
        rideId,
        ftpAtRide: playerFtp,
        endedAtMs: Date.now(),
        distanceM: recording.distanceM,
      });
      await commitRideRecords(commitPayload);
      await commitRideOutcome(commitPayload);
      setCommitStatus('saved');

      setSampleError(await saveSamplesQuietly(rideId, recording));
    } catch (e) {
      setCommitStatus('error');
      setCommitError(e instanceof Error ? e.message : 'Could not save this ride');
    }
  }, [playerFtp, rideId, recorder]);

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
    elapsedSec: state.elapsedSec,
    pausedSec: state.pausedSec,
    avgWatts: state.elapsedSec > 0 ? state.wattSum / state.elapsedSec : 0,
    maxWatts: Math.round(state.maxWatts),
    matchesBurned: toMatches(state.effort.burnedJ, state.config),
    distanceM: state.riderDistancesM[state.playerIndex],
    lap: state.lap,
    speedKph: mpsToKph(state.speedMps),
    gradePct: gradeAtDistance(
      raceGeometry,
      state.riderDistancesM[state.playerIndex],
    ),
    paused: state.paused,
    ended,
    completed: state.endReason === 'completed',
    commitStatus,
    commitError,
    sampleError,
    pause,
    resume,
    endRide,
    retryCommit,
  };
}

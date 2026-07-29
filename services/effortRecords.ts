import firestore from '@react-native-firebase/firestore';

import type { RideOutcome } from '@/game/capacity';
import type { CourseResult } from '@/game/courseCommit';
import type { RideCommit } from '@/game/rideCommit';
import { userDoc } from '@/services/userDoc';

export interface EffortRecord {
  patternKey: string;
  bestAvgWatts: number;
  achievedAt?: any;
  rideId: string;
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
  /** Present only on a course ride. */
  courseResult?: CourseResult;
};

const MS_PER_DAY = 86_400_000;

/**
 * Load the rider's current bests for the effort structures this workout contains,
 * so the reducer can flag a new record live rather than only after the ride.
 */
export const loadEffortPRs = async (
  patternKeys: string[]
): Promise<Record<string, number>> => {
  if (patternKeys.length === 0) return {};

  const records = userDoc().collection('effortRecords');
  const snapshots = await Promise.all(
    patternKeys.map((key) => records.doc(key).get())
  );

  const result: Record<string, number> = {};
  snapshots.forEach((snapshot, index) => {
    if (!snapshot.exists()) return;
    const data = snapshot.data() as EffortRecord | undefined;
    if (data?.bestAvgWatts !== undefined) {
      result[patternKeys[index]] = data.bestAvgWatts;
    }
  });
  return result;
};

/**
 * Write any effort-structure records this ride improved on, and bump the profile
 * ride counter. Abandoned rides record their results but do not count as a
 * completed workout.
 */
export const commitRideRecords = async (commit: RideCommit): Promise<void> => {
  const doc = userDoc();
  const records = doc.collection('effortRecords');

  for (const record of commit.records) {
    const snapshot = await records.doc(record.patternKey).get();
    const existing = snapshot.exists()
      ? (snapshot.data() as EffortRecord | undefined)?.bestAvgWatts
      : undefined;

    if (existing !== undefined && existing >= record.bestAvgWatts) continue;

    await records.doc(record.patternKey).set(
      {
        patternKey: record.patternKey,
        bestAvgWatts: record.bestAvgWatts,
        rideId: commit.rideId,
        achievedAt: firestore.FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }

  if (commit.countsAsCompletedRide) {
    await doc.set(
      { rides: firestore.FieldValue.increment(1) },
      { merge: true }
    );
  }
};

/**
 * Record the ride's outcome for the capacity model. Abandoned rides are stored
 * too — they carry a valid survived-burn lower bound.
 */
export const commitRideOutcome = async (commit: RideCommit): Promise<void> => {
  const payload: StoredRideOutcome = {
    rideId: commit.rideId,
    workoutSignature: commit.workoutSignature,
    workoutName: commit.workoutName,
    endedAtMs: commit.endedAtMs,
    ftpAtRide: commit.ftpAtRide,
    totalBurnJ: commit.totalBurnJ,
    peakBurnJ: commit.peakBurnJ,
    cracked: commit.cracked,
    burnAtCrackJ: commit.burnAtCrackJ,
    crackAtElapsedSec: commit.crackAtElapsedSec,
    pausedSec: commit.pausedSec,
    elapsedSec: commit.elapsedSec,
    distanceM: commit.distanceM,
    endReason: commit.endReason,
    freeRide: commit.freeRide,
  };

  if (commit.courseResult) {
    payload.courseResult = commit.courseResult;
  }

  await userDoc()
    .collection('rideOutcomes')
    .doc(commit.rideId)
    .set(payload, { merge: true });
};

export const loadRecentOutcomes = async (
  windowDays: number,
  nowMs: number
): Promise<RideOutcome[]> => {
  const cutoff = nowMs - windowDays * MS_PER_DAY;
  const snapshot = await userDoc()
    .collection('rideOutcomes')
    .where('endedAtMs', '>=', cutoff)
    .get();

  return snapshot.docs.map((doc) => doc.data() as StoredRideOutcome);
};

export const loadRideOutcomes = async (): Promise<StoredRideOutcome[]> => {
  const snapshot = await userDoc()
    .collection('rideOutcomes')
    .orderBy('endedAtMs', 'desc')
    .get();
  return snapshot.docs.map((doc) => doc.data() as StoredRideOutcome);
};

export const loadRideOutcome = async (
  rideId: string
): Promise<StoredRideOutcome | null> => {
  const snapshot = await userDoc().collection('rideOutcomes').doc(rideId).get();
  if (!snapshot.exists()) return null;
  return snapshot.data() as StoredRideOutcome;
};

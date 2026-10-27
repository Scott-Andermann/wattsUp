import firestore from '@react-native-firebase/firestore';

import { userDoc } from '@/services/userDoc';
import type {
  CourseRecordDelta,
  CourseResult,
  RideCommit,
  RideOutcome,
  StoredRideOutcome,
} from '@/utilities/types';

export interface EffortRecord {
  patternKey: string;
  bestAvgWatts: number;
  achievedAt?: any;
  rideId: string;
}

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
    records: commit.records,
  };

  if (commit.courseResult) {
    payload.courseResult = commit.courseResult;
  }

  if (commit.raceResult) {
    payload.raceResult = commit.raceResult;
  }

  if (commit.runResult) {
    payload.runResult = commit.runResult;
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

/**
 * Attach the course records this ride set to its outcome document.
 *
 * A second write rather than a field on the payload: the delta only exists
 * once `commitCourseRecords` has folded the ride into the course's record
 * document, which happens after the outcome is already saved.
 */
export const saveCourseRecordDelta = async (
  rideId: string,
  delta: CourseRecordDelta,
): Promise<void> => {
  await userDoc()
    .collection('rideOutcomes')
    .doc(rideId)
    .set({ courseRecord: delta }, { merge: true });
};

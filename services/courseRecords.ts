import firestore from '@react-native-firebase/firestore';

import { courseRecordCandidates } from '@/game/courseCommit';
import { userDoc } from '@/services/userDoc';
import type { CourseResult } from '@/utilities/types';

/**
 * One document per course. Segment bests live inside it rather than as their
 * own documents so a ride costs one read and one write regardless of how many
 * segments the course has.
 */
export interface CourseRecord {
  courseId: string;
  bestFinishTimeSec: number;
  /** Keyed by authored segment id — a record is independent of lap. */
  bestSegmentSec: Record<string, number>;
  /** The ride that set the finish-time record. */
  rideId: string;
  achievedAt?: any;
}

/** What the summary screen badges. */
export interface CourseRecordDelta {
  finishTimeIsPR: boolean;
  previousFinishTimeSec: number | null;
  /** Authored segment ids this ride improved on. */
  segmentPRs: string[];
}

const EMPTY_DELTA: CourseRecordDelta = {
  finishTimeIsPR: false,
  previousFinishTimeSec: null,
  segmentPRs: [],
};

export const loadCourseRecord = async (
  courseId: string,
): Promise<CourseRecord | null> => {
  const snapshot = await userDoc()
    .collection('courseRecords')
    .doc(courseId)
    .get();

  if (!snapshot.exists()) return null;
  return snapshot.data() as CourseRecord;
};

/**
 * Fold this ride's candidates into the course's record document.
 *
 * A DNF writes nothing: `courseRecordCandidates` returns an empty set for one,
 * and there is no point touching the document to store the same numbers back.
 */
export const commitCourseRecords = async (
  rideId: string,
  result: CourseResult,
): Promise<CourseRecordDelta> => {
  const candidates = courseRecordCandidates(result);
  if (candidates.finishTimeSec === null) return EMPTY_DELTA;

  const existing = await loadCourseRecord(result.courseId);

  const previousFinishTimeSec = existing?.bestFinishTimeSec ?? null;
  const finishTimeIsPR =
    previousFinishTimeSec === null ||
    candidates.finishTimeSec < previousFinishTimeSec;

  const bestSegmentSec: Record<string, number> = {
    ...(existing?.bestSegmentSec ?? {}),
  };
  const segmentPRs: string[] = [];

  for (const [segmentId, elapsedSec] of Object.entries(
    candidates.bestSegmentSec,
  )) {
    const previous = bestSegmentSec[segmentId];
    if (previous === undefined || elapsedSec < previous) {
      bestSegmentSec[segmentId] = elapsedSec;
      segmentPRs.push(segmentId);
    }
  }

  await userDoc()
    .collection('courseRecords')
    .doc(result.courseId)
    .set(
      {
        courseId: result.courseId,
        bestFinishTimeSec: finishTimeIsPR
          ? candidates.finishTimeSec
          : previousFinishTimeSec,
        bestSegmentSec,
        // Only advance the attributed ride when the finish time itself moved.
        rideId: finishTimeIsPR ? rideId : (existing?.rideId ?? rideId),
        achievedAt: firestore.FieldValue.serverTimestamp(),
      },
      { merge: true },
    );

  return { finishTimeIsPR, previousFinishTimeSec, segmentPRs };
};

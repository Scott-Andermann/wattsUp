import type { CourseResult } from '@/game/courseCommit';

jest.mock('@react-native-firebase/firestore', () => {
  const state = {
    serverTimestamp: { __type: 'serverTimestamp' } as any,
    docSnapshots: new Map<string, any>(),
    setCalls: [] as { path: string; data: any; options: any }[],
  };

  const makeDoc = (path: string): any => ({
    get: jest.fn(async () => ({
      exists: () => state.docSnapshots.has(path),
      data: () => state.docSnapshots.get(path),
    })),
    set: jest.fn(async (data: any, options: any) => {
      state.setCalls.push({ path, data, options });
      state.docSnapshots.set(path, {
        ...(state.docSnapshots.get(path) ?? {}),
        ...data,
      });
    }),
    collection: jest.fn((name: string) => makeCollection(`${path}/${name}`)),
  });

  const makeCollection = (path: string): any => ({
    doc: jest.fn((id: string) => makeDoc(`${path}/${id}`)),
  });

  const mockFirestoreFn: any = jest.fn(() => ({
    collection: jest.fn((name: string) => makeCollection(name)),
  }));
  mockFirestoreFn.FieldValue = {
    serverTimestamp: jest.fn(() => state.serverTimestamp),
  };
  mockFirestoreFn.__state = state;

  return { __esModule: true, default: mockFirestoreFn };
});

jest.mock('@react-native-firebase/auth', () => ({
  getAuth: jest.fn(() => ({ currentUser: { uid: 'user-1' } })),
}));

import mockFirestoreDefault from '@react-native-firebase/firestore';

import { commitCourseRecords, loadCourseRecord } from '@/services/courseRecords';

const state: any = (mockFirestoreDefault as any).__state;
const docSnapshots: Map<string, any> = state.docSnapshots;
const setCalls: { path: string; data: any; options: any }[] = state.setCalls;

const RECORD_PATH = 'users/user-1/courseRecords/course:the-crit';

const finished: CourseResult = {
  courseId: 'course:the-crit',
  completed: true,
  finishTimeSec: 1800,
  elevationGainM: 180,
  splits: [
    { segmentId: 's1', lap: 0, name: 'The pitch', elapsedSec: 44, avgWatts: 320 },
    { segmentId: 's1', lap: 1, name: 'The pitch', elapsedSec: 40, avgWatts: 340 },
    { segmentId: 's0', lap: 0, name: 'Straight', elapsedSec: 70, avgWatts: 240 },
  ],
};

beforeEach(() => {
  docSnapshots.clear();
  setCalls.length = 0;
  jest.clearAllMocks();
});

describe('loadCourseRecord', () => {
  it('returns null when the course has never been ridden', async () => {
    expect(await loadCourseRecord('course:the-crit')).toBeNull();
  });

  it('reads back a stored record', async () => {
    docSnapshots.set(RECORD_PATH, {
      courseId: 'course:the-crit',
      bestFinishTimeSec: 1900,
      bestSegmentSec: { s1: 42 },
      rideId: 'course-old',
    });

    expect(await loadCourseRecord('course:the-crit')).toMatchObject({
      bestFinishTimeSec: 1900,
    });
  });
});

describe('commitCourseRecords', () => {
  it('writes a first attempt as the record', async () => {
    const delta = await commitCourseRecords('course-1', finished);

    expect(delta.finishTimeIsPR).toBe(true);
    expect(delta.previousFinishTimeSec).toBeNull();
    expect(setCalls[0].path).toBe(RECORD_PATH);
    expect(setCalls[0].data).toMatchObject({
      courseId: 'course:the-crit',
      bestFinishTimeSec: 1800,
      rideId: 'course-1',
    });
  });

  it('keys segment bests by segment, folding the laps of one segment', () => {
    return commitCourseRecords('course-1', finished).then(() => {
      expect(setCalls[0].data.bestSegmentSec).toEqual({ s1: 40, s0: 70 });
    });
  });

  it('reports which segments were beaten', async () => {
    docSnapshots.set(RECORD_PATH, {
      courseId: 'course:the-crit',
      bestFinishTimeSec: 1700,
      bestSegmentSec: { s1: 42, s0: 60 },
      rideId: 'course-old',
    });

    const delta = await commitCourseRecords('course-1', finished);

    expect(delta.finishTimeIsPR).toBe(false);
    expect(delta.previousFinishTimeSec).toBe(1700);
    // s1 improved 42 -> 40; s0 did not (70 is slower than 60).
    expect(delta.segmentPRs).toEqual(['s1']);
  });

  it('keeps a stored best that this ride did not beat', async () => {
    docSnapshots.set(RECORD_PATH, {
      courseId: 'course:the-crit',
      bestFinishTimeSec: 1700,
      bestSegmentSec: { s1: 42, s0: 60 },
      rideId: 'course-old',
    });

    await commitCourseRecords('course-1', finished);

    expect(setCalls[0].data.bestFinishTimeSec).toBe(1700);
    expect(setCalls[0].data.bestSegmentSec).toEqual({ s1: 40, s0: 60 });
  });

  it('writes nothing at all for a DNF', async () => {
    const delta = await commitCourseRecords('course-1', {
      ...finished,
      completed: false,
      finishTimeSec: null,
    });

    expect(setCalls).toHaveLength(0);
    expect(delta).toEqual({
      finishTimeIsPR: false,
      previousFinishTimeSec: null,
      segmentPRs: [],
    });
  });
});

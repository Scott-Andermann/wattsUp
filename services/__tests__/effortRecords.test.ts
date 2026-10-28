import type { RideCommit, RunResult } from '@/utilities/types';

// The firestore mock is built entirely inside the jest.mock factory so it has no
// out-of-scope references. babel-plugin-jest-hoist hoists jest.mock() calls above
// all imports (including the value import of '@/services/effortRecords' below),
// so a factory that closes over module-scope consts would read them before they
// are initialized (a TDZ ReferenceError) the moment the mocked module is actually
// required. Keeping all mutable state inside the factory and exposing it via a
// `__state` property on the mocked default export avoids that hazard entirely.
jest.mock('@react-native-firebase/firestore', () => {
  const state = {
    serverTimestamp: { __type: 'serverTimestamp' } as any,
    docSnapshots: new Map<string, any>(),
    setCalls: [] as { path: string; data: any; options: any }[],
    updateCalls: [] as { path: string; data: any }[],
    outcomeDocs: [] as any[],
  };

  const makeDoc = (path: string): any => ({
    get: jest.fn(async () => ({
      exists: () => state.docSnapshots.has(path),
      data: () => state.docSnapshots.get(path),
    })),
    set: jest.fn(async (data: any, options: any) => {
      state.setCalls.push({ path, data, options });
      state.docSnapshots.set(path, { ...(state.docSnapshots.get(path) ?? {}), ...data });
    }),
    update: jest.fn(async (data: any) => {
      state.updateCalls.push({ path, data });
    }),
    collection: jest.fn((name: string) => makeCollection(`${path}/${name}`)),
  });

  const makeCollection = (path: string): any => {
    const collection: any = {
      doc: jest.fn((id: string) => makeDoc(`${path}/${id}`)),
      where: jest.fn(() => collection),
      orderBy: jest.fn(() => collection),
      get: jest.fn(async () => ({
        docs: state.outcomeDocs.map((d: any) => ({ data: () => d })),
      })),
    };
    return collection;
  };

  const mockFirestoreFn: any = jest.fn(() => ({
    collection: jest.fn((name: string) => makeCollection(name)),
  }));
  mockFirestoreFn.FieldValue = {
    serverTimestamp: jest.fn(() => state.serverTimestamp),
    increment: jest.fn((n: number) => ({ __type: 'increment', n })),
  };
  mockFirestoreFn.__state = state;

  return {
    __esModule: true,
    default: mockFirestoreFn,
  };
});

jest.mock('@react-native-firebase/auth', () => ({
  getAuth: jest.fn(() => ({ currentUser: { uid: 'user-1' } })),
}));

import mockFirestoreDefault from '@react-native-firebase/firestore';

import {
  commitRideOutcome,
  commitRideRecords,
  loadEffortPRs,
  loadRecentOutcomes,
  loadRideOutcome,
  loadRideOutcomes,
  saveCourseRecordDelta,
} from '@/services/effortRecords';

// Reach into the self-contained mock's tracking state. These are plain aliases
// (not copies) of the objects the factory above created, so mutating them here
// (docSnapshots.clear(), etc.) is visible to the mock on the next call.
const state: any = (mockFirestoreDefault as any).__state;
const docSnapshots: Map<string, any> = state.docSnapshots;
const setCalls: { path: string; data: any; options: any }[] = state.setCalls;
const updateCalls: { path: string; data: any }[] = state.updateCalls;
const mockServerTimestamp = state.serverTimestamp;

const commit: RideCommit = {
  rideId: 'ride-1',
  workoutSignature: 'abcd1234',
  workoutName: 'default ride',
  endedAtMs: 1_700_000_000_000,
  ftpAtRide: 250,
  totalBurnJ: 30000,
  peakBurnJ: 32000,
  cracked: false,
  burnAtCrackJ: null,
  crackAtElapsedSec: null,
  pausedSec: 0,
  elapsedSec: 1800,
  distanceM: 12_345,
  endReason: 'completed',
  records: [{ patternKey: '4x120', bestAvgWatts: 320 }],
  countsAsCompletedRide: true,
  freeRide: false,
};

beforeEach(() => {
  docSnapshots.clear();
  setCalls.length = 0;
  updateCalls.length = 0;
  state.outcomeDocs = [];
  jest.clearAllMocks();
});

describe('loadEffortPRs', () => {
  it('returns an empty map when asked for nothing', async () => {
    expect(await loadEffortPRs([])).toEqual({});
  });

  it('omits patterns with no stored record', async () => {
    expect(await loadEffortPRs(['4x120'])).toEqual({});
  });

  it('returns stored bests keyed by pattern', async () => {
    docSnapshots.set('users/user-1/effortRecords/4x120', {
      patternKey: '4x120',
      bestAvgWatts: 305,
    });
    expect(await loadEffortPRs(['4x120'])).toEqual({ '4x120': 305 });
  });
});

describe('commitRideRecords', () => {
  it('writes an improvement with a server timestamp', async () => {
    await commitRideRecords(commit);
    const written = setCalls.find((c) => c.path.includes('effortRecords/4x120'));
    expect(written?.data).toMatchObject({
      patternKey: '4x120',
      bestAvgWatts: 320,
      rideId: 'ride-1',
      achievedAt: mockServerTimestamp,
    });
    expect(written?.options).toEqual({ merge: true });
  });

  it('does not write when the stored record is already better', async () => {
    docSnapshots.set('users/user-1/effortRecords/4x120', {
      patternKey: '4x120',
      bestAvgWatts: 400,
    });
    await commitRideRecords(commit);
    expect(setCalls.filter((c) => c.path.includes('effortRecords'))).toHaveLength(0);
  });

  it('increments the rides counter on a completed ride', async () => {
    await commitRideRecords(commit);
    expect(setCalls.some((c) => c.path === 'users/user-1')).toBe(true);
  });

  it('does not increment the rides counter on an abandoned ride', async () => {
    await commitRideRecords({ ...commit, countsAsCompletedRide: false, records: [] });
    expect(setCalls.some((c) => c.path === 'users/user-1')).toBe(false);
  });
});

describe('commitRideOutcome', () => {
  it('writes an outcome document for a completed ride', async () => {
    await commitRideOutcome(commit);
    const written = setCalls.find((c) => c.path.includes('rideOutcomes/ride-1'));
    expect(written?.data).toMatchObject({
      rideId: 'ride-1',
      workoutName: 'default ride',
      ftpAtRide: 250,
      totalBurnJ: 30000,
      cracked: false,
      endReason: 'completed',
      elapsedSec: 1800,
    });
  });

  it('writes workoutName default ride', async () => {
    await commitRideOutcome(commit);
    const written = setCalls.find((c) => c.path.includes('rideOutcomes/ride-1'));
    expect(written?.data.workoutName).toBe('default ride');
  });

  it('writes an outcome document for an abandoned ride too', async () => {
    await commitRideOutcome({ ...commit, endReason: 'abandoned', countsAsCompletedRide: false });
    const written = setCalls.find((c) => c.path.includes('rideOutcomes/ride-1'));
    expect(written?.data).toMatchObject({ endReason: 'abandoned' });
  });

  it('writes the free ride flag through to the document', async () => {
    await commitRideOutcome({
      ...commit,
      freeRide: true,
      workoutName: 'Just Ride',
    });

    const written = setCalls.find((c) => c.path.includes('rideOutcomes/ride-1'));
    expect(written!.data.freeRide).toBe(true);
    expect(written!.data.workoutName).toBe('Just Ride');
  });

  it('persists the ride distance', async () => {
    await commitRideOutcome(commit);
    const call = setCalls.find((c) => c.path.includes('rideOutcomes'));
    expect(call?.data.distanceM).toBe(12_345);
  });

  it('persists the records this ride set', async () => {
    await commitRideOutcome(commit);
    const written = setCalls.find((c) => c.path.includes('rideOutcomes/ride-1'));
    expect(written?.data.records).toEqual([
      { patternKey: '4x120', bestAvgWatts: 320 },
    ]);
  });

  it('writes an empty record list rather than omitting the field', async () => {
    await commitRideOutcome({ ...commit, records: [] });
    const written = setCalls.find((c) => c.path.includes('rideOutcomes/ride-1'));
    expect(written?.data.records).toEqual([]);
  });

  it('persists the run result alongside the outcome', async () => {
    const runResult: RunResult = {
      seed: 42,
      score: 812,
      scoreAtFinish: 812,
      roomsRidden: 6,
      roomsCleared: 5,
      endCause: null,
      cards: [],
      rooms: [{ index: 1, kind: 'hold', intensity: 1, basePoints: 140.4, score: 140, cleared: true, shortfallSec: 12 }],
    };
    await commitRideOutcome({ ...commit, runResult });
    const written = setCalls.find((c) => c.path.includes('rideOutcomes/ride-1'));
    expect(written?.data.runResult).toEqual(runResult);
  });

  it('omits the run result on a ride that is not a run', async () => {
    await commitRideOutcome(commit);
    const written = setCalls.find((c) => c.path.includes('rideOutcomes/ride-1'));
    expect(written?.data).not.toHaveProperty('runResult');
  });
});

describe('loadRecentOutcomes', () => {
  it('returns stored outcomes', async () => {
    state.outcomeDocs = [
      {
        rideId: 'ride-0',
        endedAtMs: 1_699_000_000_000,
        ftpAtRide: 250,
        totalBurnJ: 20000,
        cracked: false,
        burnAtCrackJ: null,
        endReason: 'completed',
      },
    ];
    const outcomes = await loadRecentOutcomes(90, 1_700_000_000_000);
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0].rideId).toBe('ride-0');
  });
});

describe('loadRideOutcomes', () => {
  it('returns all outcomes from the collection', async () => {
    state.outcomeDocs = [
      {
        rideId: 'ride-new',
        workoutSignature: 'sig',
        endedAtMs: 2_000,
        ftpAtRide: 250,
        totalBurnJ: 1,
        peakBurnJ: 1,
        cracked: false,
        burnAtCrackJ: null,
        crackAtElapsedSec: null,
        pausedSec: 0,
        endReason: 'completed',
        workoutName: 'default ride',
      },
    ];
    const rows = await loadRideOutcomes();
    expect(rows).toHaveLength(1);
    expect(rows[0].rideId).toBe('ride-new');
  });
});

describe('loadRideOutcome', () => {
  it('returns null when the doc is missing', async () => {
    expect(await loadRideOutcome('missing')).toBeNull();
  });

  it('returns the stored outcome', async () => {
    docSnapshots.set('users/user-1/rideOutcomes/ride-1', {
      rideId: 'ride-1',
      workoutSignature: 'sig',
      endedAtMs: 1,
      ftpAtRide: 250,
      totalBurnJ: 1,
      peakBurnJ: 1,
      cracked: false,
      burnAtCrackJ: null,
      crackAtElapsedSec: null,
      pausedSec: 0,
      endReason: 'completed',
      workoutName: 'default ride',
    });
    const row = await loadRideOutcome('ride-1');
    expect(row?.rideId).toBe('ride-1');
    expect(row?.workoutName).toBe('default ride');
  });
});

describe('saveCourseRecordDelta', () => {
  it('merges the delta into the existing outcome document', async () => {
    const delta = {
      finishTimeIsPR: true,
      previousFinishTimeSec: 1500,
      segmentPRs: ['s1'],
    };

    await saveCourseRecordDelta('ride-1', delta);

    const written = setCalls.find((c) => c.path.includes('rideOutcomes/ride-1'));
    expect(written?.data).toEqual({ courseRecord: delta });
    // merge:true matters — the outcome document is already written by the time
    // the delta is known, and a plain set would drop every other field.
    expect(written?.options).toEqual({ merge: true });
  });
});

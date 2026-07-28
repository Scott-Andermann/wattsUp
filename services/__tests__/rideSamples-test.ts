jest.mock('@react-native-firebase/firestore', () => {
  const state = {
    docs: new Map<string, any>(),
    batchCommits: 0,
  };

  const makeDoc = (path: string): any => ({
    path,
    get: jest.fn(async () => ({
      exists: () => state.docs.has(path),
      data: () => state.docs.get(path),
    })),
    set: jest.fn(async (data: any) => {
      state.docs.set(path, data);
    }),
    collection: jest.fn((name: string) => makeCollection(`${path}/${name}`)),
  });

  const makeCollection = (path: string): any => {
    let orderField: string | null = null;
    const collection: any = {
      doc: jest.fn((id: string) => makeDoc(`${path}/${id}`)),
      // Records the requested field rather than ignoring it, so a test can
      // tell whether production actually asked for the right ordering.
      orderBy: jest.fn((field: string) => {
        orderField = field;
        return collection;
      }),
      get: jest.fn(async () => ({
        // Reversed before sorting: if orderField's comparator turns out to
        // be a no-op (e.g. the field named doesn't yield a usable scalar),
        // the result stays in this wrong order instead of accidentally
        // landing correct via insertion order.
        docs: Array.from(state.docs.entries())
          .filter(([key]) => key.startsWith(`${path}/`))
          .map(([, value]) => value)
          .reverse()
          .sort((a: any, b: any) => {
            if (orderField === null) return 0;
            return a[orderField] - b[orderField];
          })
          .map((value: any) => ({ data: () => value })),
      })),
    };
    return collection;
  };

  const mockFirestoreFn: any = jest.fn(() => ({
    collection: jest.fn((name: string) => makeCollection(name)),
    batch: jest.fn(() => {
      const writes: { path: string; data: any }[] = [];
      return {
        set: jest.fn((doc: any, data: any) => {
          writes.push({ path: doc.path, data });
        }),
        commit: jest.fn(async () => {
          state.batchCommits += 1;
          for (const write of writes) state.docs.set(write.path, write.data);
        }),
      };
    }),
  }));
  mockFirestoreFn.__state = state;

  return { __esModule: true, default: mockFirestoreFn };
});

jest.mock('@react-native-firebase/auth', () => ({
  getAuth: jest.fn(() => ({ currentUser: { uid: 'user-1' } })),
}));

import mockFirestoreDefault from '@react-native-firebase/firestore';

import type { RideRecording, RideSample } from '@/game/rideRecorder';
import {
  loadRideSamples,
  RIDE_SAMPLES_SCHEMA_VERSION,
  SAMPLES_PER_CHUNK,
  saveRideSamples,
} from '@/services/rideSamples';

const state: any = (mockFirestoreDefault as any).__state;
const docs: Map<string, any> = state.docs;

const START = 1_700_000_000_000;
const META_PATH = 'users/user-1/rideSamples/ride-1';

const sample = (i: number, over: Partial<RideSample> = {}): RideSample => ({
  tMs: (i + 1) * 1000,
  watts: 200 + i,
  cadence: 90,
  speedKph: 36,
  hr: 140,
  distanceM: (i + 1) * 10,
  ...over,
});

const recording = (count: number, over: Partial<RideSample> = {}): RideRecording => ({
  startedAtMs: START,
  samples: Array.from({ length: count }, (_, i) => sample(i, over)),
  distanceM: count * 10,
});

beforeEach(() => {
  docs.clear();
  state.batchCommits = 0;
  jest.clearAllMocks();
});

describe('saveRideSamples', () => {
  it('writes a meta doc describing the recording', async () => {
    await saveRideSamples('ride-1', recording(10));
    expect(docs.get(META_PATH)).toEqual({
      rideId: 'ride-1',
      schemaVersion: RIDE_SAMPLES_SCHEMA_VERSION,
      startedAtMs: START,
      sampleCount: 10,
      chunkCount: 1,
      distanceM: 100,
    });
  });

  it('packs samples into columns, not rows', async () => {
    await saveRideSamples('ride-1', recording(3));
    const chunk = docs.get(`${META_PATH}/chunks/0`);
    expect(chunk.tMs).toEqual([1000, 2000, 3000]);
    expect(chunk.watts).toEqual([200, 201, 202]);
    expect(chunk.index).toBe(0);
  });

  it('writes everything in one batch', async () => {
    await saveRideSamples('ride-1', recording(SAMPLES_PER_CHUNK * 2));
    expect(state.batchCommits).toBe(1);
  });

  it('keeps a full hour in a single chunk', async () => {
    await saveRideSamples('ride-1', recording(SAMPLES_PER_CHUNK));
    expect(docs.get(META_PATH).chunkCount).toBe(1);
    expect(docs.has(`${META_PATH}/chunks/1`)).toBe(false);
  });

  it('splits one sample past the boundary into a second chunk', async () => {
    await saveRideSamples('ride-1', recording(SAMPLES_PER_CHUNK + 1));
    expect(docs.get(META_PATH).chunkCount).toBe(2);
    expect(docs.get(`${META_PATH}/chunks/0`).tMs).toHaveLength(SAMPLES_PER_CHUNK);
    expect(docs.get(`${META_PATH}/chunks/1`).tMs).toHaveLength(1);
  });

  it('omits a column no sensor ever reported', async () => {
    // Firestore rejects undefined values, so an absent channel must be an
    // absent field rather than a column of nulls.
    await saveRideSamples('ride-1', recording(5, { hr: null, cadence: null }));
    const chunk = docs.get(`${META_PATH}/chunks/0`);
    expect('hr' in chunk).toBe(false);
    expect('cadence' in chunk).toBe(false);
    expect(chunk.speedKph).toHaveLength(5);
  });

  it('keeps a column that dropped out only partway', async () => {
    const partial = recording(3);
    partial.samples[1].hr = null;
    await saveRideSamples('ride-1', partial);
    expect(docs.get(`${META_PATH}/chunks/0`).hr).toEqual([140, null, 140]);
  });

  it('writes nothing at all for a ride with no samples', async () => {
    await saveRideSamples('ride-1', recording(0));
    expect(docs.size).toBe(0);
    expect(state.batchCommits).toBe(0);
  });
});

describe('loadRideSamples', () => {
  it('round-trips a recording', async () => {
    const original = recording(5);
    await saveRideSamples('ride-1', original);
    expect(await loadRideSamples('ride-1')).toEqual(original);
  });

  it('round-trips across a chunk boundary in order', async () => {
    const original = recording(SAMPLES_PER_CHUNK + 2);
    await saveRideSamples('ride-1', original);
    const loaded = await loadRideSamples('ride-1');
    expect(loaded?.samples).toHaveLength(SAMPLES_PER_CHUNK + 2);
    expect(loaded?.samples.map((s) => s.tMs)).toEqual(
      original.samples.map((s) => s.tMs),
    );
  });

  it('restores omitted columns as nulls', async () => {
    await saveRideSamples('ride-1', recording(3, { hr: null }));
    const loaded = await loadRideSamples('ride-1');
    expect(loaded?.samples.every((s) => s.hr === null)).toBe(true);
  });

  it('returns null for a ride recorded before the recorder existed', async () => {
    expect(await loadRideSamples('ride-missing')).toBeNull();
  });

  it('drops stale chunks left over from a longer previous save', async () => {
    // saveRideSamples never deletes chunks beyond its own chunkCount, so
    // re-saving the same rideId with a shorter recording leaves a stale
    // higher-index chunk behind. Loading must not silently append it.
    await saveRideSamples('ride-1', recording(SAMPLES_PER_CHUNK + 2));
    const shorter = recording(3);
    await saveRideSamples('ride-1', shorter);

    const loaded = await loadRideSamples('ride-1');
    expect(loaded?.samples).toHaveLength(3);
    expect(loaded).toEqual(shorter);
  });
});

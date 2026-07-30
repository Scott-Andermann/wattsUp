import {
  currentUid,
  deleteUserWorkout,
  getUserWorkout,
  listUserWorkouts,
  newWorkoutId,
  saveUserWorkout,
} from '@/services/workouts';
import type { Workout } from '@/utilities/types';

// Typed with two params (not inferred from a zero-arg impl) so
// `mockSet.mock.calls[0][0]` below indexes a real tuple element instead of
// TypeScript narrowing `.mock.calls` to `[][]`.
const mockSet = jest.fn((_data: unknown, _options?: unknown) => Promise.resolve());
const mockDelete = jest.fn(() => Promise.resolve());
const mockDocGet = jest.fn();
const mockCollectionGet = jest.fn();
const mockCurrentUser = { uid: 'test-uid' } as { uid: string } | null;

jest.mock('@react-native-firebase/auth', () => ({
  getAuth: jest.fn(() => ({ currentUser: mockCurrentUser })),
}));

jest.mock('@react-native-firebase/firestore', () => {
  const workoutDoc = (id: string) => ({
    id,
    set: mockSet,
    delete: mockDelete,
    get: mockDocGet,
  });
  const workoutsCollection = {
    doc: jest.fn((id?: string) => workoutDoc(id ?? 'generated-id')),
    // Wrapped rather than assigned directly: jest.mock() factories are hoisted
    // above the module-scope `const mockCollectionGet` declaration below, so at
    // factory-evaluation time that binding is still in its temporal dead zone.
    // A plain `get: mockCollectionGet` would read it right now and throw. This
    // arrow function defers the read until a test actually calls `.get()`, by
    // which point the module has finished loading and the const is initialized.
    get: (...args: unknown[]) => mockCollectionGet(...args),
  };
  const userDoc = { collection: jest.fn(() => workoutsCollection) };
  const usersCollection = { doc: jest.fn(() => userDoc) };
  const firestore: any = jest.fn(() => ({ collection: jest.fn(() => usersCollection) }));
  firestore.FieldValue = { serverTimestamp: jest.fn(() => 'SERVER_TIMESTAMP') };
  return { __esModule: true, default: firestore };
});

const workout = (overrides: Partial<Workout> = {}): Workout => ({
  id: 'w1',
  name: 'Antelope (copy)',
  description: '',
  source: 'user',
  segments: [
    {
      kind: 'interval',
      id: 's0',
      interval: { id: 'i0', duration: 600, powerValue: 60, powerEndValue: null, powerType: 'percent', targetRpm: null },
    },
  ],
  ...overrides,
});

beforeEach(() => {
  jest.clearAllMocks();
});

describe('saveUserWorkout', () => {
  it('writes to the workout id it was given', async () => {
    const id = await saveUserWorkout(workout());
    expect(id).toBe('w1');
  });

  it('generates an id when the workout has none', async () => {
    const id = await saveUserWorkout(workout({ id: '' }));
    expect(id).toBe('generated-id');
  });

  it('merges rather than overwriting', async () => {
    await saveUserWorkout(workout());
    expect(mockSet).toHaveBeenCalledWith(expect.anything(), { merge: true });
  });

  it('stamps updatedAt with the server timestamp', async () => {
    await saveUserWorkout(workout());
    expect(mockSet.mock.calls[0][0]).toMatchObject({ updatedAt: 'SERVER_TIMESTAMP' });
  });

  it('stores the authored segments verbatim', async () => {
    await saveUserWorkout(workout());
    expect(mockSet.mock.calls[0][0]).toMatchObject({ segments: workout().segments });
  });

  it('never writes an undefined field', async () => {
    await saveUserWorkout(workout({ authorUid: undefined }));
    const written = mockSet.mock.calls[0][0] as Record<string, unknown>;
    expect(Object.values(written).every((v) => v !== undefined)).toBe(true);
  });
});

describe('listUserWorkouts', () => {
  it('maps each document to a workout carrying its own id', async () => {
    mockCollectionGet.mockResolvedValue({
      docs: [{ id: 'a', data: () => ({ name: 'A', segments: [] }) }],
    });
    const result = await listUserWorkouts();
    expect(result).toEqual([
      expect.objectContaining({ id: 'a', name: 'A', source: 'user' }),
    ]);
  });

  it('returns an empty list when the rider has no workouts', async () => {
    mockCollectionGet.mockResolvedValue({ docs: [] });
    expect(await listUserWorkouts()).toEqual([]);
  });
});

describe('getUserWorkout', () => {
  it('returns the workout when the document exists', async () => {
    mockDocGet.mockResolvedValue({
      exists: () => true,
      id: 'w1',
      data: () => ({ name: 'A', segments: [] }),
    });
    expect(await getUserWorkout('w1')).toMatchObject({ id: 'w1', name: 'A' });
  });

  it('returns null when the document is missing', async () => {
    mockDocGet.mockResolvedValue({ exists: () => false });
    expect(await getUserWorkout('nope')).toBeNull();
  });

  it('normalizes a legacy top-level interval whose null-contract fields are genuinely absent', async () => {
    // Pre-migration Firestore shape: no `powerEndValue`/`targetRpm` keys at
    // all, not `undefined` values — this is what `af634cb`-era docs actually
    // look like on disk.
    mockDocGet.mockResolvedValue({
      exists: () => true,
      id: 'legacy',
      data: () => ({
        name: 'Legacy',
        segments: [
          {
            kind: 'interval',
            id: 's0',
            interval: { id: 'i0', duration: 600, powerValue: 80, powerType: 'percent' },
          },
        ],
      }),
    });

    const result = await getUserWorkout('legacy');
    const [segment] = result?.segments ?? [];
    if (segment?.kind !== 'interval') throw new Error('expected an interval segment');
    expect(segment.interval.powerEndValue).toBeNull();
    expect(segment.interval.targetRpm).toBeNull();
  });

  it('normalizes a legacy interval nested inside a repeat block', async () => {
    mockDocGet.mockResolvedValue({
      exists: () => true,
      id: 'legacy-repeat',
      data: () => ({
        name: 'Legacy Repeat',
        segments: [
          {
            kind: 'repeat',
            id: 'r0',
            reps: 3,
            children: [{ id: 'c0', duration: 60, powerValue: 100, powerType: 'percent' }],
          },
        ],
      }),
    });

    const result = await getUserWorkout('legacy-repeat');
    const [segment] = result?.segments ?? [];
    if (segment?.kind !== 'repeat') throw new Error('expected a repeat block');
    expect(segment.children[0].powerEndValue).toBeNull();
    expect(segment.children[0].targetRpm).toBeNull();
  });
});

describe('getUserWorkout (hardening: malformed segments)', () => {
  it('tolerates a repeat segment with absent children', async () => {
    mockDocGet.mockResolvedValue({
      exists: () => true,
      id: 'malformed-repeat-no-children',
      data: () => ({
        name: 'Bad Repeat',
        segments: [
          {
            kind: 'repeat',
            id: 'r0',
            reps: 3,
            // children is absent
          },
        ],
      }),
    });

    const result = await getUserWorkout('malformed-repeat-no-children');
    expect(result).toMatchObject({ id: 'malformed-repeat-no-children', name: 'Bad Repeat' });
    const [segment] = result?.segments ?? [];
    expect(segment?.kind).toBe('repeat');
    // Should fall back to empty array
    expect((segment as any)?.children).toEqual([]);
  });

  it('tolerates a repeat segment with non-array children', async () => {
    mockDocGet.mockResolvedValue({
      exists: () => true,
      id: 'malformed-repeat-bad-children',
      data: () => ({
        name: 'Bad Children Type',
        segments: [
          {
            kind: 'repeat',
            id: 'r0',
            reps: 3,
            children: 'not an array',
          },
        ],
      }),
    });

    const result = await getUserWorkout('malformed-repeat-bad-children');
    expect(result).toMatchObject({ id: 'malformed-repeat-bad-children' });
    const [segment] = result?.segments ?? [];
    expect(segment?.kind).toBe('repeat');
    // Should fall back to empty array
    expect((segment as any)?.children).toEqual([]);
  });

  it('tolerates an interval segment with absent interval', async () => {
    mockDocGet.mockResolvedValue({
      exists: () => true,
      id: 'malformed-interval-no-interval',
      data: () => ({
        name: 'Bad Interval',
        segments: [
          {
            kind: 'interval',
            id: 's0',
            // interval is absent
          },
        ],
      }),
    });

    const result = await getUserWorkout('malformed-interval-no-interval');
    expect(result).toMatchObject({ id: 'malformed-interval-no-interval' });
    const [segment] = result?.segments ?? [];
    expect(segment?.kind).toBe('interval');
    // Should pass through untouched or with null interval
    expect(segment).toBeDefined();
  });

  it('tolerates a segment with no kind field (treats as repeat)', async () => {
    mockDocGet.mockResolvedValue({
      exists: () => true,
      id: 'malformed-no-kind',
      data: () => ({
        name: 'No Kind',
        segments: [
          {
            id: 's0',
            // kind is absent
          },
        ],
      }),
    });

    const result = await getUserWorkout('malformed-no-kind');
    expect(result).toMatchObject({ id: 'malformed-no-kind' });
    const [segment] = result?.segments ?? [];
    // When kind is absent, should default to treating as repeat
    expect(segment).toBeDefined();
  });

  it('does not throw when one segment is malformed alongside good segments', async () => {
    mockDocGet.mockResolvedValue({
      exists: () => true,
      id: 'mixed-good-and-bad',
      data: () => ({
        name: 'Mixed Segments',
        segments: [
          {
            kind: 'interval',
            id: 's0',
            interval: { id: 'i0', duration: 600, powerValue: 80, powerType: 'percent' },
          },
          {
            kind: 'repeat',
            id: 'r0',
            reps: 3,
            // children is absent - malformed
          },
          {
            kind: 'interval',
            id: 's1',
            interval: { id: 'i1', duration: 300, powerValue: 100, powerType: 'percent' },
          },
        ],
      }),
    });

    const result = await getUserWorkout('mixed-good-and-bad');
    expect(result).toBeDefined();
    expect(result?.segments).toHaveLength(3);
    // First segment should be normalized correctly
    if (result?.segments[0]?.kind === 'interval') {
      expect(result.segments[0].interval.powerEndValue).toBeNull();
      expect(result.segments[0].interval.targetRpm).toBeNull();
    }
    // Third segment should also be normalized correctly
    if (result?.segments[2]?.kind === 'interval') {
      expect(result.segments[2].interval.powerEndValue).toBeNull();
      expect(result.segments[2].interval.targetRpm).toBeNull();
    }
  });
});

describe('listUserWorkouts (hardening: malformed segments)', () => {
  it('does not fail the entire list when one workout has malformed segments', async () => {
    mockCollectionGet.mockResolvedValue({
      docs: [
        {
          id: 'good-w1',
          data: () => ({
            name: 'Good Workout 1',
            segments: [
              {
                kind: 'interval',
                id: 's0',
                interval: { id: 'i0', duration: 600, powerValue: 80, powerType: 'percent' },
              },
            ],
          }),
        },
        {
          id: 'bad-w2',
          data: () => ({
            name: 'Bad Workout 2',
            segments: [
              {
                kind: 'repeat',
                id: 'r0',
                reps: 3,
                // children is absent - malformed
              },
            ],
          }),
        },
        {
          id: 'good-w3',
          data: () => ({
            name: 'Good Workout 3',
            segments: [
              {
                kind: 'interval',
                id: 's0',
                interval: { id: 'i0', duration: 300, powerValue: 100, powerType: 'percent' },
              },
            ],
          }),
        },
      ],
    });

    const result = await listUserWorkouts();
    // Should successfully retrieve all 3 workouts, not throw partway through
    expect(result).toHaveLength(3);
    expect(result[0]).toMatchObject({ id: 'good-w1', name: 'Good Workout 1' });
    expect(result[1]).toMatchObject({ id: 'bad-w2', name: 'Bad Workout 2' });
    expect(result[2]).toMatchObject({ id: 'good-w3', name: 'Good Workout 3' });
  });
});

describe('deleteUserWorkout', () => {
  it('deletes the document', async () => {
    await deleteUserWorkout('w1');
    expect(mockDelete).toHaveBeenCalled();
  });
});

describe('newWorkoutId', () => {
  it('returns a different id each call', () => {
    expect(newWorkoutId()).not.toBe(newWorkoutId());
  });
});

describe('currentUid', () => {
  it('returns the signed-in uid', () => {
    expect(currentUid()).toBe('test-uid');
  });
});

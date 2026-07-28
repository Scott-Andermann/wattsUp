import {
  currentUid,
  deleteUserWorkout,
  getUserWorkout,
  listUserWorkouts,
  newWorkoutId,
  saveUserWorkout,
} from '@/services/workouts';
import type { Workout } from '@/workouts/types';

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

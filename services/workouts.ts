import { getAuth } from '@react-native-firebase/auth';
import firestore from '@react-native-firebase/firestore';

import { normalizeInterval, type Workout, type WorkoutSegment } from '@/workouts/types';

const workoutsCollection = () => {
  const user = getAuth().currentUser;
  if (!user) throw new Error('User not authenticated');

  return firestore().collection('users').doc(user.uid).collection('workouts');
};

/** Impure id generator. `/workouts` is pure, so callers inject this. */
export const newWorkoutId = (): string =>
  `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export const currentUid = (): string => {
  const user = getAuth().currentUser;
  if (!user) throw new Error('User not authenticated');

  return user.uid;
};

const normalizeSegment = (segment: WorkoutSegment): WorkoutSegment =>
  segment.kind === 'interval'
    ? { ...segment, interval: normalizeInterval(segment.interval) }
    : { ...segment, children: segment.children.map(normalizeInterval) };

/**
 * Normalize raw Firestore data into the domain model. A doc saved before the
 * undefined -> null migration has `powerEndValue`/`targetRpm` absent on its
 * intervals rather than `null`; every reader trusts a strict `=== null`
 * check, so those fields are coerced here, at every depth, before the cast
 * to `Workout` — the one place raw Firestore data enters the app.
 */
const fromDoc = (id: string, data: Record<string, unknown>): Workout => {
  const segments = data.segments;

  return {
    ...data,
    id,
    source: 'user',
    ...(Array.isArray(segments)
      ? { segments: (segments as WorkoutSegment[]).map(normalizeSegment) }
      : {}),
  } as Workout;
};

export const listUserWorkouts = async (): Promise<Workout[]> => {
  const snapshot = await workoutsCollection().get();
  return snapshot.docs.map((doc) => fromDoc(doc.id, doc.data() as Record<string, unknown>));
};

export const getUserWorkout = async (id: string): Promise<Workout | null> => {
  const doc = await workoutsCollection().doc(id).get();
  if (!doc.exists()) return null;

  return fromDoc(id, doc.data() as Record<string, unknown>);
};

export const saveUserWorkout = async (workout: Workout): Promise<string> => {
  const collection = workoutsCollection();
  const ref = workout.id ? collection.doc(workout.id) : collection.doc();

  // Firestore rejects undefined values, so authorUid is only written when set.
  const payload: Record<string, unknown> = {
    name: workout.name,
    description: workout.description,
    segments: workout.segments,
    source: 'user',
    updatedAt: firestore.FieldValue.serverTimestamp(),
  };
  if (workout.authorUid !== undefined) payload.authorUid = workout.authorUid;

  await ref.set(payload, { merge: true });

  return ref.id;
};

export const deleteUserWorkout = async (id: string): Promise<void> => {
  await workoutsCollection().doc(id).delete();
};

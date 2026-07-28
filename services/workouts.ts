import { getAuth } from '@react-native-firebase/auth';
import firestore from '@react-native-firebase/firestore';

import type { Workout } from '@/workouts/types';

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

const fromDoc = (id: string, data: Record<string, unknown>): Workout =>
  ({
    ...data,
    id,
    source: 'user',
  }) as Workout;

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
  console.log("🚀 ~ saveUserWorkout ~ workout:", workout.segments)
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

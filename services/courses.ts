import firestore from "@react-native-firebase/firestore";

import { userDoc } from "@/services/userDoc";
import type { Course } from "@/utilities/types";

const coursesCollection = () => userDoc().collection("courses");

/**
 * Raw Firestore data into the domain model. `source` is stamped rather than
 * trusted from the document: anything in this collection is the rider's own by
 * definition, and the grade cap keys off it.
 */
const fromDoc = (id: string, data: Record<string, unknown>): Course =>
  ({ ...data, id, source: "user" }) as Course;

export const listUserCourses = async (): Promise<Course[]> => {
  const snapshot = await coursesCollection().get();
  return snapshot.docs.map((doc) =>
    fromDoc(doc.id, doc.data() as Record<string, unknown>),
  );
};

export const getUserCourse = async (id: string): Promise<Course | null> => {
  const doc = await coursesCollection().doc(id).get();
  if (!doc.exists()) return null;

  return fromDoc(id, doc.data() as Record<string, unknown>);
};

/**
 * Write a course and return its id. An empty `id` means Firestore assigns one,
 * which is how a freshly imported course is saved for the first time — the
 * same contract as `saveUserWorkout`.
 */
export const saveUserCourse = async (course: Course): Promise<string> => {
  const collection = coursesCollection();
  const ref = course.id ? collection.doc(course.id) : collection.doc();

  // Firestore rejects undefined values, so laps is only written when set.
  const payload: Record<string, unknown> = {
    name: course.name,
    description: course.description,
    archetype: course.archetype,
    segments: course.segments,
    source: "user",
    updatedAt: firestore.FieldValue.serverTimestamp(),
  };
  if (course.laps !== undefined) payload.laps = course.laps;

  await ref.set(payload, { merge: true });

  return ref.id;
};

export const deleteUserCourse = async (id: string): Promise<void> => {
  await coursesCollection().doc(id).delete();
};

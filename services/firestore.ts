import { getAuth } from '@react-native-firebase/auth';
import firestore from '@react-native-firebase/firestore';

import type { UserProfile } from '@/utilities/types';

export const getUserProfile = async (): Promise<UserProfile | null> => {
  const user = getAuth().currentUser;
  if (!user) throw new Error('User not authenticated');

  const doc = await firestore().collection('users').doc(user.uid).get();
  if (doc.exists()) {
    return doc.data() as UserProfile;
  }
  return null;
};

export const updateUserProfile = async (profile: UserProfile): Promise<void> => {
  const user = getAuth().currentUser;
  if (!user) throw new Error('User not authenticated');

  await firestore().collection('users').doc(user.uid).set({
    ...profile,
    updatedAt: firestore.FieldValue.serverTimestamp(),
  }, { merge: true });
};

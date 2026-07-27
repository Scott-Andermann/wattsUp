import { getAuth } from '@react-native-firebase/auth';
import firestore from '@react-native-firebase/firestore';

export interface UserProfile {
  name?: string;
  age?: number;
  weight?: number;
  height?: number;
  ftp?: number;
  /** ISO timestamp of the last in-app FTP ramp completion. */
  ftpTestCompletedAt?: string;
  updatedAt?: any;
  rides?: number;
}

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

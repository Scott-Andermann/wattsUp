import { getAuth } from '@react-native-firebase/auth';
import firestore from '@react-native-firebase/firestore';

/**
 * The signed-in rider's document, the root every per-user collection hangs off.
 * Throws rather than returning null: every caller is inside a ride or a profile
 * screen that cannot be reached signed out.
 */
export const userDoc = () => {
  const user = getAuth().currentUser;
  if (!user) throw new Error('User not authenticated');
  return firestore().collection('users').doc(user.uid);
};

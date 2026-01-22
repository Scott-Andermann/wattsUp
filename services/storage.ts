import AsyncStorage from '@react-native-async-storage/async-storage';

const PROFILE_IMAGE_KEY = '@wattsup_profile_image_uri';

export const getProfileImage = async (): Promise<string | null> => {
  try {
    return await AsyncStorage.getItem(PROFILE_IMAGE_KEY);
  } catch (e) {
    console.error('Failed to load profile image', e);
    return null;
  }
};

export const saveProfileImage = async (uri: string): Promise<void> => {
  try {
    await AsyncStorage.setItem(PROFILE_IMAGE_KEY, uri);
  } catch (e) {
    console.error('Failed to save profile image', e);
  }
};

export const removeProfileImage = async (): Promise<void> => {
  try {
    await AsyncStorage.removeItem(PROFILE_IMAGE_KEY);
  } catch (e) {
    console.error('Failed to remove profile image', e);
  }
};

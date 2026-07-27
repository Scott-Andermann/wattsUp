import AsyncStorage from '@react-native-async-storage/async-storage';

const PROFILE_IMAGE_KEY = '@wattsup_profile_image_uri';
const FTP_KEY = '@wattsup_ftp';
const FTP_TESTED_AT_KEY = '@wattsup_ftp_tested_at';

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

export const getLocalFtp = async (): Promise<number | null> => {
  try {
    const raw = await AsyncStorage.getItem(FTP_KEY);
    if (raw == null) return null;
    const value = Number(raw);
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch (e) {
    console.error('Failed to load local FTP', e);
    return null;
  }
};

export const getLocalFtpTestedAt = async (): Promise<string | null> => {
  try {
    return await AsyncStorage.getItem(FTP_TESTED_AT_KEY);
  } catch (e) {
    console.error('Failed to load FTP tested-at', e);
    return null;
  }
};

export const saveLocalFtp = async (
  ftp: number,
  testedAt: string,
): Promise<void> => {
  try {
    await AsyncStorage.setItem(FTP_KEY, String(ftp));
    await AsyncStorage.setItem(FTP_TESTED_AT_KEY, testedAt);
  } catch (e) {
    console.error('Failed to save local FTP', e);
    throw e;
  }
};

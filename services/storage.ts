import AsyncStorage from '@react-native-async-storage/async-storage';

import type { CourseTerrainView, RaceDifficulty } from '@/utilities/types';

const PROFILE_IMAGE_KEY = '@wattsup_profile_image_uri';
const FTP_KEY = '@wattsup_ftp';
const FTP_TESTED_AT_KEY = '@wattsup_ftp_tested_at';
const RACE_DIFFICULTY_KEY = '@wattsup_race_difficulty';
const RACE_WARMUP_MIN_KEY = '@wattsup_race_warmup_min';
const COURSE_TERRAIN_VIEW_KEY = '@wattsup_course_terrain_view';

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

export const getRaceDifficulty = async (): Promise<RaceDifficulty | null> => {
  try {
    const raw = await AsyncStorage.getItem(RACE_DIFFICULTY_KEY);
    if (raw === 'easy' || raw === 'standard' || raw === 'hard') return raw;
    return null;
  } catch (e) {
    console.error('Failed to load race difficulty', e);
    return null;
  }
};

export const saveRaceDifficulty = async (
  difficulty: RaceDifficulty,
): Promise<void> => {
  try {
    await AsyncStorage.setItem(RACE_DIFFICULTY_KEY, difficulty);
  } catch (e) {
    console.error('Failed to save race difficulty', e);
  }
};

export const getRaceWarmupMin = async (): Promise<number | null> => {
  try {
    const raw = await AsyncStorage.getItem(RACE_WARMUP_MIN_KEY);
    if (raw === null) return null;
    const minutes = Number(raw);
    return Number.isFinite(minutes) && minutes >= 0 ? minutes : null;
  } catch (e) {
    console.error('Failed to load race warm-up', e);
    return null;
  }
};

export const saveRaceWarmupMin = async (minutes: number): Promise<void> => {
  try {
    await AsyncStorage.setItem(RACE_WARMUP_MIN_KEY, String(minutes));
  } catch (e) {
    console.error('Failed to save race warm-up', e);
  }
};

// `satisfies` rather than an annotation: a member added to CourseTerrainView
// without being listed here becomes a compile error rather than a value this
// reader silently rejects.
const TERRAIN_VIEWS = ['profile', 'route', 'follow'] as const satisfies
  readonly CourseTerrainView[];

const isTerrainView = (raw: string | null): raw is CourseTerrainView =>
  TERRAIN_VIEWS.includes(raw as CourseTerrainView);

export const getCourseTerrainView =
  async (): Promise<CourseTerrainView | null> => {
    try {
      const raw = await AsyncStorage.getItem(COURSE_TERRAIN_VIEW_KEY);
      return isTerrainView(raw) ? raw : null;
    } catch (e) {
      console.error('Failed to load course terrain view', e);
      return null;
    }
  };

export const saveCourseTerrainView = async (
  view: CourseTerrainView,
): Promise<void> => {
  try {
    await AsyncStorage.setItem(COURSE_TERRAIN_VIEW_KEY, view);
  } catch (e) {
    console.error('Failed to save course terrain view', e);
  }
};

import { useColorScheme as useRNColorScheme, type ColorSchemeName } from 'react-native';

/**
 * Normalize RN's ColorSchemeName (which can be 'unspecified' in RN 0.83+)
 * to the light/dark keys used by the app theme.
 */
export function useColorScheme(): 'light' | 'dark' {
  const scheme: ColorSchemeName = useRNColorScheme();
  return scheme === 'dark' ? 'dark' : 'light';
}

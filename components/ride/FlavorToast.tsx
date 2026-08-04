import { StyleSheet, Text, View } from 'react-native';

import { HUD, HUD_MONO } from '@/constants/hud';

type Props = {
  message: string;
  /** Defaults to the story beat this toast was built for. */
  kicker?: string;
};

/**
 * Non-blocking flavor line for the current story beat. Name already lives in
 * the HUD title — this is color only.
 */
export function FlavorToast({ message, kicker = 'Story' }: Props) {
  return (
    <View
      style={styles.toast}
      accessibilityRole="text"
      accessibilityLabel={message}
      pointerEvents="none"
    >
      <Text style={styles.kicker}>{kicker}</Text>
      <Text style={styles.message} numberOfLines={3}>
        {message}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  toast: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(125, 211, 252, 0.35)',
    backgroundColor: 'rgba(15, 23, 42, 0.92)',
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 4,
  },
  kicker: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2,
    color: HUD.accent,
    textTransform: 'uppercase',
  },
  message: {
    fontSize: 14,
    lineHeight: 19,
    color: HUD.text,
  },
});

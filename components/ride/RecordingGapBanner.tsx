import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { HUD, HUD_MONO } from '@/constants/hud';

type Props = {
  onDismiss: () => void;
};

/**
 * Non-blocking notice after an extended background / screen-off gap. Recording
 * does not continue while the app is suspended — keep wattsUp open to ride.
 */
export function RecordingGapBanner({ onDismiss }: Props) {
  return (
    <View
      style={styles.banner}
      accessibilityRole="alert"
      accessibilityLabel="Recording gap notice"
    >
      <View style={styles.body}>
        <Text style={styles.kicker}>Recording paused</Text>
        <Text style={styles.message}>
          Recording pauses when the screen is off or the app is backgrounded for
          a long time. Keep wattsUp open during your ride.
        </Text>
      </View>
      <Pressable
        onPress={onDismiss}
        hitSlop={12}
        accessibilityRole="button"
        accessibilityLabel="Dismiss recording gap notice"
        style={styles.dismiss}
      >
        <Ionicons name="close" size={18} color={HUD.muted} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,107,61,0.35)',
    backgroundColor: 'rgba(255,107,61,0.12)',
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  body: {
    flex: 1,
    gap: 4,
  },
  kicker: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2,
    color: HUD.over,
    textTransform: 'uppercase',
  },
  message: {
    fontSize: 13,
    lineHeight: 18,
    color: HUD.text,
  },
  dismiss: {
    paddingTop: 2,
  },
});

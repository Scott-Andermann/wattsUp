import { Pressable, StyleSheet, Text, View } from 'react-native';

import { HUD, HUD_MONO } from '@/constants/hud';
import type { ExitReason } from '@/hooks/useRideSession';

type Props = {
  onExit: (reason: ExitReason) => void;
  onCancel: () => void;
};

/**
 * Asked before a ride is abandoned, because the rider's own reason outranks the
 * shortfall detector: "I have to go" clears a latch, "I'm cooked" sets one.
 * Answering is the only way out, so the ride is never labelled by guesswork.
 */
export function ExitPrompt({ onExit, onCancel }: Props) {
  return (
    <View style={styles.backdrop}>
      <View style={styles.sheet}>
        <Text style={styles.kicker}>Ending the ride</Text>
        <Text style={styles.title}>How are you calling it?</Text>

        <Pressable
          onPress={() => onExit('cooked')}
          accessibilityRole="button"
          style={styles.choice}
        >
          <Text style={styles.choiceTitle}>I&apos;m cooked</Text>
          <Text style={styles.choiceBody}>
            You emptied the tank. Recorded as a crack.
          </Text>
        </Pressable>

        <Pressable
          onPress={() => onExit('gotta-go')}
          accessibilityRole="button"
          style={styles.choice}
        >
          <Text style={styles.choiceTitle}>I have to go</Text>
          <Text style={styles.choiceBody}>
            Life got in the way. No penalty either way.
          </Text>
        </Pressable>

        <Pressable
          onPress={onCancel}
          accessibilityRole="button"
          style={styles.cancel}
          hitSlop={8}
        >
          <Text style={styles.cancelText}>Keep riding</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(7,8,10,0.88)',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  sheet: {
    borderRadius: 24,
    borderWidth: 1,
    borderColor: HUD.hairline,
    backgroundColor: HUD.cardTop,
    padding: 20,
    gap: 12,
  },
  kicker: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.5,
    color: HUD.muted,
    textTransform: 'uppercase',
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    letterSpacing: -0.4,
    color: HUD.text,
  },
  choice: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.10)',
    backgroundColor: 'rgba(255,255,255,0.05)',
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 3,
  },
  choiceTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: HUD.text,
  },
  choiceBody: {
    fontSize: 13,
    lineHeight: 18,
    color: HUD.muted,
  },
  cancel: {
    alignSelf: 'center',
    paddingVertical: 8,
  },
  cancelText: {
    fontFamily: HUD_MONO,
    fontSize: 12,
    letterSpacing: 1.4,
    color: HUD.accent,
    textTransform: 'uppercase',
  },
});

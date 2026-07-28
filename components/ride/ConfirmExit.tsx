import { Pressable, StyleSheet, Text, View } from 'react-native';

import { HUD, HUD_MONO } from '@/constants/hud';

/**
 * Asked before a free ride ends. Unlike `ExitPrompt` there is no reason to
 * collect: the rider's answer there exists only to set or clear a crack latch,
 * and a ride with no targets can never have latched one.
 */
export function ConfirmExit({
  onConfirm,
  onCancel,
}: {
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <View style={styles.backdrop}>
      <View style={styles.sheet}>
        <Text style={styles.kicker}>Ending the ride</Text>
        <Text style={styles.title}>End ride?</Text>
        <Text style={styles.body}>
          Your time, average power and matches are saved.
        </Text>

        <Pressable
          onPress={onConfirm}
          accessibilityRole="button"
          accessibilityLabel="End ride"
          style={styles.primary}
        >
          <Text style={styles.primaryText}>End ride</Text>
        </Pressable>

        <Pressable
          onPress={onCancel}
          accessibilityRole="button"
          accessibilityLabel="Keep riding"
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
  body: {
    fontSize: 13,
    lineHeight: 18,
    color: HUD.muted,
  },
  primary: {
    height: 54,
    borderRadius: 16,
    backgroundColor: HUD.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: {
    fontSize: 17,
    fontWeight: '700',
    color: HUD.ink,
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

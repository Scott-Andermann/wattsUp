import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { DevicesPanel } from '@/components/devices/DevicesPanel';
import { HUD, HUD_MONO } from '@/constants/hud';

type Props = {
  visible: boolean;
  onCancel: () => void;
};

export function ConnectTrainerModal({ visible, onCancel }: Props) {
  if (!visible) return null;

  return (
    <View style={styles.backdrop} accessibilityViewIsModal>
      <View style={styles.sheet}>
        <View style={styles.header}>
          <Text style={styles.kicker}>Before you ride</Text>
          <Text style={styles.title}>Connect your trainer</Text>
        </View>
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <DevicesPanel compact />
        </ScrollView>
        <Pressable
          onPress={onCancel}
          accessibilityRole="button"
          accessibilityLabel="Cancel"
          style={styles.cancel}
          hitSlop={8}
        >
          <Text style={styles.cancelText}>Cancel</Text>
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
    zIndex: 50,
  },
  sheet: {
    borderRadius: 24,
    borderWidth: 1,
    borderColor: HUD.hairline,
    backgroundColor: HUD.cardTop,
    padding: 20,
    gap: 12,
    maxHeight: '85%',
    overflow: 'hidden',
  },
  header: {
    gap: 4,
  },
  scroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  scrollContent: {
    flexGrow: 1,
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

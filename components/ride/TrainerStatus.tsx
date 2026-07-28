import { StyleSheet, Text, View } from 'react-native';

import { HUD, HUD_MONO } from '@/constants/hud';

export function statusColor(status: string): string {
  if (status === 'connected') return '#4ADE80';
  if (status === 'connecting' || status === 'scanning') return HUD.accent;
  return HUD.over;
}

/** The connection dot and device name shown in every ride HUD's header. */
export function TrainerStatus({
  status,
  label,
}: {
  status: string;
  label: string;
}) {
  return (
    <View style={styles.row}>
      <View style={[styles.dot, { backgroundColor: statusColor(status) }]} />
      <Text style={styles.text} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  text: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2.5,
    lineHeight: 15,
    color: HUD.muted,
    textTransform: 'uppercase',
  },
});

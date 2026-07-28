import { StyleSheet, Text, View } from 'react-native';

import { HUD, HUD_MONO } from '@/constants/hud';

/** One figure in a post-ride summary grid. Shared by both summaries. */
export function Stat({
  label,
  value,
  unit,
}: {
  label: string;
  value: string;
  unit?: string;
}) {
  return (
    <View style={styles.stat}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>
        {value}
        {unit ? <Text style={styles.unit}> {unit}</Text> : null}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  stat: {
    flexGrow: 1,
    flexBasis: '45%',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: HUD.hairline,
    backgroundColor: HUD.surface,
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  label: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2,
    color: HUD.muted,
    textTransform: 'uppercase',
  },
  value: {
    marginTop: 4,
    fontSize: 28,
    fontWeight: '700',
    color: HUD.text,
    fontVariant: ['tabular-nums'],
  },
  unit: {
    fontSize: 14,
    fontWeight: '400',
    color: HUD.muted,
  },
});

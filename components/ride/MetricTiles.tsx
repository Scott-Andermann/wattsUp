import { StyleSheet, View } from 'react-native';

import { HudTile } from '@/components/ride/HudTile';

/** The cadence and speed pair, sunken beneath the headline tiles. */
export function MetricTiles({
  cadence,
  speedKph,
}: {
  cadence?: number;
  speedKph?: number;
}) {
  return (
    <View style={styles.row}>
      <HudTile
        label="Cadence"
        value={cadence != null ? String(Math.round(cadence)) : '--'}
        unit="rpm"
        tone="sunken"
        size="lg"
        centered
      />
      <HudTile
        label="Speed"
        value={speedKph != null ? speedKph.toFixed(1) : '--'}
        unit="kph"
        tone="sunken"
        size="lg"
        centered
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: 12,
  },
});

import { StyleSheet, Text, View } from 'react-native';

import { HUD, HUD_MONO } from '@/constants/hud';

/** `surface` sits above the HUD card, `sunken` is cut into it. */
export type HudTileTone = 'surface' | 'sunken';
/** `share` takes an equal share of a fixed row; `grid` wraps in a summary grid. */
export type HudTileWidth = 'share' | 'grid';
/** The value type ramp: `md` is 28pt, `lg` is 30pt. */
export type HudTileSize = 'md' | 'lg';

type Props = {
  label: string;
  value: string;
  /** Rendered inline after the value, one space away, in the muted unit ramp. */
  unit?: string;
  /** Rendered on its own line beneath the value. */
  sub?: string;
  tone?: HudTileTone;
  width?: HudTileWidth;
  size?: HudTileSize;
  /** Centres the label and value instead of leaving them start-aligned. */
  centered?: boolean;
};

/**
 * The card shell and type ramp shared by every labelled figure in the ride
 * HUD — the headline `Tile`, the sunken `MetricTiles` pair, and the summary
 * grid's `Stat`. Those three differ only in fill, width behaviour, alignment,
 * value size and which trailing slot they use, so each of those is a prop here
 * and everything else is defined exactly once.
 */
export function HudTile({
  label,
  value,
  unit,
  sub,
  tone = 'surface',
  width = 'share',
  size = 'md',
  centered = false,
}: Props) {
  const valueStyle = [
    styles.value,
    size === 'lg' ? styles.valueLg : styles.valueMd,
  ];

  return (
    <View
      style={[
        styles.tile,
        tone === 'sunken' ? styles.sunken : styles.surface,
        width === 'grid' ? styles.grid : styles.share,
        centered ? styles.centered : null,
      ]}
    >
      <Text style={styles.label}>{label}</Text>
      {unit ? (
        // The value gets its own nested `Text` so it stays addressable on its
        // own; a bare string child would fuse with the unit into one run.
        <Text style={valueStyle}>
          <Text>{value}</Text>
          <Text style={styles.unit}>{` ${unit}`}</Text>
        </Text>
      ) : (
        <Text style={valueStyle}>{value}</Text>
      )}
      {sub ? <Text style={styles.sub}>{sub}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  tile: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: HUD.hairline,
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  surface: {
    backgroundColor: HUD.surface,
  },
  sunken: {
    backgroundColor: HUD.sunken,
  },
  share: {
    flex: 1,
  },
  grid: {
    flexGrow: 1,
    flexBasis: '45%',
  },
  centered: {
    alignItems: 'center',
  },
  label: {
    fontFamily: HUD_MONO,
    fontSize: 10,
    letterSpacing: 2,
    color: HUD.muted,
    textTransform: 'uppercase',
  },
  value: {
    fontWeight: '700',
    color: HUD.text,
    fontVariant: ['tabular-nums'],
  },
  valueMd: {
    marginTop: 4,
    fontSize: 28,
  },
  valueLg: {
    marginTop: 2,
    fontSize: 30,
  },
  unit: {
    fontSize: 14,
    fontWeight: '400',
    color: HUD.muted,
  },
  sub: {
    marginTop: 4,
    fontFamily: HUD_MONO,
    fontSize: 11,
    color: HUD.muted,
  },
});

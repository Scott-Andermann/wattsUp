import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, G } from 'react-native-svg';

import { HUD, HUD_MONO } from '@/constants/hud';

const SIZE = 280;
const STROKE = 14;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
/** On-screen points the 280-unit viewBox is scaled into. */
const RENDER_SIZE = 232;

type Props = {
  watts: number;
  target: number;
  /** Rendered instead of the number when the trainer has sent nothing yet. */
  live?: boolean;
};

/**
 * Power against target. The arc fills to target and turns orange past it, so
 * over- and under-shooting read differently at a glance from the saddle.
 */
export function PowerRing({ watts, target, live = true }: Props) {
  const ratio = watts / Math.max(target, 1);
  const progress = Math.min(ratio, 1) * CIRCUMFERENCE;
  const over = ratio > 1;
  // A zero-length dash still paints its round cap, which reads as a stray dot
  // at 12 o'clock whenever the rider is coasting.
  const showArc = progress > 0;

  return (
    <View style={styles.wrap}>
      <Svg viewBox={`0 0 ${SIZE} ${SIZE}`} style={StyleSheet.absoluteFill}>
        <G rotation={-90} origin={`${SIZE / 2}, ${SIZE / 2}`}>
          <Circle
            cx={SIZE / 2}
            cy={SIZE / 2}
            r={RADIUS}
            fill="none"
            stroke={HUD.track}
            strokeWidth={STROKE}
          />
          {showArc ? (
            <Circle
              cx={SIZE / 2}
              cy={SIZE / 2}
              r={RADIUS}
              fill="none"
              stroke={over ? HUD.over : HUD.accent}
              strokeWidth={STROKE}
              strokeLinecap="round"
              strokeDasharray={`${progress} ${CIRCUMFERENCE - progress}`}
            />
          ) : null}
          <Circle
            cx={SIZE / 2}
            cy={SIZE / 2}
            r={RADIUS - 22}
            fill="none"
            stroke="rgba(196,201,210,0.18)"
            strokeWidth={3}
            strokeDasharray="4 10"
          />
        </G>
      </Svg>

      <View style={styles.readout}>
        <Text style={styles.label}>POWER</Text>
        <Text style={styles.watts}>{live ? Math.round(watts) : '--'}</Text>
        <Text style={styles.target}>target {target} W</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    // Fixed rather than a percentage with aspectRatio: the box must be exactly
    // as tall as the artwork, or the ring floats in dead space. Held under the
    // SVG's own 280 units so the whole HUD fits a phone screen unscrolled.
    width: RENDER_SIZE,
    height: RENDER_SIZE,
    alignSelf: 'center',
  },
  readout: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontFamily: HUD_MONO,
    fontSize: 11,
    letterSpacing: 3,
    color: HUD.muted,
  },
  watts: {
    fontSize: 64,
    lineHeight: 70,
    fontWeight: '700',
    letterSpacing: -1,
    color: HUD.text,
    fontVariant: ['tabular-nums'],
  },
  target: {
    marginTop: 4,
    fontFamily: HUD_MONO,
    fontSize: 14,
    color: HUD.accent,
  },
});

import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, {
  Defs,
  LinearGradient,
  RadialGradient,
  Rect,
  Stop,
} from 'react-native-svg';

import { HUD } from '@/constants/hud';

/**
 * The dark bevelled panel every ride surface sits in: a glow falling away from
 * the top edge, plus the accent hairline across it.
 */
export function HudCard({ children }: { children: ReactNode }) {
  return (
    <View style={styles.card}>
      <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
        <Defs>
          <RadialGradient id="cardGlow" cx="50%" cy="-10%" rx="120%" ry="80%">
            <Stop offset="0" stopColor={HUD.cardTop} />
            <Stop offset="0.55" stopColor={HUD.bg} />
            <Stop offset="1" stopColor={HUD.bg} />
          </RadialGradient>
          <LinearGradient id="topEdge" x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor={HUD.accent} stopOpacity="0" />
            <Stop offset="0.5" stopColor={HUD.accent} stopOpacity="0.7" />
            <Stop offset="1" stopColor={HUD.accent} stopOpacity="0" />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#cardGlow)" />
        <Rect x="8%" y="0" width="84%" height="1" fill="url(#topEdge)" />
      </Svg>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: HUD.hairline,
    overflow: 'hidden',
  },
});

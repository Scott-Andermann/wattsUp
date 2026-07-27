import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { G, Path } from 'react-native-svg';
import { ThemedText } from './ThemedText';

interface GaugeProps {
  value: number;
  total: number;
  label: string;
  subLabel?: string;
  side: 'left' | 'right';
  color: string;
}

const GaugeComponent: React.FC<GaugeProps> = ({ value, total, label, subLabel, side, color }) => {
  const size = 180;
  const strokeWidth = 14;
  const radius = (size - strokeWidth) / 2;
  const center = size / 2;
  const percentage = Math.min(Math.max(value / total, 0), 1);

  const getPath = (p: number) => {
    // Start at bottom (90 degrees / PI / 2)
    // 90 deg in SVG (Y down) is (center, center + radius)
    const startAngle = Math.PI / 2;
    let endAngle;
    let sweepFlag;
    
    if (side === 'left') {
      // Goes from Bottom (90) -> Left (180) -> Top (270)
      // This is Clockwise (sweep 1) in SVG Y-down
      endAngle = startAngle + (p * Math.PI);
      sweepFlag = 1;
    } else {
      // Goes from Bottom (90) -> Right (0) -> Top (-90)
      // This is Counter-Clockwise (sweep 0) in SVG Y-down
      endAngle = startAngle - (p * Math.PI);
      sweepFlag = 0;
    }
    
    const startX = center + radius * Math.cos(startAngle);
    const startY = center + radius * Math.sin(startAngle);
    const endX = center + radius * Math.cos(endAngle);
    const endY = center + radius * Math.sin(endAngle);
    
    return `M ${startX} ${startY} A ${radius} ${radius} 0 0 ${sweepFlag} ${endX} ${endY}`;
  };

  const backgroundPath = getPath(1);
  const foregroundPath = getPath(percentage);

  return (
    <View style={styles.container}>
      <View style={[styles.svgWrapper, side === 'left' ? styles.leftWrapper : styles.rightWrapper]}>
        <Svg width={size} height={size}>
          <G>
            {/* Background Arc */}
            <Path
              d={backgroundPath}
              stroke="#222"
              strokeWidth={strokeWidth}
              fill="none"
              strokeLinecap="round"
            />
            {/* Foreground (Filled) Arc */}
            <Path
              d={foregroundPath}
              stroke={color}
              strokeWidth={strokeWidth}
              fill="none"
              strokeLinecap="round"
            />
          </G>
        </Svg>
      </View>
      <View style={[styles.textOverlay, side === 'left' ? styles.leftAlign : styles.rightAlign]}>
         <ThemedText style={styles.label}>{label}</ThemedText>
         <ThemedText type="title" style={styles.value}>{value}</ThemedText>
         {/* {subLabel && <ThemedText style={styles.subLabel}>{subLabel}</ThemedText>} */}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: 90, // Half of SVG size (180/2)
    height: 180,
    overflow: 'hidden',
  },
  svgWrapper: {
    width: 180,
    height: 180,
    position: 'absolute',
  },
  leftWrapper: {
    left: 0,
  },
  rightWrapper: {
    right: 0,
  },
  textOverlay: {
    position: 'absolute',
    height: '100%',
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  leftAlign: {
    paddingLeft: 15,
  },
  rightAlign: {
    paddingRight: 15,
  },
  label: {
    fontSize: 12,
    color: '#888',
    textTransform: 'uppercase',
    position: 'absolute',
    top: '30%',
    width: '100%',
    textAlign: 'center',
    letterSpacing: 1,
  },
  value: {
    fontSize: 28,
    fontWeight: '700',
  },
  subLabel: {
    fontSize: 12,
    color: '#666',
    marginTop: -2,
  }
});

export default GaugeComponent;

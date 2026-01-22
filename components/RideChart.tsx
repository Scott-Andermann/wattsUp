import React from 'react';
import { Dimensions, StyleSheet } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Polyline, Stop } from 'react-native-svg';
import { ThemedView } from './ThemedView';

interface ChartDataPoint {
  x: number;
  y: number;
}

interface RideChartProps {
  data: ChartDataPoint[];
  lineColor?: string;
  areaColor?: string;
  height?: number;
}

const RideChart: React.FC<RideChartProps> = ({ 
  data, 
  lineColor = '#00ff00', 
  areaColor = '#00ff00', 
  height = 200 
}) => {
  const screenWidth = Dimensions.get('window').width - 48; // Padding
  const width = screenWidth;
  
  if (data.length === 0) return null;

  const maxX = Math.max(...data.map(p => p.x));
  const maxY = Math.max(...data.map(p => p.y));

  const scaleX = (x: number) => (x / maxX) * width;
  const scaleY = (y: number) => height - (y / maxY) * height;

  const points = data.map(p => `${scaleX(p.x)},${scaleY(p.y)}`).join(' ');
  
  // Area Path
  const areaPath = `M 0,${height} ` + 
    data.map(p => `L ${scaleX(p.x)},${scaleY(p.y)}`).join(' ') + 
    ` L ${width},${height} Z`;

  return (
    <ThemedView style={[styles.container, { height }]}>
      <Svg width={width} height={height}>
        <Defs>
          <LinearGradient id="areaGradient" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={areaColor} stopOpacity="0.4" />
            <Stop offset="1" stopColor={areaColor} stopOpacity="0" />
          </LinearGradient>
        </Defs>
        
        {/* Area */}
        <Path d={areaPath} fill="url(#areaGradient)" />
        
        {/* Line */}
        <Polyline
          points={points}
          fill="none"
          stroke={lineColor}
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    </ThemedView>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: '#111',
    borderWidth: 1,
    borderColor: '#333',
  }
});

export default RideChart;

import React, { useMemo } from "react";
import Svg, { Line, Rect, Text as SvgText } from "react-native-svg";

import { HUD, HUD_MONO } from "@/constants/hud";
import { ZONE_COLORS } from "@/constants/zoneColors";
import type { RideSample } from "@/utilities/types";
import { classifyZone } from "@/workouts/zones";

/**
 * Ceiling on drawn columns. At 200 an hour of 1Hz riding keeps roughly
 * 18-second resolution, which is enough to see an interval block without the
 * trace turning into noise.
 */
export const MAX_TRACE_COLUMNS = 200;

/** Headroom above the ride's peak so the tallest column is not flush. */
export const PEAK_HEADROOM = 1.05;

/** One bucket of the ride, drawn from `y` down to the baseline. */
export interface TraceColumn {
  index: number;
  x: number;
  width: number;
  y: number;
  color: string;
}

export interface PowerTraceGeometry {
  columns: TraceColumn[];
  /** Tallest bucket mean, in watts. Zero when there is nothing to draw. */
  peakWatts: number;
  /** Null when FTP sits above the top of the chart. */
  ftpY: number | null;
}

const EMPTY: PowerTraceGeometry = { columns: [], peakWatts: 0, ftpY: null };

/**
 * Geometry for the recorded power trace. Pure, so the layout can be asserted
 * exactly in tests — the same split `CourseProfileChart` uses.
 *
 * Buckets carry the mean rather than the max of their samples. A max-per-bucket
 * silhouette preserves sprint spikes but reads as noise across a long ride, and
 * the tall spikes would flatten everything else against the baseline.
 */
export function powerTraceGeometry(
  samples: RideSample[],
  ftp: number,
  width: number,
  height: number,
): PowerTraceGeometry {
  if (samples.length === 0 || ftp <= 0) return EMPTY;

  const columnCount = Math.min(samples.length, MAX_TRACE_COLUMNS);
  const means: number[] = [];

  for (let i = 0; i < columnCount; i++) {
    const from = Math.floor((i * samples.length) / columnCount);
    const to = Math.floor(((i + 1) * samples.length) / columnCount);
    let sum = 0;
    for (let s = from; s < to; s++) sum += samples[s].watts;
    means.push(sum / (to - from));
  }

  const peakWatts = Math.max(...means);
  // A ride with no power at all has no vertical scale to draw against.
  if (peakWatts <= 0) return EMPTY;

  const scale = peakWatts * PEAK_HEADROOM;
  const yFor = (watts: number) => height - (watts / scale) * height;
  const columnWidth = width / columnCount;

  const columns = means.map((mean, index) => ({
    index,
    x: index * columnWidth,
    width: columnWidth,
    y: yFor(mean),
    color: ZONE_COLORS[classifyZone((mean / ftp) * 100)],
  }));

  return { columns, peakWatts, ftpY: ftp < scale ? yFor(ftp) : null };
}

interface Props {
  samples: RideSample[];
  ftp: number;
  width?: number;
  height?: number;
}

export function PowerTraceChart({
  samples,
  ftp,
  width = 320,
  height = 140,
}: Props) {
  const { columns, ftpY } = useMemo(
    () => powerTraceGeometry(samples, ftp, width, height),
    [samples, ftp, width, height],
  );

  if (columns.length === 0) return null;

  return (
    <Svg width={width} height={height} testID="power-trace-chart">
      {columns.map((column) => (
        <Rect
          key={column.index}
          testID={`trace-column-${column.index}`}
          x={column.x}
          y={column.y}
          // +1 closes the sub-pixel seam between neighbouring columns.
          width={column.width + 1}
          height={height - column.y}
          fill={column.color}
        />
      ))}

      {ftpY !== null ? (
        <>
          <Line
            testID="power-trace-ftp"
            x1={0}
            y1={ftpY}
            x2={width}
            y2={ftpY}
            stroke={HUD.text}
            strokeWidth={1}
            strokeDasharray="4 4"
            opacity={0.5}
          />
          <SvgText
            x={4}
            // Clamped so the label never clips off the top of the chart.
            y={Math.max(10, ftpY - 4)}
            fill={HUD.muted}
            fontSize={9}
            fontFamily={HUD_MONO}
          >
            {`FTP ${ftp}`}
          </SvgText>
        </>
      ) : null}
    </Svg>
  );
}

export default PowerTraceChart;

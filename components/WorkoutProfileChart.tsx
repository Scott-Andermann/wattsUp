import React, { useMemo } from "react";
import Svg, { Polygon } from "react-native-svg";

import { ZONE_COLORS } from "@/constants/zoneColors";
import { resolveWatts } from "@/workouts/expand";
import type { RideInterval } from "@/workouts/types";
import { classifyZone, type Zone } from "@/workouts/zones";

/** Headroom above the workout's peak target so the tallest bar is not flush. */
const PEAK_HEADROOM = 1.05;

export interface ProfileBlock {
  id: string;
  x: number;
  width: number;
  yStart: number;
  yEnd: number;
  zone: Zone;
}

/**
 * Geometry for the stepped profile, in SVG coordinates (y measured from the
 * top). A ramp slopes between `yStart` and `yEnd`; a constant interval has them
 * equal. Pure, so the layout can be asserted exactly in tests.
 */
export function profileBlocks(
  intervals: RideInterval[],
  ftp: number,
  width: number,
  height: number
): ProfileBlock[] {
  const totalSec = intervals.reduce((acc, i) => acc + i.duration, 0);
  if (totalSec <= 0) return [];

  const peakW = intervals.reduce((peak, interval) => {
    const { startW, endW } = resolveWatts(interval, ftp);
    return Math.max(peak, startW, endW);
  }, 1);

  const yFor = (watts: number) => height - (watts / (peakW * PEAK_HEADROOM)) * height;

  const blocks: ProfileBlock[] = [];
  let x = 0;

  for (const interval of intervals) {
    const { startW, endW } = resolveWatts(interval, ftp);
    const blockWidth = (interval.duration / totalSec) * width;

    blocks.push({
      id: interval.id,
      x,
      width: blockWidth,
      yStart: yFor(startW),
      yEnd: yFor(endW),
      zone: classifyZone((((startW + endW) / 2) / ftp) * 100),
    });

    x += blockWidth;
  }

  return blocks;
}

interface Props {
  intervals: RideInterval[];
  ftp: number;
  width?: number;
  height?: number;
}

export function WorkoutProfileChart({ intervals, ftp, width = 320, height = 120 }: Props) {
  const blocks = useMemo(
    () => profileBlocks(intervals, ftp, width, height),
    [intervals, ftp, width, height]
  );

  if (blocks.length === 0) return null;

  return (
    <Svg width={width} height={height} testID="workout-profile-chart">
      {blocks.map((block) => (
        <Polygon
          key={block.id}
          testID={`profile-block-${block.id}`}
          points={[
            `${block.x},${height}`,
            `${block.x},${block.yStart}`,
            `${block.x + block.width},${block.yEnd}`,
            `${block.x + block.width},${height}`,
          ].join(" ")}
          fill={ZONE_COLORS[block.zone]}
        />
      ))}
    </Svg>
  );
}

export default WorkoutProfileChart;

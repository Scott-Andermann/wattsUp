import React, { useMemo } from "react";
import Svg, { Circle, Polygon } from "react-native-svg";

import { gradeColor } from "@/constants/gradeColors";
import { HUD } from "@/constants/hud";
import { courseTotalDistanceM } from "@/game/courseTracker";
import type { ExpandedSegment } from "@/utilities/types";

/** One segment drawn as a sloped block, in SVG coordinates (y from the top). */
export interface ProfileBand {
  index: number;
  x: number;
  width: number;
  yStart: number;
  yEnd: number;
  color: string;
}

export interface CourseProfileGeometry {
  bands: ProfileBand[];
  totalDistanceM: number;
}

/**
 * Geometry for the elevation profile. Pure, so the layout can be asserted
 * exactly in tests — the same split `WorkoutProfileChart` uses.
 *
 * The vertical axis is scaled to the course's own elevation range rather than
 * to an absolute one, so a rolling course and an alpine climb both fill the
 * chart. A dead-flat course has no range at all, hence the `|| 1` guard.
 */
export function courseProfileGeometry(
  segments: ExpandedSegment[],
  width: number,
  height: number,
): CourseProfileGeometry {
  const totalDistanceM = courseTotalDistanceM(segments);
  if (segments.length === 0 || totalDistanceM <= 0) {
    return { bands: [], totalDistanceM };
  }

  // Cumulative elevation at every boundary, including the start line.
  const elevations: number[] = [0];
  let elevation = 0;
  for (const segment of segments) {
    elevation += segment.distanceM * (segment.gradePct / 100);
    elevations.push(elevation);
  }

  const min = Math.min(...elevations);
  const max = Math.max(...elevations);
  const span = max - min || 1;
  const yFor = (value: number) => height - ((value - min) / span) * height;

  const bands = segments.map((segment, index) => ({
    index,
    x: (segment.startDistanceM / totalDistanceM) * width,
    width: (segment.distanceM / totalDistanceM) * width,
    yStart: yFor(elevations[index]),
    yEnd: yFor(elevations[index + 1]),
    color: gradeColor(segment.gradePct),
  }));

  return { bands, totalDistanceM };
}

export function markerX(
  distanceM: number,
  totalDistanceM: number,
  width: number,
): number {
  if (totalDistanceM <= 0) return 0;
  const clamped = Math.max(0, Math.min(distanceM, totalDistanceM));
  return (clamped / totalDistanceM) * width;
}

interface Props {
  segments: ExpandedSegment[];
  /** Omit to render the profile without a rider marker. */
  distanceM?: number;
  width?: number;
  height?: number;
}

export function CourseProfileChart({
  segments,
  distanceM,
  width = 320,
  height = 110,
}: Props) {
  const { bands, totalDistanceM } = useMemo(
    () => courseProfileGeometry(segments, width, height),
    [segments, width, height],
  );

  if (bands.length === 0) return null;

  return (
    <Svg width={width} height={height} testID="course-profile-chart">
      {bands.map((band) => (
        <Polygon
          key={band.index}
          testID={`profile-band-${band.index}`}
          points={[
            `${band.x},${height}`,
            `${band.x},${band.yStart}`,
            `${band.x + band.width},${band.yEnd}`,
            `${band.x + band.width},${height}`,
          ].join(" ")}
          fill={band.color}
        />
      ))}

      {distanceM !== undefined ? (
        <Circle
          testID="course-profile-marker"
          cx={markerX(distanceM, totalDistanceM, width)}
          cy={height / 2}
          r={5}
          fill={HUD.text}
          stroke={HUD.ink}
          strokeWidth={2}
        />
      ) : null}
    </Svg>
  );
}

export default CourseProfileChart;

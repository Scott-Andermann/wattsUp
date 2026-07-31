import React, { useMemo } from "react";
import Svg, {
  Circle,
  ClipPath,
  Defs,
  G,
  Path,
  Rect,
} from "react-native-svg";

import { gradeColor } from "@/constants/gradeColors";
import { HUD } from "@/constants/hud";
import { courseTotalDistanceM } from "@/game/courseTracker";
import type { ExpandedSegment } from "@/utilities/types";

/** Softens grade kinks in the silhouette without changing segment geometry. */
const PROFILE_CORNER_RADIUS = 12;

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

/**
 * Closed SVG path for the area under the elevation ridge. Interior kinks are
 * filleted with quadratic curves so the silhouette reads rounded while band
 * endpoints (and therefore the course profile) stay fixed.
 */
export function roundedProfilePath(
  bands: ProfileBand[],
  height: number,
  radius: number,
): string {
  if (bands.length === 0) return "";

  const ridge: { x: number; y: number }[] = [
    { x: bands[0].x, y: bands[0].yStart },
    ...bands.map((band) => ({ x: band.x + band.width, y: band.yEnd })),
  ];
  const last = ridge[ridge.length - 1];

  const parts: string[] = [
    `M ${bands[0].x} ${height}`,
    `L ${ridge[0].x} ${ridge[0].y}`,
  ];

  if (radius <= 0 || ridge.length < 3) {
    for (let i = 1; i < ridge.length; i++) {
      parts.push(`L ${ridge[i].x} ${ridge[i].y}`);
    }
  } else {
    for (let i = 1; i < ridge.length - 1; i++) {
      const prev = ridge[i - 1];
      const curr = ridge[i];
      const next = ridge[i + 1];

      const toPrevX = prev.x - curr.x;
      const toPrevY = prev.y - curr.y;
      const toNextX = next.x - curr.x;
      const toNextY = next.y - curr.y;
      const distPrev = Math.hypot(toPrevX, toPrevY);
      const distNext = Math.hypot(toNextX, toNextY);
      if (distPrev === 0 || distNext === 0) {
        parts.push(`L ${curr.x} ${curr.y}`);
        continue;
      }

      const cornerR = Math.min(radius, distPrev / 2, distNext / 2);
      const beforeX = curr.x + (toPrevX / distPrev) * cornerR;
      const beforeY = curr.y + (toPrevY / distPrev) * cornerR;
      const afterX = curr.x + (toNextX / distNext) * cornerR;
      const afterY = curr.y + (toNextY / distNext) * cornerR;

      parts.push(`L ${beforeX} ${beforeY}`);
      parts.push(`Q ${curr.x} ${curr.y} ${afterX} ${afterY}`);
    }
    parts.push(`L ${last.x} ${last.y}`);
  }

  parts.push(`L ${last.x} ${height}`, "Z");
  return parts.join(" ");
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

  const clipPath = useMemo(
    () => roundedProfilePath(bands, height, PROFILE_CORNER_RADIUS),
    [bands, height],
  );

  if (bands.length === 0) return null;

  return (
    <Svg width={width} height={height} testID="course-profile-chart">
      <Defs>
        <ClipPath id="course-profile-silhouette">
          <Path d={clipPath} />
        </ClipPath>
      </Defs>

      <G clipPath="url(#course-profile-silhouette)">
        {bands.map((band) => (
          <Rect
            key={band.index}
            testID={`profile-band-${band.index}`}
            x={band.x}
            y={0}
            width={band.width}
            height={height}
            fill={band.color}
          />
        ))}
      </G>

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

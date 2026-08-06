import React, { useMemo } from "react";
import Svg, { Circle, Path } from "react-native-svg";

import { HUD } from "@/constants/hud";
import { routeBounds, routePointAt, routeSlice } from "@/courses/route/lookup";
import { simplifyIndices, type Point2 } from "@/courses/route/simplify";
import type { RoutePoint } from "@/utilities/types";

/** Half the follow window, along the route. The one tuning knob. */
export const FOLLOW_RADIUS_M = 2000;

/** Max deviation, in pixels, when thinning a route for the renderer. */
export const DISPLAY_TOLERANCE_PX = 0.5;

/** Keeps the stroke and the marker off the frame edge. */
const PADDING_PX = 6;

export interface MapGeometry {
  /** SVG path of the visible line. Empty when there is nothing to draw. */
  path: string;
  marker: { x: number; y: number } | null;
}

export interface MapProjection {
  /** SVG path of the visible line. Empty when there is nothing to draw. */
  path: string;
  /** Places any point on the same plane the path was drawn on. */
  project: (point: { lat: number; lon: number }) => Point2;
}

/**
 * The expensive half: fit the route to the frame and draw it.
 *
 * Separate from the marker because the two change on different clocks. The path
 * depends only on the points and the frame, while the marker moves every tick —
 * and at the 30,000-point cap, re-projecting and re-thinning the whole route
 * once a second costs tens of milliseconds on the same thread as the reducer
 * and the BLE callbacks. The component memoises this on the points alone.
 *
 * Whole-route and follow views both call this and differ only in which points
 * they hand it, so there is no mode flag and no branch here. Thinning runs
 * either way: on a whole route it is what keeps tens of thousands of path
 * commands away from `react-native-svg`, and on a 4 km slice it costs nothing
 * because almost every point already survives.
 */
export function courseMapProjection(
  points: RoutePoint[],
  width: number,
  height: number,
): MapProjection {
  const bounds = routeBounds(points);
  if (!bounds || points.length < 2) {
    return { path: "", project: () => ({ x: 0, y: 0 }) };
  }

  // Equirectangular about the visible mid-latitude. Longitude is scaled by
  // cos(lat) so a route is not stretched east-west away from the equator.
  const midLat = (bounds.minLat + bounds.maxLat) / 2;
  const lonScale = Math.cos((midLat * Math.PI) / 180);

  const spanX = (bounds.maxLon - bounds.minLon) * lonScale;
  const spanY = bounds.maxLat - bounds.minLat;

  // Clamped, because a frame narrower than its own padding would otherwise
  // give a negative span and flip the route inside out.
  const innerW = Math.max(0, width - PADDING_PX * 2);
  const innerH = Math.max(0, height - PADDING_PX * 2);

  // One scale for both axes, so the route keeps its real shape. A dead-straight
  // route has no span on one axis at all, hence the guards and the fallback.
  const fitted = Math.min(
    spanX > 0 ? innerW / spanX : Infinity,
    spanY > 0 ? innerH / spanY : Infinity,
  );
  const scale = Number.isFinite(fitted) ? fitted : 1;

  const offsetX = PADDING_PX + (innerW - spanX * scale) / 2;
  const offsetY = PADDING_PX + (innerH - spanY * scale) / 2;

  const project = (point: { lat: number; lon: number }): Point2 => ({
    x: offsetX + (point.lon - bounds.minLon) * lonScale * scale,
    // SVG y grows downward, so subtract from the top to put north up.
    y: offsetY + (bounds.maxLat - point.lat) * scale,
  });

  const projected = points.map(project);
  const kept = simplifyIndices(projected, DISPLAY_TOLERANCE_PX);

  const path = kept
    .map((index, i) => {
      const { x, y } = projected[index];
      return `${i === 0 ? "M" : "L"} ${x.toFixed(2)} ${y.toFixed(2)}`;
    })
    .join(" ");

  return { path, project };
}

/**
 * Geometry for the route map. Pure, so the layout can be asserted exactly in
 * tests — the same split `CourseProfileChart` uses.
 *
 * Path and marker in one call, for a caller that recomputes both together. The
 * component does not: it memoises the two halves separately, because only the
 * marker changes as the rider moves.
 */
export function courseMapGeometry(
  points: RoutePoint[],
  distanceM: number | undefined,
  width: number,
  height: number,
): MapGeometry {
  const { path, project } = courseMapProjection(points, width, height);
  if (path === "") return { path: "", marker: null };

  const at = distanceM === undefined ? null : routePointAt(points, distanceM);

  return { path, marker: at ? project(at) : null };
}

interface Props {
  route: RoutePoint[];
  /** Omit to draw the route with no rider on it. */
  distanceM?: number;
  /** Metres either side of the rider. Omit to draw the whole route. */
  followRadiusM?: number;
  width?: number;
  height?: number;
}

export function CourseMap({
  route,
  distanceM,
  followRadiusM,
  width = 300,
  height = 90,
}: Props) {
  const visible = useMemo(
    () =>
      followRadiusM !== undefined && distanceM !== undefined
        ? routeSlice(route, distanceM, followRadiusM)
        : route,
    [route, distanceM, followRadiusM],
  );

  // Two memos, not one: the path is invariant while the rider moves along it,
  // and re-fitting a 30,000-point route every tick to shift a dot is the one
  // avoidable cost on this screen.
  const { path, project } = useMemo(
    () => courseMapProjection(visible, width, height),
    [visible, width, height],
  );

  const marker = useMemo(() => {
    if (path === "" || distanceM === undefined) return null;
    const at = routePointAt(visible, distanceM);
    return at ? project(at) : null;
  }, [visible, distanceM, path, project]);

  if (path === "") return null;

  return (
    <Svg width={width} height={height} testID="course-map">
      <Path
        d={path}
        fill="none"
        stroke={HUD.muted}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {marker ? (
        <Circle
          testID="course-map-marker"
          cx={marker.x}
          cy={marker.y}
          r={5}
          fill={HUD.accent}
          stroke={HUD.ink}
          strokeWidth={2}
        />
      ) : null}
    </Svg>
  );
}

export default CourseMap;

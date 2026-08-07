import React, { useMemo } from "react";
import Svg, { Circle, G, Path } from "react-native-svg";

import { HUD } from "@/constants/hud";
import { STRETCH_COLORS } from "@/constants/gradeColors";
import { routeBounds, routePointAt, routeSlice } from "@/courses/route/lookup";
import { simplifyIndices, type Point2 } from "@/courses/route/simplify";
import type { KeyStretch, RoutePoint } from "@/utilities/types";
import CheckeredFlag from "@/assets/images/svg/CheckeredFlag";

/** Half the follow window, along the route. The one tuning knob. */
export const FOLLOW_RADIUS_M = 2000;

/** Max deviation, in pixels, when thinning a route for the renderer. */
export const DISPLAY_TOLERANCE_PX = 0.5;

/** Pixel interval between direction chevrons along the drawn route. */
export const CHEVRON_INTERVAL_PX = 50;

/** Keeps the stroke and the marker off the frame edge. */
const PADDING_PX = 6;

/** Height of the finish flag, in frame pixels. */
const FINISH_FLAG_PX = 16;

/** A drawn corner of the line, tagged with how far along the route it sits. */
export interface MapVertex extends Point2 {
  distanceM: number;
}

export interface MapGeometry {
  /** SVG path of the visible line. Empty when there is nothing to draw. */
  path: string;
  /** SVG path of the stretch already ridden. Empty before the rider moves. */
  donePath: string;
  marker: { x: number; y: number } | null;
}

export interface MapProjection {
  /** SVG path of the visible line. Empty when there is nothing to draw. */
  path: string;
  /** The corners `path` was drawn through, in order. */
  vertices: MapVertex[];
  /** Places any point on the same plane the path was drawn on. */
  project: (point: { lat: number; lon: number }) => Point2;
}

const svgPath = (points: Point2[]): string =>
  points.length < 2
    ? ""
    : points
        .map(
          ({ x, y }, i) =>
            `${i === 0 ? "M" : "L"} ${x.toFixed(2)} ${y.toFixed(2)}`,
        )
        .join(" ");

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
    return { path: "", vertices: [], project: () => ({ x: 0, y: 0 }) };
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

  const vertices = kept.map((index) => ({
    ...projected[index],
    distanceM: points[index].distanceM,
  }));

  return { path: svgPath(vertices), vertices, project };
}

/**
 * The ridden stretch, as the drawn line cut at the rider.
 *
 * Cut from the corners the line was already drawn through rather than
 * re-projecting and re-thinning the route behind the rider. That is what keeps
 * the yellow exactly on top of the grey — an independently simplified prefix
 * would pick its own corners and drift off the line — and it is why this can
 * run every tick where the projection cannot.
 */
export function riddenPath(
  vertices: MapVertex[],
  rider: Point2 | null,
  distanceM: number | undefined,
): string {
  if (rider === null || distanceM === undefined) return "";

  // Strictly before the rider, so a rider sitting on a corner does not get that
  // corner twice — the interpolated rider point stands in for it.
  const ridden = vertices.filter((vertex) => vertex.distanceM < distanceM);

  return svgPath([...ridden, rider]);
}

/**
 * One key stretch, as a cut of the drawn line.
 *
 * Cut from the corners the line was already drawn through, for the same reason
 * `riddenPath` is: a highlight simplified on its own would pick its own corners
 * and drift off the road underneath it. The two endpoints are interpolated so
 * the colour begins and ends exactly where the stretch does rather than at the
 * nearest stored point.
 */
export function stretchPath(
  vertices: MapVertex[],
  from: Point2 | null,
  to: Point2 | null,
  startM: number,
  endM: number,
): string {
  if (from === null || to === null || endM <= startM) return "";

  const middle = vertices.filter(
    (vertex) => vertex.distanceM > startM && vertex.distanceM < endM,
  );

  return svgPath([from, ...middle, to]);
}

/**
 * Direction chevron positions on the drawn line.
 *
 * Walks the already-thinned vertices and places a chevron every intervalPx
 * pixels, rotated to match the local tangent. The first chevron sits intervalPx
 * from the start. When the remaining tail after the last full interval is at
 * least half an interval, one more chevron lands at the very end so the route
 * doesn't look unfinished.
 */
export function chevronPoints(
  vertices: MapVertex[],
  intervalPx: number,
): { x: number; y: number; angle: number }[] {
  if (vertices.length < 2) return [];

  let totalPx = 0;
  for (let i = 1; i < vertices.length; i++) {
    const dx = vertices[i].x - vertices[i - 1].x;
    const dy = vertices[i].y - vertices[i - 1].y;
    totalPx += Math.sqrt(dx * dx + dy * dy);
  }

  if (totalPx < intervalPx / 2) return [];

  const results: { x: number; y: number; angle: number }[] = [];
  let accumulated = 0;
  let nextChevron = intervalPx;

  for (let i = 1; i < vertices.length; i++) {
    const dx = vertices[i].x - vertices[i - 1].x;
    const dy = vertices[i].y - vertices[i - 1].y;
    const segLen = Math.sqrt(dx * dx + dy * dy);
    const segEnd = accumulated + segLen;
    const angle = (Math.atan2(dy, dx) * 180) / Math.PI;

    while (nextChevron <= segEnd) {
      const t = (nextChevron - accumulated) / segLen;
      results.push({
        x: vertices[i - 1].x + dx * t,
        y: vertices[i - 1].y + dy * t,
        angle,
      });
      nextChevron += intervalPx;
    }

    accumulated = segEnd;
  }

  const lastPlacedAt = nextChevron - intervalPx;
  if (totalPx - lastPlacedAt >= intervalPx / 2) {
    const i = vertices.length - 1;
    const dx = vertices[i].x - vertices[i - 1].x;
    const dy = vertices[i].y - vertices[i - 1].y;
    results.push({
      x: vertices[i].x,
      y: vertices[i].y,
      angle: (Math.atan2(dy, dx) * 180) / Math.PI,
    });
  }

  return results;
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
  const { path, vertices, project } = courseMapProjection(
    points,
    width,
    height,
  );
  if (path === "") return { path: "", donePath: "", marker: null };

  const at = distanceM === undefined ? null : routePointAt(points, distanceM);
  const marker = at ? project(at) : null;

  return { path, donePath: riddenPath(vertices, marker, distanceM), marker };
}

interface Props {
  route: RoutePoint[];
  /** Omit to draw the route with no rider on it. */
  distanceM?: number;
  /** Metres either side of the rider. Omit to draw the whole route. */
  followRadiusM?: number;
  /** Key stretches to paint on the line. Omit to draw the road plain. */
  stretches?: KeyStretch[];
  width?: number;
  height?: number;
}

export function CourseMap({
  route,
  distanceM,
  followRadiusM,
  stretches,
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

  // Split memos, not one: the path is invariant while the rider moves along it,
  // and re-fitting a 30,000-point route every tick to shift a dot is the one
  // avoidable cost on this screen. Only the marker and the ridden cut of the
  // line — both O(drawn corners) — recompute per tick.
  const { path, vertices, project } = useMemo(
    () => courseMapProjection(visible, width, height),
    [visible, width, height],
  );

  const marker = useMemo(() => {
    if (path === "" || distanceM === undefined) return null;
    const at = routePointAt(visible, distanceM);
    return at ? project(at) : null;
  }, [visible, distanceM, path, project]);

  const donePath = useMemo(
    () => riddenPath(vertices, marker, distanceM),
    [vertices, marker, distanceM],
  );

  const directionChevrons = useMemo(
    () => chevronPoints(vertices, CHEVRON_INTERVAL_PX),
    [vertices],
  );

  // With a rider on the line, show only the stretch they are in and the one
  // they are riding towards. The HUD grade readout already says where they
  // are, and a handful of coloured bands already tells enough of the story
  // without painting every stretch at once.
  //
  // With no rider — the course-detail preview — there is nothing for
  // "current" and "next" to denote, so paint them all. The absence of a
  // distance is the signal rather than a flag, because a flag would let a
  // caller ask for a lookahead with no rider to look ahead from.
  const highlights = useMemo(() => {
    if (path === "" || stretches === undefined || stretches.length === 0) {
      return [];
    }

    const firstM = vertices[0].distanceM;
    const lastM = vertices[vertices.length - 1].distanceM;

    // Bound to a const so the narrowing below survives into the callbacks —
    // a destructured prop is a parameter binding, and TypeScript drops
    // narrowing on those inside a closure.
    const rider = distanceM;

    const picked =
      rider === undefined
        ? stretches
        : [
            stretches.find(
              (s) =>
                rider >= s.startDistanceM &&
                rider < s.startDistanceM + s.distanceM,
            ),
            stretches.find((s) => s.startDistanceM > rider),
          ].filter((s): s is KeyStretch => s !== undefined);

    return picked.flatMap((stretch) => {
      const startM = Math.max(firstM, stretch.startDistanceM);
      const endM = Math.min(lastM, stretch.startDistanceM + stretch.distanceM);
      if (endM <= startM) return [];

      const from = routePointAt(visible, startM);
      const to = routePointAt(visible, endM);
      const d = stretchPath(
        vertices,
        from ? project(from) : null,
        to ? project(to) : null,
        startM,
        endM,
      );

      return d === "" ? [] : [{ id: stretch.id, kind: stretch.kind, d }];
    });
  }, [visible, vertices, project, path, stretches, distanceM]);

  // Only when the end of the route is actually on screen: a follow window drawn
  // mid-course ends at the edge of the slice, not at the finish.
  const finish = useMemo(() => {
    const last = visible[visible.length - 1];
    const end = route[route.length - 1];
    if (path === "" || !last || !end || last.distanceM !== end.distanceM) {
      return null;
    }
    return project(last);
  }, [visible, route, path, project]);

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

      {directionChevrons.length > 0 && (
        <G testID="course-map-direction">
          {directionChevrons.map((chevron, i) => (
            <Path
              key={i}
              testID={`direction-chevron-${i}`}
              d="M -3 4 L 0 0 L -3 -4"
              fill="none"
              stroke={HUD.muted}
              strokeWidth={1}
              strokeLinecap="round"
              strokeLinejoin="round"
              transform={`translate(${chevron.x.toFixed(2)},${chevron.y.toFixed(2)}) rotate(${chevron.angle.toFixed(2)})`}
            />
          ))}
        </G>
      )}

      {donePath === "" ? null : (
        <Path
          testID="course-map-done"
          d={donePath}
          fill="none"
          stroke={HUD.accent}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}

      {highlights.map((highlight) => (
        <Path
          key={highlight.id}
          testID={`course-map-stretch-${highlight.id}`}
          d={highlight.d}
          fill="none"
          stroke={STRETCH_COLORS[highlight.kind]}
          strokeWidth={3}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}

      {finish ? (
        <CheckeredFlag
          testID="course-map-finish"
          x={finish.x}
          y={finish.y}
          size={FINISH_FLAG_PX}
          fill={HUD.text}
        />
      ) : null}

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

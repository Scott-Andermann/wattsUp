import { cumulativeDistanceM, type TrackPoint } from "@/courses/gpx/geo";
import {
  MAX_ROUTE_POINTS,
  ROUTE_SIMPLIFY_TOLERANCE_M,
  simplifyWithin,
  type Point2,
} from "@/courses/route/simplify";
import type { RoutePoint } from "@/utilities/types";

/** Metres per degree of latitude at the IUGG mean Earth radius. */
const M_PER_DEG_LAT = 111194.9;

/**
 * Project onto a local flat plane in metres, so the simplifier's tolerance is
 * in metres too.
 *
 * Longitude is scaled by the cosine of the route's own mid latitude. Holding
 * that constant across one route costs far less than the 2 m tolerance even on
 * a long north-south ride, and it is what stops a route at high latitude from
 * being sheared east-west before the simplifier ever sees it.
 */
const project = (points: TrackPoint[]): Point2[] => {
  const midLat =
    points.reduce((sum, point) => sum + point.lat, 0) / points.length;
  const lonScale = Math.cos((midLat * Math.PI) / 180);

  return points.map((point) => ({
    x: point.lon * M_PER_DEG_LAT * lonScale,
    y: point.lat * M_PER_DEG_LAT,
  }));
};

export interface RouteBuild {
  route: RoutePoint[];
  /** The tolerance actually used. Above the default when the point cap bit. */
  toleranceUsedM: number;
}

/**
 * A parsed GPX track to the route stored on the course.
 *
 * Survivors keep the cumulative distance they had in the raw track rather than
 * being remeasured along the simplified line, which would be shorter. That is
 * what makes `route.at(-1).distanceM` agree with the course's own total, and
 * lets the reducer's virtual distance index the route with no rescaling.
 */
export function toRoute(points: TrackPoint[]): RouteBuild {
  const cumulative = cumulativeDistanceM(points);
  const { indices, toleranceUsed } = simplifyWithin(
    project(points),
    ROUTE_SIMPLIFY_TOLERANCE_M,
    MAX_ROUTE_POINTS,
  );

  return {
    route: indices.map((index) => ({
      lat: points[index].lat,
      lon: points[index].lon,
      eleM: points[index].eleM,
      distanceM: cumulative[index],
    })),
    toleranceUsedM: toleranceUsed,
  };
}

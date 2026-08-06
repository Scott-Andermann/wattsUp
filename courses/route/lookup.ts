import type { RoutePoint } from "@/utilities/types";

/** The latitude and longitude extent of a route, for fitting it to a box. */
export interface RouteBounds {
  minLat: number;
  maxLat: number;
  minLon: number;
  maxLon: number;
}

/** Index of the last point at or before `distanceM`. */
const indexAt = (route: RoutePoint[], distanceM: number): number => {
  let low = 0;
  let high = route.length - 1;

  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (route[mid].distanceM <= distanceM) low = mid;
    else high = mid - 1;
  }

  return low;
};

const interpolate = (
  a: RoutePoint,
  b: RoutePoint,
  distanceM: number,
): RoutePoint => {
  const span = b.distanceM - a.distanceM;
  // Two trackpoints can share a distance when a GPX repeats a position.
  const t = span <= 0 ? 0 : (distanceM - a.distanceM) / span;

  return {
    lat: a.lat + t * (b.lat - a.lat),
    lon: a.lon + t * (b.lon - a.lon),
    eleM: a.eleM + t * (b.eleM - a.eleM),
    distanceM,
  };
};

/**
 * Where the rider is, for a distance along the course.
 *
 * Clamped at both ends: the reducer clamps its own distance to the course
 * total, and a finishing tick that overshoots should put the marker on the
 * finish rather than off the end of the line.
 */
export function routePointAt(
  route: RoutePoint[],
  distanceM: number,
): RoutePoint | null {
  if (route.length === 0) return null;

  const first = route[0];
  const last = route[route.length - 1];
  if (distanceM <= first.distanceM) return { ...first };
  if (distanceM >= last.distanceM) return { ...last };

  const index = indexAt(route, distanceM);
  return interpolate(route[index], route[index + 1], distanceM);
}

/**
 * The stretch of route within `radiusM` either side of the rider, along the
 * road rather than as the crow flies.
 *
 * Arc length is the right primitive here: it yields one contiguous run, and it
 * does not drag in a switchback that happens to pass a few hundred metres away.
 * The two endpoints are interpolated so the window edge sits exactly where it
 * should, which is what keeps the view's scale steady as the rider moves
 * between stored points. Near either end the window truncates rather than
 * sliding, so the marker sits off-centre and honestly shows the rider is close
 * to the start or the finish.
 */
export function routeSlice(
  route: RoutePoint[],
  centreM: number,
  radiusM: number,
): RoutePoint[] {
  if (route.length === 0) return [];

  const startM = Math.max(route[0].distanceM, centreM - radiusM);
  const endM = Math.min(route[route.length - 1].distanceM, centreM + radiusM);

  const head = routePointAt(route, startM)!;
  const tail = routePointAt(route, endM)!;
  if (endM <= startM) return [head];

  // Linear over the whole route rather than a second binary search. At the
  // scale this runs — tens of thousands of points, once per rendered frame —
  // the scan is microseconds, and it cannot get an endpoint boundary wrong.
  const middle = route.filter(
    (point) => point.distanceM > startM && point.distanceM < endM,
  );

  return [head, ...middle, tail];
}

export function routeBounds(route: RoutePoint[]): RouteBounds | null {
  if (route.length === 0) return null;

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;

  for (const point of route) {
    if (point.lat < minLat) minLat = point.lat;
    if (point.lat > maxLat) maxLat = point.lat;
    if (point.lon < minLon) minLon = point.lon;
    if (point.lon > maxLon) maxLon = point.lon;
  }

  return { minLat, maxLat, minLon, maxLon };
}

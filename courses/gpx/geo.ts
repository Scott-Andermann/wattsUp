/**
 * Distance on the sphere. Pure — the GPX pipeline never touches I/O.
 *
 * Horizontal distance only. Distance along the slope is longer, but at the
 * gradients this app rides the difference is well under a percent, and
 * `courses/derive.ts` already treats `distanceM` as horizontal run.
 */

/** One point off a GPX track. */
export interface TrackPoint {
  lat: number;
  lon: number;
  eleM: number;
}

/** IUGG mean Earth radius. */
const EARTH_RADIUS_M = 6371008.8;

const toRadians = (degrees: number): number => (degrees * Math.PI) / 180;

export function haversineM(a: TrackPoint, b: TrackPoint): number {
  const dLat = toRadians(b.lat - a.lat);
  const dLon = toRadians(b.lon - a.lon);
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);

  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;

  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

/** Distance from the start at every point. Same length as `points`. */
export function cumulativeDistanceM(points: TrackPoint[]): number[] {
  const cumulative: number[] = [0];

  for (let i = 1; i < points.length; i++) {
    cumulative.push(cumulative[i - 1] + haversineM(points[i - 1], points[i]));
  }

  return cumulative;
}

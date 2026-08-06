/**
 * Douglas–Peucker, in whatever 2-D units the caller projects into.
 *
 * Pure. Two callers use it in two coordinate spaces: the GPX import projects
 * lat/lon to metres and asks for a 2 m bound on how far the stored line may sit
 * from the real road; the map component projects to pixels and asks for half a
 * pixel, because a route drawn at HUD size has tens of thousands of points and
 * `react-native-svg` should not be handed all of them.
 */

/** A point in any 2-D space — metres for import, pixels for display. */
export interface Point2 {
  x: number;
  y: number;
}

/** Max deviation, in metres, between the stored route and the real road. */
export const ROUTE_SIMPLIFY_TOLERANCE_M = 2;

/** Hard ceiling on stored points. Tolerance doubles until the route fits. */
export const MAX_ROUTE_POINTS = 30_000;

/** Perpendicular distance from `p` to the segment `a`–`b`, not to the line. */
const perpendicularDistance = (p: Point2, a: Point2, b: Point2): number => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;

  // A repeated trackpoint gives the segment no direction; fall back to the
  // point distance rather than dividing by zero.
  if (lengthSq === 0) return Math.hypot(p.x - a.x, p.y - a.y);

  const t = Math.max(
    0,
    Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSq),
  );

  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
};

/**
 * Indices of the points worth keeping, ascending.
 *
 * Indices rather than points, because the caller holds data this function knows
 * nothing about: an imported route carries elevation and cumulative distance
 * per point, and a survivor must keep the exact values it had in the raw track.
 * Returning indices is what lets the course's distance domain survive
 * simplification unchanged.
 *
 * `tolerance` is a max-deviation bound in the input's own units — no discarded
 * point lies further than it from the retained line.
 */
export function simplifyIndices(points: Point2[], tolerance: number): number[] {
  if (points.length <= 2) return points.map((_, index) => index);

  const keep = new Array<boolean>(points.length).fill(false);
  keep[0] = true;
  keep[points.length - 1] = true;

  // An explicit stack rather than recursion. A dense city GPX runs to hundreds
  // of thousands of points, and the recursive form overflows the JS stack on
  // the near-straight case where each split peels one point off an end.
  const stack: [number, number][] = [[0, points.length - 1]];

  while (stack.length > 0) {
    const [first, last] = stack.pop()!;

    let worstIndex = -1;
    let worstDistance = tolerance;

    for (let i = first + 1; i < last; i++) {
      const distance = perpendicularDistance(
        points[i],
        points[first],
        points[last],
      );
      if (distance > worstDistance) {
        worstDistance = distance;
        worstIndex = i;
      }
    }

    if (worstIndex === -1) continue;

    keep[worstIndex] = true;
    stack.push([first, worstIndex], [worstIndex, last]);
  }

  const indices: number[] = [];
  for (let i = 0; i < keep.length; i++) {
    if (keep[i]) indices.push(i);
  }

  return indices;
}

/**
 * Simplify to at most `maxPoints`, doubling the tolerance until it fits.
 *
 * Returns the tolerance actually used so the import can tell the rider its
 * route was coarsened, rather than silently degrading it. Two points is the
 * floor no tolerance can go below, which is what stops an impossible cap from
 * looping forever.
 */
export function simplifyWithin(
  points: Point2[],
  tolerance: number,
  maxPoints: number,
): { indices: number[]; toleranceUsed: number } {
  let toleranceUsed = tolerance;
  let indices = simplifyIndices(points, toleranceUsed);

  while (indices.length > maxPoints && indices.length > 2) {
    toleranceUsed *= 2;
    indices = simplifyIndices(points, toleranceUsed);
  }

  return { indices, toleranceUsed };
}

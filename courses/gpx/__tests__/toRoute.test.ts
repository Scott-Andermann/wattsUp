import type { TrackPoint } from "@/courses/gpx/geo";
import { toRoute } from "@/courses/gpx/toRoute";
import { ROUTE_SIMPLIFY_TOLERANCE_M } from "@/courses/route/simplify";

/** One degree of latitude is ~111194.9 m, so this spaces points in metres. */
const DEG_PER_M = 1 / 111194.9;

/** Points due north of each other, `spacingM` apart, at a constant elevation. */
const ladder = (count: number, spacingM: number): TrackPoint[] =>
  Array.from({ length: count }, (_, i) => ({
    lat: 45 + i * spacingM * DEG_PER_M,
    lon: 7,
    eleM: 100,
  }));

describe("toRoute", () => {
  it("keeps the first and last point of a straight run", () => {
    const points = ladder(50, 10);
    const { route } = toRoute(points);

    expect(route).toHaveLength(2);
    expect(route[0].lat).toBe(points[0].lat);
    expect(route[1].lat).toBe(points[49].lat);
  });

  it("carries each survivor's original cumulative distance", () => {
    const { route } = toRoute(ladder(50, 10));

    expect(route[0].distanceM).toBeCloseTo(0, 6);
    // 49 gaps of 10 m.
    expect(route[1].distanceM).toBeCloseTo(490, 1);
  });

  it("carries elevation through untouched", () => {
    const points: TrackPoint[] = [
      { lat: 45, lon: 7, eleM: 1200 },
      { lat: 45 + 500 * DEG_PER_M, lon: 7, eleM: 1247.5 },
    ];

    const { route } = toRoute(points);

    expect(route[0].eleM).toBe(1200);
    expect(route[1].eleM).toBe(1247.5);
  });

  it("keeps a bend that deviates further than the tolerance", () => {
    // A 500 m dogleg: the corner sits well past 2 m off the straight line.
    const points: TrackPoint[] = [
      { lat: 45, lon: 7, eleM: 100 },
      { lat: 45 + 250 * DEG_PER_M, lon: 7.004, eleM: 100 },
      { lat: 45 + 500 * DEG_PER_M, lon: 7, eleM: 100 },
    ];

    expect(toRoute(points).route).toHaveLength(3);
  });

  it("reports the default tolerance when the cap does not bite", () => {
    expect(toRoute(ladder(50, 10)).toleranceUsedM).toBe(
      ROUTE_SIMPLIFY_TOLERANCE_M,
    );
  });

  it("scales longitude by latitude so a route is not sheared", () => {
    // At 60 degrees north a degree of longitude is half a degree of latitude on
    // the ground, so this east-west zigzag deviates ~1.4 m — inside tolerance,
    // and only correct projection makes it so.
    const points: TrackPoint[] = [
      { lat: 60, lon: 7, eleM: 100 },
      { lat: 60 + 100 * DEG_PER_M, lon: 7.000025, eleM: 100 },
      { lat: 60 + 200 * DEG_PER_M, lon: 7, eleM: 100 },
    ];

    expect(toRoute(points).route).toHaveLength(2);
  });
});

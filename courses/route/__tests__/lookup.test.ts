import {
  routeBounds,
  routePointAt,
  routeSlice,
} from "@/courses/route/lookup";
import type { RoutePoint } from "@/utilities/types";

/**
 * A route due north, one point every 100 m, climbing 10 m each step. Latitude
 * is arbitrary but evenly spaced, so interpolation is exactly checkable.
 */
const ladder = (count: number): RoutePoint[] =>
  Array.from({ length: count }, (_, i) => ({
    lat: 45 + i * 0.001,
    lon: 7,
    eleM: i * 10,
    distanceM: i * 100,
  }));

describe("routePointAt", () => {
  it("returns null for an empty route", () => {
    expect(routePointAt([], 0)).toBeNull();
  });

  it("returns the first point at or before the start", () => {
    const route = ladder(5);

    expect(routePointAt(route, 0)).toEqual(route[0]);
    expect(routePointAt(route, -50)).toEqual(route[0]);
  });

  it("clamps past the end to the final point", () => {
    const route = ladder(5);

    expect(routePointAt(route, 400)).toEqual(route[4]);
    expect(routePointAt(route, 99_999)).toEqual(route[4]);
  });

  it("returns a stored point exactly when the distance lands on one", () => {
    const route = ladder(5);

    expect(routePointAt(route, 200)).toEqual(route[2]);
  });

  it("interpolates between two stored points", () => {
    const got = routePointAt(ladder(5), 250)!;

    expect(got.lat).toBeCloseTo(45.0025, 9);
    expect(got.lon).toBe(7);
    expect(got.eleM).toBeCloseTo(25, 9);
    expect(got.distanceM).toBe(250);
  });

  it("survives two points sharing a distance", () => {
    const route: RoutePoint[] = [
      { lat: 45, lon: 7, eleM: 0, distanceM: 0 },
      { lat: 46, lon: 7, eleM: 0, distanceM: 0 },
      { lat: 47, lon: 7, eleM: 0, distanceM: 100 },
    ];

    expect(routePointAt(route, 0)).toEqual(route[0]);
  });
});

describe("routeSlice", () => {
  it("returns an empty slice for an empty route", () => {
    expect(routeSlice([], 100, 50)).toEqual([]);
  });

  it("returns the whole route when the window covers it", () => {
    const route = ladder(5);

    expect(routeSlice(route, 200, 1000)).toEqual(route);
  });

  it("cuts a window centred on the rider", () => {
    const slice = routeSlice(ladder(11), 500, 200);

    expect(slice[0].distanceM).toBe(300);
    expect(slice[slice.length - 1].distanceM).toBe(700);
    expect(slice).toHaveLength(5);
  });

  it("interpolates the endpoints rather than snapping to stored points", () => {
    const slice = routeSlice(ladder(11), 550, 120);

    expect(slice[0].distanceM).toBe(430);
    expect(slice[0].eleM).toBeCloseTo(43, 9);
    expect(slice[slice.length - 1].distanceM).toBe(670);
    expect(slice[slice.length - 1].eleM).toBeCloseTo(67, 9);
  });

  it("truncates at the start rather than sliding the window", () => {
    const slice = routeSlice(ladder(11), 50, 200);

    expect(slice[0].distanceM).toBe(0);
    expect(slice[slice.length - 1].distanceM).toBe(250);
  });

  it("truncates at the finish rather than sliding the window", () => {
    const slice = routeSlice(ladder(11), 950, 200);

    expect(slice[0].distanceM).toBe(750);
    expect(slice[slice.length - 1].distanceM).toBe(1000);
  });
});

describe("routeBounds", () => {
  it("returns null for an empty route", () => {
    expect(routeBounds([])).toBeNull();
  });

  it("spans every point", () => {
    const route: RoutePoint[] = [
      { lat: 45, lon: 7, eleM: 0, distanceM: 0 },
      { lat: 46, lon: 6, eleM: 0, distanceM: 100 },
      { lat: 44, lon: 8, eleM: 0, distanceM: 200 },
    ];

    expect(routeBounds(route)).toEqual({
      minLat: 44,
      maxLat: 46,
      minLon: 6,
      maxLon: 8,
    });
  });
});

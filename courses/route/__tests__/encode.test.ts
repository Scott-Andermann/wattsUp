import {
  decodeRoute,
  encodeRoute,
  RouteDecodeError,
} from "@/courses/route/encode";
import type { RoutePoint } from "@/utilities/types";

const point = (over: Partial<RoutePoint> = {}): RoutePoint => ({
  lat: 45.061234,
  lon: 6.402145,
  eleM: 1847.2,
  distanceM: 0,
  ...over,
});

describe("encodeRoute / decodeRoute", () => {
  it("round-trips an empty route", () => {
    expect(encodeRoute([])).toBe("");
    expect(decodeRoute("")).toEqual([]);
  });

  it("round-trips a single point within the storage quantum", () => {
    const decoded = decodeRoute(encodeRoute([point()]));

    expect(decoded).toHaveLength(1);
    expect(decoded[0].lat).toBeCloseTo(45.061234, 6);
    expect(decoded[0].lon).toBeCloseTo(6.402145, 6);
    expect(decoded[0].eleM).toBeCloseTo(1847.2, 1);
    expect(decoded[0].distanceM).toBeCloseTo(0, 1);
  });

  it("round-trips a climbing route to within 0.11 m of position", () => {
    const route: RoutePoint[] = Array.from({ length: 200 }, (_, i) => ({
      lat: 45.0612 + i * 0.00004,
      lon: 6.4021 + i * 0.00002,
      eleM: 1200 + i * 1.4,
      distanceM: i * 5,
    }));

    const decoded = decodeRoute(encodeRoute(route));

    expect(decoded).toHaveLength(200);
    decoded.forEach((got, i) => {
      // 1e-6 degrees is about 0.11 m of latitude.
      expect(got.lat).toBeCloseTo(route[i].lat, 6);
      expect(got.lon).toBeCloseTo(route[i].lon, 6);
      expect(got.eleM).toBeCloseTo(route[i].eleM, 1);
      expect(got.distanceM).toBeCloseTo(route[i].distanceM, 1);
    });
  });

  it("round-trips negative coordinates and descending elevation", () => {
    const route: RoutePoint[] = [
      { lat: -33.8688, lon: 151.2093, eleM: 40.5, distanceM: 0 },
      { lat: -33.8695, lon: 151.209, eleM: 12.1, distanceM: 82.4 },
      { lat: -33.8701, lon: 151.2084, eleM: 3.0, distanceM: 161.9 },
    ];

    const decoded = decodeRoute(encodeRoute(route));

    decoded.forEach((got, i) => {
      expect(got.lat).toBeCloseTo(route[i].lat, 6);
      expect(got.lon).toBeCloseTo(route[i].lon, 6);
      expect(got.eleM).toBeCloseTo(route[i].eleM, 1);
      expect(got.distanceM).toBeCloseTo(route[i].distanceM, 1);
    });
  });

  it("stays near six bytes a point at realistic spacing", () => {
    const route: RoutePoint[] = Array.from({ length: 1000 }, (_, i) => ({
      lat: 45.0612 + i * 0.00005,
      lon: 6.4021 + i * 0.00003,
      eleM: 1200 + i * 0.8,
      distanceM: i * 7,
    }));

    // Well under the ~60 B/point a Firestore struct array would cost.
    expect(encodeRoute(route).length / route.length).toBeLessThan(12);
  });

  it("rejects a truncated payload", () => {
    const text = encodeRoute([point(), point({ distanceM: 12.5 })]);

    expect(() => decodeRoute(text.slice(0, text.length - 1))).toThrow(
      RouteDecodeError,
    );
  });

  it("rejects a character below the encoding offset", () => {
    expect(() => decodeRoute("!!!!")).toThrow(RouteDecodeError);
  });

  it("rejects a character above the encoding offset", () => {
    expect(() => decodeRoute(String.fromCharCode(137, 70))).toThrow(
      RouteDecodeError,
    );
  });
});

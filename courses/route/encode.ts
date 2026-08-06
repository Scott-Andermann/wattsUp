import type { RoutePoint } from "@/utilities/types";

/**
 * A route as a Firestore-safe string.
 *
 * Four channels — latitude, longitude, elevation, cumulative distance — each
 * stored as a delta from the previous point, zigzagged so small negatives stay
 * small, then written as base-32 varint characters offset by 63 so every byte
 * is printable ASCII. This is Google's encoded-polyline scheme widened from two
 * channels to four.
 *
 * Quantisation is 1e-6 degrees (about 0.11 m) for position and 0.1 m for
 * elevation and distance — both an order of magnitude finer than the 2 m
 * simplification tolerance, so neither is the limiting error.
 */

/** A stored route that cannot be read back. Never shown to the rider. */
export class RouteDecodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RouteDecodeError";
  }
}

/** Degrees per stored unit of latitude and longitude. */
const COORD_SCALE = 1e6;
/** Metres per stored unit of elevation and distance. */
const METRE_SCALE = 10;

const writeSigned = (value: number, out: string[]): void => {
  // Zigzag: map signed to unsigned so a small negative costs one character,
  // not six.
  let remaining = value < 0 ? ~(value << 1) : value << 1;

  while (remaining >= 0x20) {
    out.push(String.fromCharCode((0x20 | (remaining & 0x1f)) + 63));
    remaining >>= 5;
  }

  out.push(String.fromCharCode(remaining + 63));
};

interface Cursor {
  index: number;
}

const readSigned = (text: string, cursor: Cursor): number => {
  let result = 0;
  let shift = 0;
  let chunk: number;

  do {
    if (cursor.index >= text.length) {
      throw new RouteDecodeError("Route data ended mid-value.");
    }

    chunk = text.charCodeAt(cursor.index) - 63;
    cursor.index += 1;

    if (chunk < 0 || chunk > 0x3f)
      throw new RouteDecodeError("Route data is not valid.");

    result |= (chunk & 0x1f) << shift;
    shift += 5;
  } while (chunk >= 0x20);

  return result & 1 ? ~(result >> 1) : result >> 1;
};

export function encodeRoute(points: RoutePoint[]): string {
  const out: string[] = [];
  let lat = 0;
  let lon = 0;
  let ele = 0;
  let distance = 0;

  for (const point of points) {
    const nextLat = Math.round(point.lat * COORD_SCALE);
    const nextLon = Math.round(point.lon * COORD_SCALE);
    const nextEle = Math.round(point.eleM * METRE_SCALE);
    const nextDistance = Math.round(point.distanceM * METRE_SCALE);

    writeSigned(nextLat - lat, out);
    writeSigned(nextLon - lon, out);
    writeSigned(nextEle - ele, out);
    writeSigned(nextDistance - distance, out);

    lat = nextLat;
    lon = nextLon;
    ele = nextEle;
    distance = nextDistance;
  }

  return out.join("");
}

export function decodeRoute(text: string): RoutePoint[] {
  const cursor: Cursor = { index: 0 };
  const points: RoutePoint[] = [];

  let lat = 0;
  let lon = 0;
  let ele = 0;
  let distance = 0;

  while (cursor.index < text.length) {
    lat += readSigned(text, cursor);
    lon += readSigned(text, cursor);
    ele += readSigned(text, cursor);
    distance += readSigned(text, cursor);

    points.push({
      lat: lat / COORD_SCALE,
      lon: lon / COORD_SCALE,
      eleM: ele / METRE_SCALE,
      distanceM: distance / METRE_SCALE,
    });
  }

  return points;
}

import { XMLParser } from "fast-xml-parser";

import { cumulativeDistanceM, type TrackPoint } from "@/courses/gpx/geo";

/**
 * A GPX file the rider chose that cannot become a course. The message is
 * rider-facing and rendered verbatim by the import screen.
 */
export class GpxParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GpxParseError";
  }
}

/** Shorter than this and there is no ride in it. */
export const MIN_ROUTE_DISTANCE_M = 500;

export interface ParsedGpx {
  name: string | null;
  description: string;
  points: TrackPoint[];
}

/**
 * `removeNSPrefix` is what makes `gpx:trkpt` and `trkpt` the same tag — Garmin
 * and Strava both emit namespaced GPX. `isArray` pins the shape of every
 * repeatable element so a single-segment file and a multi-segment file are
 * read by the same code rather than one of them arriving as a bare object.
 */
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  removeNSPrefix: true,
  isArray: (name) =>
    ["trk", "trkseg", "trkpt", "rte", "rtept"].includes(name),
});

const NO_TRACK = "This file has no track data.";
const NO_ELEVATION = "This GPX has no elevation data.";
const TOO_SHORT = "This route is too short to ride.";

/** GPX may hold the elevation as a number or as text; both mean metres. */
const elevationOf = (raw: unknown): number => {
  if (raw === undefined || raw === null || raw === "") {
    throw new GpxParseError(NO_ELEVATION);
  }

  const eleM = Number(raw);
  if (!Number.isFinite(eleM)) throw new GpxParseError(NO_ELEVATION);

  return eleM;
};

const toTrackPoint = (raw: Record<string, unknown>): TrackPoint => {
  const lat = Number(raw["@_lat"]);
  const lon = Number(raw["@_lon"]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    throw new GpxParseError(NO_TRACK);
  }

  return { lat, lon, eleM: elevationOf(raw.ele) };
};

const firstString = (raw: unknown): string | null => {
  if (typeof raw === "string" && raw.trim() !== "") return raw.trim();
  if (typeof raw === "number") return String(raw);
  return null;
};

export function parseGpx(gpxText: string): ParsedGpx {
  let document: any;
  try {
    document = parser.parse(gpxText);
  } catch {
    throw new GpxParseError(NO_TRACK);
  }

  const gpx = document?.gpx;
  if (!gpx) throw new GpxParseError(NO_TRACK);

  const tracks: any[] = gpx.trk ?? [];
  const points: TrackPoint[] = [];

  for (const track of tracks) {
    for (const segment of track.trkseg ?? []) {
      for (const raw of segment.trkpt ?? []) points.push(toTrackPoint(raw));
    }
  }

  // A route-only file — a planned course that was never ridden — carries the
  // same lat/lon/ele under different tags.
  let name = firstString(tracks[0]?.name);
  let description = firstString(tracks[0]?.desc) ?? "";

  if (points.length === 0) {
    for (const route of gpx.rte ?? []) {
      for (const raw of route.rtept ?? []) points.push(toTrackPoint(raw));
    }
    name = firstString(gpx.rte?.[0]?.name);
    description = firstString(gpx.rte?.[0]?.desc) ?? "";
  }

  if (points.length < 2) throw new GpxParseError(NO_TRACK);

  const cumulative = cumulativeDistanceM(points);
  if (cumulative[cumulative.length - 1] < MIN_ROUTE_DISTANCE_M) {
    throw new GpxParseError(TOO_SHORT);
  }

  return { name, description, points };
}

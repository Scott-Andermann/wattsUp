import type { Track, TrackCorner, TrackSegment } from "@/utilities/types";
import { elementLengthM, trackPolyline, validateTrack } from "@/tracks/geometry";
import type { AuthoredTrack } from "@/tracks/types";

/**
 * Flattens authored elements onto the lap's distance axis and pulls out the
 * corner table. Drawing is `trackPolyline`'s job and never enters these types.
 *
 * A lap that does not close throws. The polyline is drawing; the 1-D distances
 * here are what the physics rides, so auto-closing would make the map lie about
 * the distance the rider actually covers, by an amount nobody can see.
 */
export function deriveTrack(authored: AuthoredTrack): Track {
  const geometry = trackPolyline(authored);
  const validation = validateTrack(authored, geometry);
  if (!validation.ok) {
    throw new Error(
      `Track "${authored.slug}" does not close: ${validation.errors.join("; ")}`
    );
  }

  const segments: TrackSegment[] = [];
  const corners: TrackCorner[] = [];
  let startM = 0;

  for (const el of authored.elements) {
    const lengthM = elementLengthM(el);
    segments.push({ startM, lengthM, gradePct: el.pct });

    if (el.kind === "corner") {
      corners.push({
        index: corners.length + 1,
        entryDistanceM: startM,
        exitDistanceM: startM + lengthM,
        radiusM: el.r,
        turnDeg: el.turnDeg,
        arcLengthM: lengthM,
        gradePct: el.pct,
        gateSpeedMps: el.gateKph / 3.6,
        gateLeadM: el.leadM,
      });
    }

    startM += lengthM;
  }

  const elevationGainM = segments.reduce(
    (sum, s) => (s.gradePct > 0 ? sum + (s.lengthM * s.gradePct) / 100 : sum),
    0
  );

  return {
    slug: authored.slug,
    name: authored.name,
    description: authored.description,
    lapDistanceM: startM,
    segments,
    corners,
    elevationGainM,
  };
}

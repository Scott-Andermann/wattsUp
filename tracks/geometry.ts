import type { AuthoredTrack, TrackElement } from "@/tracks/types";

/** Arcs are sampled this finely, so the drawn line is smooth without the
 *  point list carrying any arc metadata. */
export const ARC_STEP_DEG = 3;

/** A point on the centreline, in metres. `y` grows north. */
export interface TrackPoint {
  x: number;
  y: number;
}

/** One authored element, drawn. One run per element, so the line can be
 *  stroked per grade. */
export interface TrackRun {
  elementIndex: number;
  kind: TrackElement["kind"];
  gradePct: number;
  startDistanceM: number;
  lengthM: number;
  points: TrackPoint[];
}

export interface TrackBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface TrackGeometry {
  runs: TrackRun[];
  lapDistanceM: number;
  bounds: TrackBounds;
  /** Distance from the last point back to the start. Zero on a closed lap. */
  closureErrorM: number;
  turnSumDeg: number;
}

/** A straight is its authored length; a corner is its arc length. */
export function elementLengthM(el: TrackElement): number {
  return el.kind === "straight"
    ? el.m
    : (Math.abs(el.turnDeg) * Math.PI * el.r) / 180;
}

/**
 * Derive the 2-D centreline from the authored elements.
 *
 * Heading starts east and is measured counter-clockwise. A right turn of angle
 * φ swings the arc centre to the right of the heading and decreases the
 * heading by φ; a left turn mirrors it.
 */
export function trackPolyline(track: AuthoredTrack): TrackGeometry {
  let x = 0;
  let y = 0;
  let heading = 0;
  let turnSumDeg = 0;
  let startDistanceM = 0;

  const runs: TrackRun[] = [];

  track.elements.forEach((el, elementIndex) => {
    const points: TrackPoint[] = [{ x, y }];
    const lengthM = elementLengthM(el);

    if (el.kind === "straight") {
      x += el.m * Math.cos(heading);
      y += el.m * Math.sin(heading);
      points.push({ x, y });
    } else {
      const right = el.turnDeg >= 0 ? 1 : -1;
      const sweep = (Math.abs(el.turnDeg) * Math.PI) / 180;
      const cx = x + right * el.r * Math.sin(heading);
      const cy = y - right * el.r * Math.cos(heading);
      const steps = Math.max(2, Math.ceil(Math.abs(el.turnDeg) / ARC_STEP_DEG));
      const dx = x - cx;
      const dy = y - cy;

      for (let i = 1; i <= steps; i++) {
        const a = -right * sweep * (i / steps);
        points.push({
          x: cx + dx * Math.cos(a) - dy * Math.sin(a),
          y: cy + dx * Math.sin(a) + dy * Math.cos(a),
        });
      }

      const last = points[points.length - 1];
      x = last.x;
      y = last.y;
      heading -= right * sweep;
      turnSumDeg += el.turnDeg;
    }

    runs.push({
      elementIndex,
      kind: el.kind,
      gradePct: el.pct,
      startDistanceM,
      lengthM,
      points,
    });
    startDistanceM += lengthM;
  });

  const all = runs.flatMap((r) => r.points);

  return {
    runs,
    lapDistanceM: startDistanceM,
    bounds: {
      minX: Math.min(...all.map((p) => p.x)),
      minY: Math.min(...all.map((p) => p.y)),
      maxX: Math.max(...all.map((p) => p.x)),
      maxY: Math.max(...all.map((p) => p.y)),
    },
    closureErrorM: Math.hypot(x, y),
    turnSumDeg,
  };
}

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
  /** Present on corner runs: the authored radius and signed turn angle,
   *  carried through the flattening so `nextCornerEntry` can compute a
   *  speed ceiling instead of defaulting to a straight-line 0. */
  r?: number;
  turnDeg?: number;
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
      ...(el.kind === "corner" ? { r: el.r, turnDeg: el.turnDeg } : {}),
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

/** A lap that ends this far from the line is a broken lap, not a rounding error. */
export const CLOSURE_TOLERANCE_M = 1;
export const TURN_SUM_TOLERANCE_DEG = 0.5;
export const ELEVATION_TOLERANCE_M = 0.1;

/** Metres climbed minus metres descended over one lap. Zero on a closed lap. */
export function netRiseM(geometry: TrackGeometry): number {
  return geometry.runs.reduce(
    (rise, run) => rise + run.lengthM * (run.gradePct / 100),
    0,
  );
}

/**
 * A lap that does not close is an authoring error, reported rather than
 * corrected: the polyline is only drawing, but the 1-D distances are what the
 * physics rides, and silently nudging one to match the other would make them
 * disagree.
 */
export function validateTrack(
  track: AuthoredTrack,
  geometry: TrackGeometry,
): { ok: boolean; errors: string[] } {
  const errors: string[] = [];

  if (geometry.closureErrorM > CLOSURE_TOLERANCE_M) {
    errors.push(
      `${track.slug}: lap does not close — ends ${geometry.closureErrorM.toFixed(2)} m ` +
        `from the line (tolerance ${CLOSURE_TOLERANCE_M} m)`,
    );
  }

  if (Math.abs(Math.abs(geometry.turnSumDeg) - 360) > TURN_SUM_TOLERANCE_DEG) {
    errors.push(
      `${track.slug}: turn angles sum to ${geometry.turnSumDeg.toFixed(1)}°, not ±360°`,
    );
  }

  const rise = netRiseM(geometry);
  if (Math.abs(rise) > ELEVATION_TOLERANCE_M) {
    errors.push(
      `${track.slug}: lap does not close in elevation — ${rise.toFixed(2)} m net rise`,
    );
  }

  return { ok: errors.length === 0, errors };
}

/** Laps wrap, so any cumulative distance resolves onto the one lap that exists. */
export function wrapDistanceM(distanceM: number, lapDistanceM: number): number {
  if (lapDistanceM <= 0) return 0;
  const wrapped = distanceM % lapDistanceM;
  return wrapped < 0 ? wrapped + lapDistanceM : wrapped;
}

/** The run a lap-local distance falls in. Never returns undefined: a distance
 *  past the final run's end can only be floating-point slop at the line. */
export function runAtDistance(g: TrackGeometry, lapLocalM: number): TrackRun {
  for (const run of g.runs) {
    if (lapLocalM < run.startDistanceM + run.lengthM) return run;
  }
  return g.runs[g.runs.length - 1];
}

/**
 * Where on the centreline a rider at this distance is.
 *
 * Points inside a run are evenly spaced by arc length — a straight is two
 * points, and arcs are sampled at a constant angular step — so the fraction
 * into the run indexes the point list directly, with no arc-length table.
 */
export function pointAtDistance(g: TrackGeometry, distanceM: number): TrackPoint {
  const lapLocalM = wrapDistanceM(distanceM, g.lapDistanceM);
  const run = runAtDistance(g, lapLocalM);
  const span = run.points.length - 1;
  if (span <= 0) return run.points[0];

  const frac = run.lengthM > 0 ? (lapLocalM - run.startDistanceM) / run.lengthM : 0;
  const t = Math.min(Math.max(frac, 0), 1) * span;
  const i = Math.min(Math.floor(t), span - 1);
  const local = t - i;
  const a = run.points[i];
  const b = run.points[i + 1];

  return {
    x: a.x + (b.x - a.x) * local,
    y: a.y + (b.y - a.y) * local,
  };
}

/** The grade a rider at this distance is on. Constant across an element. */
export function gradeAtDistance(g: TrackGeometry, distanceM: number): number {
  return runAtDistance(g, wrapDistanceM(distanceM, g.lapDistanceM)).gradePct;
}

/** A point in SVG coordinates: pixels, `y` growing down. */
export interface ScreenPoint {
  x: number;
  y: number;
}

/** The whole lap, fixed in view. Plain numbers rather than a closure, so the
 *  layout can be asserted exactly. */
export interface TrackViewport {
  scale: number;
  offsetX: number;
  offsetY: number;
}

export function fitTrack(
  bounds: TrackBounds,
  widthPx: number,
  heightPx: number,
  padPx: number,
): TrackViewport {
  const spanX = bounds.maxX - bounds.minX;
  const spanY = bounds.maxY - bounds.minY;
  const usableW = widthPx - padPx * 2;
  const usableH = heightPx - padPx * 2;

  const candidates = [
    spanX > 0 ? usableW / spanX : Infinity,
    spanY > 0 ? usableH / spanY : Infinity,
  ];
  const fitted = Math.min(...candidates);
  const scale = Number.isFinite(fitted) ? fitted : 1;

  return {
    scale,
    offsetX: padPx + (usableW - spanX * scale) / 2 - bounds.minX * scale,
    offsetY: padPx + (usableH - spanY * scale) / 2 + bounds.maxY * scale,
  };
}

/** Model metres to SVG pixels. The y flip lives here and nowhere else. */
export function projectPoint(p: TrackPoint, v: TrackViewport): ScreenPoint {
  return {
    x: p.x * v.scale + v.offsetX,
    y: v.offsetY - p.y * v.scale,
  };
}

/** One metre is well under a pixel at whole-lap scale, so this is finer than
 *  the screen can show. */
export const SCREEN_TABLE_STEP_M = 1;

/**
 * The whole lap pre-projected, one entry per `SCREEN_TABLE_STEP_M`.
 *
 * The gliding dots run on Reanimated's UI thread, which cannot call back into
 * this module. Handing the worklet a flat array lets it find a rider with an
 * index and a lerp, and keeps `tracks/` free of any Reanimated syntax.
 */
export function screenPointTable(
  g: TrackGeometry,
  v: TrackViewport,
): ScreenPoint[] {
  const count = Math.ceil(g.lapDistanceM / SCREEN_TABLE_STEP_M);
  const table: ScreenPoint[] = [];
  for (let i = 0; i < count; i++) {
    table.push(projectPoint(pointAtDistance(g, i * SCREEN_TABLE_STEP_M), v));
  }
  return table;
}

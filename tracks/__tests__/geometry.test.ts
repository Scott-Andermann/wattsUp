import { THE_BLOCK } from "@/tracks/theBlock";
import {
  elementLengthM,
  fitTrack,
  gradeAtDistance,
  netRiseM,
  pointAtDistance,
  projectPoint,
  SCREEN_TABLE_STEP_M,
  screenPointTable,
  trackPolyline,
  validateTrack,
  wrapDistanceM,
} from "@/tracks/geometry";
import type { AuthoredTrack } from "@/tracks/types";

const authored = (elements: AuthoredTrack["elements"]): AuthoredTrack => ({
  slug: "test",
  name: "Test",
  description: "",
  elements,
});

describe("elementLengthM", () => {
  it("is the authored length for a straight", () => {
    expect(elementLengthM({ kind: "straight", m: 150, pct: -5 })).toBe(150);
  });

  it("is the arc length for a corner", () => {
    // A 90° arc of radius 8 m is an eighth of a circle of radius 8.
    expect(
      elementLengthM({ kind: "corner", r: 8, turnDeg: 90, pct: 0, gateKph: 20, leadM: 10 })
    ).toBeCloseTo(
      (Math.PI * 8) / 2,
      6,
    );
  });

  it("ignores the sign of the turn", () => {
    const right = elementLengthM({ kind: "corner", r: 18, turnDeg: 90, pct: 0, gateKph: 20, leadM: 10 });
    const left = elementLengthM({ kind: "corner", r: 18, turnDeg: -90, pct: 0, gateKph: 20, leadM: 10 });
    expect(left).toBeCloseTo(right, 9);
  });
});

describe("trackPolyline", () => {
  const geometry = trackPolyline(THE_BLOCK);

  it("returns one run per authored element, in order", () => {
    expect(geometry.runs).toHaveLength(THE_BLOCK.elements.length);
    geometry.runs.forEach((run, i) => {
      expect(run.elementIndex).toBe(i);
      expect(run.kind).toBe(THE_BLOCK.elements[i].kind);
      expect(run.gradePct).toBe(THE_BLOCK.elements[i].pct);
    });
  });

  it("lays runs end to end with no gap", () => {
    let cursor = 0;
    for (const run of geometry.runs) {
      expect(run.startDistanceM).toBeCloseTo(cursor, 9);
      cursor += run.lengthM;
    }
    expect(geometry.lapDistanceM).toBeCloseTo(cursor, 9);
  });

  it("measures The Block at 1200.5 m", () => {
    expect(geometry.lapDistanceM).toBeCloseTo(1200.5, 1);
  });

  it("closes the lap at the start/finish line", () => {
    expect(geometry.closureErrorM).toBeLessThan(0.001);
  });

  it("turns through a full circle", () => {
    expect(geometry.turnSumDeg).toBeCloseTo(360, 6);
  });

  it("samples arcs every ARC_STEP_DEG", () => {
    // A 90° corner at 3° per step is 30 segments, so 31 points.
    const t1 = geometry.runs[1];
    expect(t1.kind).toBe("corner");
    expect(t1.points).toHaveLength(31);
  });

  it("draws a straight as two points", () => {
    expect(geometry.runs[0].points).toHaveLength(2);
  });

  it("starts each run where the previous one ended", () => {
    for (let i = 1; i < geometry.runs.length; i++) {
      const prevEnd = geometry.runs[i - 1].points.at(-1)!;
      const start = geometry.runs[i].points[0];
      expect(start.x).toBeCloseTo(prevEnd.x, 9);
      expect(start.y).toBeCloseTo(prevEnd.y, 9);
    }
  });

  it("bounds every point it drew", () => {
    const all = geometry.runs.flatMap((r) => r.points);
    expect(geometry.bounds.minX).toBeCloseTo(Math.min(...all.map((p) => p.x)), 9);
    expect(geometry.bounds.maxX).toBeCloseTo(Math.max(...all.map((p) => p.x)), 9);
    expect(geometry.bounds.minY).toBeCloseTo(Math.min(...all.map((p) => p.y)), 9);
    expect(geometry.bounds.maxY).toBeCloseTo(Math.max(...all.map((p) => p.y)), 9);
  });

  it("fits The Block in a near-square box of about 305 by 314 m", () => {
    const spanX = geometry.bounds.maxX - geometry.bounds.minX;
    const spanY = geometry.bounds.maxY - geometry.bounds.minY;
    expect(spanX).toBeGreaterThan(280);
    expect(spanX).toBeLessThan(330);
    expect(spanY).toBeGreaterThan(280);
    expect(spanY).toBeLessThan(340);
  });
});

describe("netRiseM", () => {
  it("is zero on The Block", () => {
    // −5% × 150 m, then −2.5% × 180 m, then +8% × 150 m.
    expect(netRiseM(trackPolyline(THE_BLOCK))).toBeCloseTo(0, 9);
  });

  it("sums grade against length", () => {
    const track = authored([{ kind: "straight", m: 200, pct: 5 }]);
    expect(netRiseM(trackPolyline(track))).toBeCloseTo(10, 9);
  });
});

describe("validateTrack", () => {
  it("passes The Block", () => {
    const geometry = trackPolyline(THE_BLOCK);
    expect(validateTrack(THE_BLOCK, geometry)).toEqual({ ok: true, errors: [] });
  });

  it("fails a lap that does not close, rather than closing it", () => {
    const track = authored([
      { kind: "straight", m: 100, pct: 0 },
      { kind: "corner", r: 10, turnDeg: 90, pct: 0, gateKph: 20, leadM: 10 },
      { kind: "straight", m: 100, pct: 0 },
      { kind: "corner", r: 10, turnDeg: 90, pct: 0, gateKph: 20, leadM: 10 },
      { kind: "straight", m: 40, pct: 0 },
      { kind: "corner", r: 10, turnDeg: 90, pct: 0, gateKph: 20, leadM: 10 },
      { kind: "straight", m: 100, pct: 0 },
      { kind: "corner", r: 10, turnDeg: 90, pct: 0, gateKph: 20, leadM: 10 },
    ]);
    const geometry = trackPolyline(track);
    const result = validateTrack(track, geometry);

    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("does not close");
    // The geometry is left exactly as derived — nothing was nudged shut.
    expect(geometry.closureErrorM).toBeGreaterThan(1);
  });

  it("fails a lap that does not turn through a full circle", () => {
    const track = authored([
      { kind: "straight", m: 100, pct: 0 },
      { kind: "corner", r: 10, turnDeg: 90, pct: 0, gateKph: 20, leadM: 10 },
      { kind: "straight", m: 100, pct: 0 },
    ]);
    const result = validateTrack(track, trackPolyline(track));

    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("360");
  });

  it("fails a lap that does not close in elevation", () => {
    const track = authored([
      { kind: "straight", m: 100, pct: 4 },
      { kind: "corner", r: 10, turnDeg: 90, pct: 0, gateKph: 20, leadM: 10 },
      { kind: "straight", m: 100, pct: 0 },
      { kind: "corner", r: 10, turnDeg: 90, pct: 0, gateKph: 20, leadM: 10 },
      { kind: "straight", m: 100, pct: 0 },
      { kind: "corner", r: 10, turnDeg: 90, pct: 0, gateKph: 20, leadM: 10 },
      { kind: "straight", m: 100, pct: 0 },
      { kind: "corner", r: 10, turnDeg: 90, pct: 0, gateKph: 20, leadM: 10 },
    ]);
    const result = validateTrack(track, trackPolyline(track));

    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("elevation");
  });
});

describe("wrapDistanceM", () => {
  it("leaves a distance inside the lap alone", () => {
    expect(wrapDistanceM(400, 1200)).toBe(400);
  });

  it("wraps a distance past the line", () => {
    expect(wrapDistanceM(1300, 1200)).toBe(100);
  });

  it("wraps a negative distance forward", () => {
    expect(wrapDistanceM(-100, 1200)).toBe(1100);
  });
});

describe("pointAtDistance", () => {
  const geometry = trackPolyline(THE_BLOCK);

  it("puts zero on the start/finish line", () => {
    const p = pointAtDistance(geometry, 0);
    expect(p.x).toBeCloseTo(0, 9);
    expect(p.y).toBeCloseTo(0, 9);
  });

  it("wraps a second lap onto the first", () => {
    const first = pointAtDistance(geometry, 300);
    const second = pointAtDistance(geometry, geometry.lapDistanceM + 300);
    expect(second.x).toBeCloseTo(first.x, 6);
    expect(second.y).toBeCloseTo(first.y, 6);
  });

  it("interpolates linearly along a straight", () => {
    // Element 1 is 150 m due east from the line.
    const p = pointAtDistance(geometry, 75);
    expect(p.x).toBeCloseTo(75, 6);
    expect(p.y).toBeCloseTo(0, 6);
  });

  it("stays on the arc through a corner", () => {
    // T1 is r = 8 m, so every point on it is 8 m from the arc centre. The
    // centre sits 8 m to the right of a due-east heading, at (150, −8).
    const entry = geometry.runs[1].startDistanceM;
    const mid = pointAtDistance(geometry, entry + geometry.runs[1].lengthM / 2);
    expect(Math.hypot(mid.x - 150, mid.y - -8)).toBeCloseTo(8, 6);
  });

  it("advances monotonically around the lap", () => {
    let prev = pointAtDistance(geometry, 0);
    for (let d = 10; d < geometry.lapDistanceM; d += 10) {
      const next = pointAtDistance(geometry, d);
      // 10 m of road never moves the point more than 10 m as the crow flies.
      expect(Math.hypot(next.x - prev.x, next.y - prev.y)).toBeLessThanOrEqual(10.001);
      prev = next;
    }
  });
});

describe("gradeAtDistance", () => {
  const geometry = trackPolyline(THE_BLOCK);

  it("reads the −5% drop away from the line", () => {
    expect(gradeAtDistance(geometry, 75)).toBe(-5);
  });

  it("reads 8% on the wall", () => {
    const wall = geometry.runs[8];
    expect(gradeAtDistance(geometry, wall.startDistanceM + 1)).toBe(8);
  });

  it("reads 0% through T1, which is flat at the foot of the descent", () => {
    const t1 = geometry.runs[1];
    expect(gradeAtDistance(geometry, t1.startDistanceM + 1)).toBe(0);
  });

  it("wraps", () => {
    expect(gradeAtDistance(geometry, geometry.lapDistanceM + 75)).toBe(-5);
  });
});

describe("fitTrack", () => {
  const square = { minX: 0, minY: 0, maxX: 100, maxY: 100 };

  it("scales to the constraining axis", () => {
    const wide = { minX: 0, minY: 0, maxX: 200, maxY: 100 };
    // 400 px of usable width over 200 m, versus 400 px of height over 100 m.
    const v = fitTrack(wide, 420, 420, 10);
    expect(v.scale).toBeCloseTo(2, 9);
  });

  it("centres on the unconstrained axis", () => {
    const wide = { minX: 0, minY: 0, maxX: 200, maxY: 100 };
    const v = fitTrack(wide, 420, 420, 10);
    const top = projectPoint({ x: 0, y: 100 }, v);
    const bottom = projectPoint({ x: 0, y: 0 }, v);
    // 200 px of drawn height inside 400 px of usable height leaves 100 px above.
    expect(top.y).toBeCloseTo(110, 6);
    expect(bottom.y).toBeCloseTo(310, 6);
  });

  it("honours the padding", () => {
    const v = fitTrack(square, 420, 420, 10);
    expect(projectPoint({ x: 0, y: 100 }, v).x).toBeCloseTo(10, 6);
    expect(projectPoint({ x: 100, y: 0 }, v).x).toBeCloseTo(410, 6);
  });

  it("does not divide by a zero span", () => {
    const v = fitTrack({ minX: 5, minY: 5, maxX: 5, maxY: 5 }, 100, 100, 10);
    expect(Number.isFinite(v.scale)).toBe(true);
    const p = projectPoint({ x: 5, y: 5 }, v);
    expect(Number.isFinite(p.x)).toBe(true);
    expect(Number.isFinite(p.y)).toBe(true);
  });
});

describe("projectPoint", () => {
  it("flips y, because the model grows north and SVG grows down", () => {
    const v = fitTrack({ minX: 0, minY: 0, maxX: 100, maxY: 100 }, 120, 120, 10);
    const north = projectPoint({ x: 50, y: 100 }, v);
    const south = projectPoint({ x: 50, y: 0 }, v);
    expect(north.y).toBeLessThan(south.y);
  });
});

describe("screenPointTable", () => {
  const geometry = trackPolyline(THE_BLOCK);
  const viewport = fitTrack(geometry.bounds, 390, 390, 24);
  const table = screenPointTable(geometry, viewport);

  it("covers the lap at the table step", () => {
    expect(table).toHaveLength(Math.ceil(geometry.lapDistanceM / SCREEN_TABLE_STEP_M));
  });

  it("agrees with projecting the point directly", () => {
    for (const d of [0, 137, 600, 1100]) {
      const direct = projectPoint(pointAtDistance(geometry, d), viewport);
      const fromTable = table[Math.round(d / SCREEN_TABLE_STEP_M) % table.length];
      expect(fromTable.x).toBeCloseTo(direct.x, 1);
      expect(fromTable.y).toBeCloseTo(direct.y, 1);
    }
  });

  it("starts on the start/finish line", () => {
    const direct = projectPoint(pointAtDistance(geometry, 0), viewport);
    expect(table[0].x).toBeCloseTo(direct.x, 9);
    expect(table[0].y).toBeCloseTo(direct.y, 9);
  });
});

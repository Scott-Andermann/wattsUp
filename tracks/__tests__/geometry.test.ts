import { THE_BLOCK } from "@/tracks/theBlock";
import {
  elementLengthM,
  netRiseM,
  trackPolyline,
  validateTrack,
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
    expect(elementLengthM({ kind: "corner", r: 8, turnDeg: 90, pct: 0 })).toBeCloseTo(
      (Math.PI * 8) / 2,
      6,
    );
  });

  it("ignores the sign of the turn", () => {
    const right = elementLengthM({ kind: "corner", r: 18, turnDeg: 90, pct: 0 });
    const left = elementLengthM({ kind: "corner", r: 18, turnDeg: -90, pct: 0 });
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
      { kind: "corner", r: 10, turnDeg: 90, pct: 0 },
      { kind: "straight", m: 100, pct: 0 },
      { kind: "corner", r: 10, turnDeg: 90, pct: 0 },
      { kind: "straight", m: 40, pct: 0 },
      { kind: "corner", r: 10, turnDeg: 90, pct: 0 },
      { kind: "straight", m: 100, pct: 0 },
      { kind: "corner", r: 10, turnDeg: 90, pct: 0 },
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
      { kind: "corner", r: 10, turnDeg: 90, pct: 0 },
      { kind: "straight", m: 100, pct: 0 },
    ]);
    const result = validateTrack(track, trackPolyline(track));

    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("360");
  });

  it("fails a lap that does not close in elevation", () => {
    const track = authored([
      { kind: "straight", m: 100, pct: 4 },
      { kind: "corner", r: 10, turnDeg: 90, pct: 0 },
      { kind: "straight", m: 100, pct: 0 },
      { kind: "corner", r: 10, turnDeg: 90, pct: 0 },
      { kind: "straight", m: 100, pct: 0 },
      { kind: "corner", r: 10, turnDeg: 90, pct: 0 },
      { kind: "straight", m: 100, pct: 0 },
      { kind: "corner", r: 10, turnDeg: 90, pct: 0 },
    ]);
    const result = validateTrack(track, trackPolyline(track));

    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("elevation");
  });
});

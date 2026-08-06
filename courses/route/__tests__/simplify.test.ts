import {
  MAX_ROUTE_POINTS,
  ROUTE_SIMPLIFY_TOLERANCE_M,
  simplifyIndices,
  simplifyWithin,
  type Point2,
} from "@/courses/route/simplify";

/** A horizontal run at y = 0, one point per metre. */
const straight = (count: number): Point2[] =>
  Array.from({ length: count }, (_, x) => ({ x, y: 0 }));

describe("simplifyIndices", () => {
  it("keeps both endpoints of a two-point line", () => {
    expect(simplifyIndices(straight(2), 1)).toEqual([0, 1]);
  });

  it("returns every index when given fewer than two points", () => {
    expect(simplifyIndices([], 1)).toEqual([]);
    expect(simplifyIndices(straight(1), 1)).toEqual([0]);
  });

  it("drops collinear interior points entirely", () => {
    expect(simplifyIndices(straight(50), 1)).toEqual([0, 49]);
  });

  it("keeps a point that deviates further than the tolerance", () => {
    const points: Point2[] = [
      { x: 0, y: 0 },
      { x: 5, y: 3 },
      { x: 10, y: 0 },
    ];

    expect(simplifyIndices(points, 2)).toEqual([0, 1, 2]);
  });

  it("drops a point that deviates less than the tolerance", () => {
    const points: Point2[] = [
      { x: 0, y: 0 },
      { x: 5, y: 1 },
      { x: 10, y: 0 },
    ];

    expect(simplifyIndices(points, 2)).toEqual([0, 2]);
  });

  it("returns indices into the input, ascending", () => {
    // A zigzag: every interior point deviates well past the tolerance.
    const points: Point2[] = [
      { x: 0, y: 0 },
      { x: 1, y: 10 },
      { x: 2, y: 0 },
      { x: 3, y: 10 },
      { x: 4, y: 0 },
    ];

    expect(simplifyIndices(points, 1)).toEqual([0, 1, 2, 3, 4]);
  });

  it("survives a duplicated point, which has no segment direction", () => {
    const points: Point2[] = [
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ];

    expect(simplifyIndices(points, 1)).toEqual([0, 2]);
  });

  it("does not blow the stack on a long near-straight run", () => {
    // Recursion would go ~100k frames deep here; the implementation is iterative.
    const points = straight(100_000);

    expect(simplifyIndices(points, 0.5)).toEqual([0, 99_999]);
  });
});

describe("simplifyWithin", () => {
  it("leaves the tolerance alone when the route already fits", () => {
    const result = simplifyWithin(straight(50), 1, 10);

    expect(result.indices).toEqual([0, 49]);
    expect(result.toleranceUsed).toBe(1);
  });

  it("doubles the tolerance until the route fits the cap", () => {
    // A sawtooth of amplitude 3: at tolerance 1 every peak survives, at
    // tolerance 4 none does.
    const points: Point2[] = Array.from({ length: 21 }, (_, x) => ({
      x,
      y: x % 2 === 0 ? 0 : 3,
    }));

    const result = simplifyWithin(points, 1, 5);

    expect(result.toleranceUsed).toBe(4);
    expect(result.indices).toEqual([0, 20]);
  });

  it("stops at two points rather than looping forever on an impossible cap", () => {
    const result = simplifyWithin(straight(50), 1, 0);

    expect(result.indices).toEqual([0, 49]);
  });
});

describe("constants", () => {
  it("pins the import tolerance and the point cap", () => {
    expect(ROUTE_SIMPLIFY_TOLERANCE_M).toBe(2);
    expect(MAX_ROUTE_POINTS).toBe(30_000);
  });
});

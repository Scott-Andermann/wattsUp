import { cumulativeDistanceM, haversineM } from "@/courses/gpx/geo";

describe("haversineM", () => {
  it("measures one degree of latitude at about 111 km", () => {
    const metres = haversineM(
      { lat: 0, lon: 0, eleM: 0 },
      { lat: 1, lon: 0, eleM: 0 },
    );

    expect(metres).toBeCloseTo(111194.9, 0);
  });

  it("is zero between a point and itself", () => {
    const p = { lat: 45.1234, lon: 7.5678, eleM: 900 };

    expect(haversineM(p, p)).toBe(0);
  });
});

describe("cumulativeDistanceM", () => {
  it("starts at zero and accumulates", () => {
    const cum = cumulativeDistanceM([
      { lat: 0, lon: 0, eleM: 0 },
      { lat: 0.001, lon: 0, eleM: 0 },
      { lat: 0.002, lon: 0, eleM: 0 },
    ]);

    expect(cum).toHaveLength(3);
    expect(cum[0]).toBe(0);
    expect(cum[1]).toBeCloseTo(111.19, 1);
    expect(cum[2]).toBeCloseTo(222.39, 1);
  });
});

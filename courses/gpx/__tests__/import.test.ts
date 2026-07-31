import { importGpx } from "@/courses/gpx/import";

const DEG_PER_M = 1 / 111194.9;

/** Build a GPX whose points sit `spacingM` apart, climbing per `elevations`. */
const gpxFixture = (
  elevations: number[],
  spacingM: number,
  meta: { name?: string; desc?: string } = {},
): string => {
  const points = elevations
    .map(
      (eleM, index) =>
        `<trkpt lat="${45 + index * spacingM * DEG_PER_M}" lon="7.0"><ele>${eleM}</ele></trkpt>`,
    )
    .join("");

  return `<?xml version="1.0"?>
<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1"><trk>
  ${meta.name ? `<name>${meta.name}</name>` : ""}
  ${meta.desc ? `<desc>${meta.desc}</desc>` : ""}
  <trkseg>${points}</trkseg>
</trk></gpx>`;
};

/** 2 km climbing 100 m: 50 m/km, comfortably a climb. */
const climb = gpxFixture(
  Array.from({ length: 21 }, (_, i) => i * 5),
  100,
);

describe("importGpx", () => {
  it("names the course from the track", () => {
    const { course } = importGpx(
      gpxFixture(
        Array.from({ length: 21 }, (_, i) => i * 5),
        100,
        { name: "Col de Test", desc: "Twenty hairpins" },
      ),
      "whatever.gpx",
    );

    expect(course.name).toBe("Col de Test");
    expect(course.description).toBe("Twenty hairpins");
  });

  it("falls back to the filename when the track has no name", () => {
    const { course } = importGpx(climb, "Sunday Loop.gpx");

    expect(course.name).toBe("Sunday Loop");
    expect(course.description).toBe("");
  });

  it("marks the course as the rider's own, unsaved and single-pass", () => {
    const { course } = importGpx(climb, "climb.gpx");

    expect(course.source).toBe("user");
    expect(course.id).toBe("");
    expect(course.laps).toBeUndefined();
  });

  it("produces segments that cover the whole route", () => {
    const { course } = importGpx(climb, "climb.gpx");

    const totalM = course.segments.reduce((sum, s) => sum + s.distanceM, 0);

    expect(totalM).toBeCloseTo(2000, 0);
    expect(course.segments.length).toBeGreaterThan(0);
    expect(course.segments.length).toBeLessThan(20);
  });

  it("classifies a steep route as a climb", () => {
    // 50 m of gain per km.
    expect(importGpx(climb, "c.gpx").course.archetype).toBe("climb");
  });

  it("classifies a gently undulating route as rolling", () => {
    // 2 km gaining 30 m: 15 m/km.
    const rolling = gpxFixture(
      Array.from({ length: 21 }, (_, i) => i * 1.5),
      100,
    );

    expect(importGpx(rolling, "r.gpx").course.archetype).toBe("rolling");
  });

  it("classifies a level route as flat", () => {
    const flat = gpxFixture(Array.from({ length: 21 }, () => 100), 100);

    expect(importGpx(flat, "f.gpx").course.archetype).toBe("flat");
  });

  it("never infers crit", () => {
    expect(importGpx(climb, "c.gpx").course.archetype).not.toBe("crit");
  });

  it("says nothing when no sample needed clamping", () => {
    expect(importGpx(climb, "c.gpx").notices).toEqual([]);
  });

  it("reports how many stretches were clamped", () => {
    // 1 km at 25%, then 1 km flat: the first ten samples clamp.
    const spiky = gpxFixture(
      [...Array.from({ length: 11 }, (_, i) => i * 25), ...Array(10).fill(250)],
      100,
    );

    const { notices } = importGpx(spiky, "s.gpx");

    expect(notices).toHaveLength(1);
    expect(notices[0]).toBe("10 of 20 stretches were clamped to 15%.");
  });

  it("lets a parse failure through to the caller", () => {
    expect(() => importGpx("not a gpx", "bad.gpx")).toThrow(
      "This file has no track data.",
    );
  });
});

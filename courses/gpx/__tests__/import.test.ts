import { importGpx } from "@/courses/gpx/import";
import { decodeRoute, encodeRoute } from "@/courses/route/encode";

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
    expect(notices[0]).toBe(
      "10 of 20 stretches hit 15%, the cap for imported courses. " +
        "The steepest is really 25.0%.",
    );
  });

  it("lets a parse failure through to the caller", () => {
    expect(() => importGpx("not a gpx", "bad.gpx")).toThrow(
      "This file has no track data.",
    );
  });
});

describe("importGpx route", () => {
  it("keeps the route in the course's distance domain through storage", () => {
    // The feature's load-bearing claim, asserted across both halves at once:
    // simplification keeps each survivor's *raw* cumulative distance, and the
    // codec quantises to 0.1 m. Pinning those separately leaves the
    // composition true only by inference.
    //
    // The weave is what gives the test teeth. Each odd point sits ~1.6 m off
    // the straight line — inside the 2 m tolerance, so every one of them is
    // discarded — but the road through them is ~0.25 m longer than the chord
    // the survivors span. A route remeasured along the simplified line would
    // report that shorter figure and miss the segment total by five times the
    // codec's quantum. A dead-straight fixture cannot tell the two apart.
    const weave = `<?xml version="1.0"?><gpx><trk><name>Weave</name><trkseg>${Array.from(
      { length: 21 },
      (_, i) =>
        `<trkpt lat="${45 + i * 100 * DEG_PER_M}" lon="${
          7 + (i % 2 === 0 ? 0 : 0.00002)
        }"><ele>${i * 5}</ele></trkpt>`,
    ).join("")}</trkseg></trk></gpx>`;

    const { course } = importGpx(weave, "weave.gpx");
    const total = course.segments.reduce(
      (sum, segment) => sum + segment.distanceM,
      0,
    );

    const stored = decodeRoute(encodeRoute(course.route!));

    expect(stored[0].distanceM).toBeCloseTo(0, 1);
    expect(stored.at(-1)!.distanceM).toBeCloseTo(total, 1);
  });

  it("attaches a route whose final distance is the course total", () => {
    const { course } = importGpx(climb, "climb.gpx");
    const total = course.segments.reduce(
      (sum, segment) => sum + segment.distanceM,
      0,
    );

    expect(course.route).toBeDefined();
    expect(course.route!.at(-1)!.distanceM).toBeCloseTo(total, 6);
  });

  it("starts the route at the start line", () => {
    const { course } = importGpx(climb, "climb.gpx");

    expect(course.route![0].distanceM).toBeCloseTo(0, 6);
  });

  it("carries latitude and elevation through from the track", () => {
    const { course } = importGpx(climb, "climb.gpx");

    expect(course.route![0].lat).toBeCloseTo(45, 9);
    expect(course.route![0].eleM).toBe(0);
    expect(course.route!.at(-1)!.eleM).toBe(100);
  });

  it("collapses a straight climb to its two endpoints", () => {
    // Every point of `climb` is due north at a constant grade, so nothing in
    // between deviates from the straight line by 2 m.
    const { course } = importGpx(climb, "climb.gpx");

    expect(course.route).toHaveLength(2);
  });

  it("says nothing about coarsening when the point cap does not bite", () => {
    const { notices } = importGpx(climb, "climb.gpx");

    expect(notices.some((notice) => notice.includes("coarser"))).toBe(false);
  });
});

describe("importGpx steep-grade notice", () => {
  it("names the steepest real grade behind the cap", () => {
    // 600 m: two 100 m stretches at 25%, then four inside the cap.
    const gpx = gpxFixture([0, 25, 50, 55, 60, 65, 70], 100);

    const { notices } = importGpx(gpx, "steep.gpx");

    expect(notices[0]).toBe(
      "2 of 6 stretches hit 15%, the cap for imported courses. " +
        "The steepest is really 25.0%.",
    );
  });

  it("reports a steep descent with its sign", () => {
    const gpx = gpxFixture([70, 45, 20, 15, 10, 5, 0], 100);

    const { notices } = importGpx(gpx, "steep.gpx");

    expect(notices[0]).toContain("The steepest is really -25.0%.");
  });

  it("says nothing when no stretch was clamped", () => {
    const gpx = gpxFixture([0, 5, 10, 15, 20, 25, 30], 100);

    expect(importGpx(gpx, "gentle.gpx").notices).toEqual([]);
  });
});

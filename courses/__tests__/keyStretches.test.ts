import {
  ABSORB_M,
  courseKeyStretches,
  FINALE_MAX_FRACTION,
  FINALE_MAX_M,
  FLAT_GRADE_PCT,
  MAX_KEY_STRETCHES,
  MIN_RELIEF_M,
  MIN_STRETCH_M,
  rankedRuns,
} from "@/courses/keyStretches";
import type { Course, CourseSegment } from "@/utilities/types";

const seg = (
  id: string,
  distanceM: number,
  gradePct: number,
): CourseSegment => ({ id, name: id, distanceM, gradePct });

describe("rankedRuns", () => {
  it("finds nothing on a flat course", () => {
    expect(rankedRuns([seg("s0", 5000, 0), seg("s1", 5000, 0.5)])).toEqual([]);
  });

  it("groups consecutive climbing segments into one run", () => {
    const runs = rankedRuns([
      seg("s0", 500, 4),
      seg("s1", 500, 7),
      seg("s2", 500, 5),
    ]);

    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({
      kind: "climb",
      startDistanceM: 0,
      distanceM: 1500,
    });
  });

  it("holds a climb together across a false flat shorter than ABSORB_M", () => {
    const runs = rankedRuns([
      seg("s0", 1000, 6),
      seg("s1", ABSORB_M - 100, 0),
      seg("s2", 1000, 6),
    ]);

    expect(runs).toHaveLength(1);
    expect(runs[0].distanceM).toBe(2000 + ABSORB_M - 100);
  });

  it("keeps a wall shorter than ABSORB_M between two flats", () => {
    // The Crit's shape: quiet road, a short steep wall, quiet road. Flat must
    // not absorb the wall the way a climb absorbs a false flat.
    const runs = rankedRuns([
      seg("s0", 800, -0.3),
      seg("s1", ABSORB_M - 50, 8),
      seg("s2", 550, 0),
    ]);

    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({
      kind: "climb",
      name: "Climb 1",
      startDistanceM: 800,
      distanceM: ABSORB_M - 50,
    });
  });

  it("splits a climb at an interruption longer than ABSORB_M", () => {
    const runs = rankedRuns([
      seg("s0", 1000, 6),
      seg("s1", ABSORB_M + 100, 0),
      seg("s2", 1000, 6),
    ]);

    expect(runs).toHaveLength(2);
    expect(runs.map((r) => r.startDistanceM)).toEqual([0, 1000 + ABSORB_M + 100]);
  });

  it("averages grade by distance and reports net relief", () => {
    // 1000 m at 8% climbs 80 m; 200 m at -2% gives 4 m back. Net 76 m over
    // 1200 m is 6.333…%, and the dip is short enough to be absorbed.
    const runs = rankedRuns([
      seg("s0", 1000, 8),
      seg("s1", 200, -2),
      seg("s2", 200, 8),
    ]);

    expect(runs).toHaveLength(1);
    expect(runs[0].reliefM).toBeCloseTo(92, 6);
    expect(runs[0].gradePct).toBeCloseTo((80 - 4 + 16) / 14, 6);
  });

  it("treats a grade inside the dead band as flat", () => {
    const gentle = FLAT_GRADE_PCT - 0.1;
    // 10 km at just under the dead band would clear MIN_RELIEF_M on relief
    // alone, so only the dead band can be rejecting it.
    expect(rankedRuns([seg("s0", 10_000, gentle)])).toEqual([]);
  });

  it("rejects a run below MIN_RELIEF_M", () => {
    // 200 m at 5% gains 10 m — real terrain, not a key stretch.
    expect(rankedRuns([seg("s0", 200, 5)])).toEqual([]);
    expect(MIN_RELIEF_M).toBe(20);
  });

  it("recognises descents as well as climbs", () => {
    const runs = rankedRuns([seg("s0", 2000, -5)]);

    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ kind: "descent", name: "Descent 1" });
    expect(runs[0].reliefM).toBeCloseTo(100, 6);
  });

  it("keeps the biggest and leaves the finale a slot", () => {
    // Twelve climbs of descending relief, separated by long flats so none merge.
    const segments: CourseSegment[] = [];
    for (let i = 0; i < 12; i++) {
      segments.push(seg(`c${i}`, 1000, 8 - i * 0.5));
      segments.push(seg(`f${i}`, 1000, 0));
    }

    const runs = rankedRuns(segments);

    expect(runs).toHaveLength(MAX_KEY_STRETCHES - 1);
    // The two shallowest are the ones dropped.
    expect(runs.map((r) => r.startDistanceM)).toEqual([
      0, 2000, 4000, 6000, 8000, 10_000, 12_000, 14_000, 16_000,
    ]);
  });

  it("numbers and identifies survivors in course order", () => {
    const runs = rankedRuns([
      seg("s0", 1000, 6),
      seg("s1", 1000, 0),
      seg("s2", 1000, -6),
      seg("s3", 1000, 0),
      seg("s4", 1000, 4),
    ]);

    expect(runs.map((r) => r.id)).toEqual(["k0", "k1", "k2"]);
    expect(runs.map((r) => r.name)).toEqual(["Climb 1", "Descent 1", "Climb 2"]);
  });
});

const course = (segments: CourseSegment[], laps?: number): Course => ({
  id: "course:test",
  name: "Test",
  description: "",
  archetype: "rolling",
  source: "catalog",
  laps,
  segments,
});

/** 20 km: a 2 km climb, 2 km down, then 16 km of flat run-out. */
const withClimb = () =>
  course([seg("s0", 2000, 6), seg("s1", 2000, -6), seg("s2", 16_000, 0)]);

describe("courseKeyStretches", () => {
  it("finds nothing on an empty course", () => {
    expect(courseKeyStretches(course([]))).toEqual([]);
  });

  it("always ends with the last 5 km", () => {
    const stretches = courseKeyStretches(withClimb());
    const finale = stretches[stretches.length - 1];

    expect(finale).toMatchObject({
      id: "finale",
      kind: "finale",
      name: "Last 5.0 km",
      lap: 0,
      startDistanceM: 15_000,
      distanceM: FINALE_MAX_M,
    });
  });

  it("gives a flat course the finale and nothing else", () => {
    const stretches = courseKeyStretches(course([seg("s0", 20_000, 0)]));

    expect(stretches).toHaveLength(1);
    expect(stretches[0].kind).toBe("finale");
  });

  it("places the ranked runs ahead of the finale", () => {
    const stretches = courseKeyStretches(withClimb());

    expect(stretches.map((s) => s.name)).toEqual([
      "Climb 1",
      "Descent 1",
      "Last 5.0 km",
    ]);
    expect(stretches.map((s) => s.startDistanceM)).toEqual([0, 2000, 15_000]);
  });

  it("scales the finale to a course shorter than 5 km", () => {
    // A 4 km lap: a quarter of it is 1 km.
    const stretches = courseKeyStretches(course([seg("s0", 4000, 0)]));

    expect(stretches[0]).toMatchObject({
      name: "Last 1.0 km",
      startDistanceM: 3000,
      distanceM: 4000 * FINALE_MAX_FRACTION,
    });
  });

  it("cuts a climb short at the finale and gives it its own id", () => {
    // A 10 km course whose climb runs from 4 km to 8 km, straddling the 7.5 km
    // finale line (10 km * 0.25 = 2.5 km of run-in).
    const stretches = courseKeyStretches(
      course([
        seg("s0", 4000, 0),
        seg("s1", 4000, 6),
        seg("s2", 2000, 0),
      ]),
    );

    expect(stretches[0]).toMatchObject({
      id: "k0-cut",
      name: "Climb 1",
      startDistanceM: 4000,
      distanceM: 3500,
    });
    // 3500 m at 6% is 210 m of the original 240 m.
    expect(stretches[0].reliefM).toBeCloseTo(210, 6);
    expect(stretches[0].gradePct).toBeCloseTo(6, 6);
  });

  it("drops a stretch lying wholly inside the finale", () => {
    // A 20 km course with a climb from 17 km to 19 km, well inside the last 5.
    const stretches = courseKeyStretches(
      course([seg("s0", 17_000, 0), seg("s1", 2000, 6), seg("s2", 1000, 0)]),
    );

    expect(stretches.map((s) => s.kind)).toEqual(["finale"]);
  });

  it("drops a cut stretch left shorter than MIN_STRETCH_M", () => {
    // A 20 km course with a climb from 14.9 km to 17 km. The finale starts at
    // 15 km, leaving 100 m of climb — under the floor.
    const stretches = courseKeyStretches(
      course([seg("s0", 14_900, 0), seg("s1", 2100, 8), seg("s2", 3000, 0)]),
    );

    expect(stretches.map((s) => s.kind)).toEqual(["finale"]);
    expect(MIN_STRETCH_M).toBe(200);
  });

  it("repeats the lap's stretches with stable ids and rising distance", () => {
    // Three laps of 4 km: a 1 km climb then 3 km flat.
    const stretches = courseKeyStretches(
      course([seg("s0", 1000, 8), seg("s1", 3000, 0)], 3),
    );

    const climbs = stretches.filter((s) => s.kind === "climb");

    expect(climbs.map((s) => s.id)).toEqual(["k0", "k0", "k0"]);
    expect(climbs.map((s) => s.lap)).toEqual([0, 1, 2]);
    expect(climbs.map((s) => s.startDistanceM)).toEqual([0, 4000, 8000]);
  });

  it("gives a lapped course exactly one finale, on the last lap", () => {
    const stretches = courseKeyStretches(
      course([seg("s0", 1000, 8), seg("s1", 3000, 0)], 3),
    );

    const finales = stretches.filter((s) => s.kind === "finale");

    expect(finales).toHaveLength(1);
    expect(finales[0]).toMatchObject({ lap: 2, startDistanceM: 9000 });
  });
});

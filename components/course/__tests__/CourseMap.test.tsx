import { render } from "@testing-library/react-native";
import React from "react";
import { processColor } from "react-native";

import {
  CHEVRON_INTERVAL_PX,
  CourseMap,
  courseMapGeometry,
  courseMapProjection,
  DISPLAY_TOLERANCE_PX,
  FOLLOW_RADIUS_M,
  chevronPoints,
  stretchPath,
} from "@/components/course/CourseMap";
import type { MapVertex } from "@/components/course/CourseMap";
import { HUD } from "@/constants/hud";
import { STRETCH_COLORS } from "@/constants/gradeColors";
import { routePointAt, routeSlice } from "@/courses/route/lookup";
import type { KeyStretch, RoutePoint } from "@/utilities/types";

/** A route due east along the equator, one point every 100 m of distance. */
const eastward = (count: number): RoutePoint[] =>
  Array.from({ length: count }, (_, i) => ({
    lat: 0,
    lon: i * 0.001,
    eleM: 0,
    distanceM: i * 100,
  }));

describe("courseMapGeometry", () => {
  it("draws nothing for an empty route", () => {
    expect(courseMapGeometry([], 0, 300, 90)).toEqual({
      path: "",
      donePath: "",
      marker: null,
    });
  });

  it("draws nothing for a single point", () => {
    expect(courseMapGeometry(eastward(1), 0, 300, 90).path).toBe("");
  });

  it("fits a straight route across the frame inside the padding", () => {
    const { path } = courseMapGeometry(eastward(2), undefined, 300, 90);

    // 6 px padding either side of a 300 px frame.
    expect(path).toBe("M 6.00 45.00 L 294.00 45.00");
  });

  it("puts north at the top", () => {
    const route: RoutePoint[] = [
      { lat: 0, lon: 0, eleM: 0, distanceM: 0 },
      { lat: 0.001, lon: 0, eleM: 0, distanceM: 111 },
    ];

    const { path } = courseMapGeometry(route, undefined, 90, 300);
    const [, startY, , endY] = path.match(/[\d.]+/g)!.map(Number);

    expect(endY).toBeLessThan(startY);
  });

  it("keeps a square route square rather than stretching it to the frame", () => {
    // A closed square: equal spans north-south and east-west at the equator.
    const route: RoutePoint[] = [
      { lat: 0, lon: 0, eleM: 0, distanceM: 0 },
      { lat: 0, lon: 0.001, eleM: 0, distanceM: 111 },
      { lat: 0.001, lon: 0.001, eleM: 0, distanceM: 222 },
      { lat: 0.001, lon: 0, eleM: 0, distanceM: 333 },
    ];

    const { path } = courseMapGeometry(route, undefined, 300, 90);
    const numbers = path.match(/[\d.]+/g)!.map(Number);
    const xs = numbers.filter((_, i) => i % 2 === 0);
    const ys = numbers.filter((_, i) => i % 2 === 1);

    // Both spans scale by the same factor, so the square stays square.
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(
      Math.max(...ys) - Math.min(...ys),
      6,
    );
  });

  it("places the marker at the rider's distance", () => {
    const { marker } = courseMapGeometry(eastward(3), 100, 300, 90);

    // Halfway along a 200 m route: the centre of the drawn line.
    expect(marker!.x).toBeCloseTo(150, 6);
  });

  it("draws the ridden stretch from the start of the line to the rider", () => {
    const { path, donePath } = courseMapGeometry(eastward(3), 100, 300, 90);

    expect(path).toBe("M 6.00 45.00 L 294.00 45.00");
    // Halfway along: the ridden line stops where the marker sits.
    expect(donePath).toBe("M 6.00 45.00 L 150.00 45.00");
  });

  it("rides nothing at the start line", () => {
    expect(courseMapGeometry(eastward(3), 0, 300, 90).donePath).toBe("");
  });

  it("rides the whole line at the finish", () => {
    const { path, donePath } = courseMapGeometry(eastward(3), 200, 300, 90);

    expect(donePath).toBe(path);
  });

  it("omits the ridden stretch when no distance is given", () => {
    const { donePath } = courseMapGeometry(eastward(3), undefined, 300, 90);

    expect(donePath).toBe("");
  });

  it("thins the ridden stretch the same way it thins the line", () => {
    // 2500 collinear points behind the rider collapse to two endpoints.
    const { donePath } = courseMapGeometry(eastward(5000), 250_000, 300, 90);

    expect(donePath.split("L")).toHaveLength(2);
  });

  it("omits the marker when no distance is given", () => {
    expect(courseMapGeometry(eastward(3), undefined, 300, 90).marker).toBeNull();
  });

  it("thins a route the renderer could not take", () => {
    // 5000 collinear points collapse to the two endpoints.
    const { path } = courseMapGeometry(eastward(5000), undefined, 300, 90);

    expect(path.split("L")).toHaveLength(2);
  });

  it("produces a different marker position for a follow window than for the whole route", () => {
    // A 10 km route with the rider 2 km in — a fifth of the way along. In the
    // whole-route view the marker sits a fifth across the frame; in a +/-1 km
    // window it is dead centre, because the window is centred on the rider.
    const route = eastward(101);

    const whole = courseMapGeometry(route, 2000, 300, 90);
    const window = courseMapGeometry(
      routeSlice(route, 2000, 1000),
      2000,
      300,
      90,
    );

    expect(whole.marker!.x).toBeCloseTo(6 + 288 * 0.2, 6);
    expect(window.marker!.x).toBeCloseTo(150, 6);
  });
});

describe("CourseMap", () => {
  it("renders nothing without a route", async () => {
    const { queryByTestId } = await render(<CourseMap route={[]} />);

    expect(queryByTestId("course-map")).toBeNull();
  });

  it("renders the line and the marker", async () => {
    const { getByTestId } = await render(
      <CourseMap route={eastward(10)} distanceM={400} />,
    );

    expect(getByTestId("course-map")).toBeTruthy();
    expect(getByTestId("course-map-marker")).toBeTruthy();
  });

  it("paints the ridden stretch in the accent colour", async () => {
    const { getByTestId } = await render(
      <CourseMap route={eastward(10)} distanceM={400} />,
    );

    // react-native-svg hands the renderer a processed colour, not the string.
    expect(getByTestId("course-map-done").props.stroke.payload).toBe(
      processColor(HUD.accent),
    );
  });

  it("renders no ridden stretch without a rider on the route", async () => {
    const { queryByTestId } = await render(<CourseMap route={eastward(10)} />);

    expect(queryByTestId("course-map-done")).toBeNull();
  });

  it("ends the ridden stretch at the marker inside a follow window", async () => {
    const { getByTestId } = await render(
      <CourseMap
        route={eastward(101)}
        distanceM={2000}
        followRadiusM={1000}
        width={300}
        height={90}
      />,
    );

    const done: string = getByTestId("course-map-done").props.d;
    const [, x] = done.split(" ").slice(-3);

    // The window's own start is ridden ground, and the line stops dead centre.
    expect(done.startsWith("M 6.00")).toBe(true);
    expect(Number(x)).toBeCloseTo(150, 6);
  });

  it("wires followRadiusM through to a windowed route, not the whole one", async () => {
    // Same fixture and expectation as the geometry-level test above, but
    // driven through the component's props — this is what actually exercises
    // the useMemo in CourseMap that decides whether to call routeSlice.
    const route = eastward(101);

    const { getByTestId } = await render(
      <CourseMap
        route={route}
        distanceM={2000}
        followRadiusM={1000}
        width={300}
        height={90}
      />,
    );

    // Follow window: the rider sits dead centre of a +/-1 km slice.
    expect(getByTestId("course-map-marker").props.cx).toBeCloseTo(150, 6);
  });
});

describe("constants", () => {
  it("pins the follow window and the display tolerance", () => {
    expect(FOLLOW_RADIUS_M).toBe(2000);
    expect(DISPLAY_TOLERANCE_PX).toBe(0.5);
  });

  it("pins the chevron interval", () => {
    expect(CHEVRON_INTERVAL_PX).toBe(50);
  });
});

const climb = (startDistanceM: number, distanceM: number): KeyStretch => ({
  id: "k0",
  lap: 0,
  name: "Climb 1",
  kind: "climb",
  startDistanceM,
  distanceM,
  gradePct: 6,
  reliefM: 100,
});

describe("stretchPath", () => {
  it("starts and ends on the boundary, not on the nearest corner", () => {
    // A 1 km straight route drawn across a 300 px frame. The stretch runs from
    // 250 m to 750 m, which is nowhere near a stored point after thinning.
    const { vertices, project } = courseMapProjection(eastward(11), 300, 90);
    const from = project(routePointAt(eastward(11), 250)!);
    const to = project(routePointAt(eastward(11), 750)!);

    const d = stretchPath(vertices, from, to, 250, 750);

    // 6 px padding, 288 px of line: a quarter along is 78, three quarters 222.
    expect(d).toBe("M 78.00 45.00 L 222.00 45.00");
  });

  it("draws nothing for an empty range", () => {
    const { vertices, project } = courseMapProjection(eastward(11), 300, 90);
    const at = project(routePointAt(eastward(11), 500)!);

    expect(stretchPath(vertices, at, at, 500, 500)).toBe("");
  });

  it("draws nothing without both endpoints", () => {
    const { vertices, project } = courseMapProjection(eastward(11), 300, 90);
    const at = project(routePointAt(eastward(11), 500)!);

    expect(stretchPath(vertices, null, at, 250, 750)).toBe("");
    expect(stretchPath(vertices, at, null, 250, 750)).toBe("");
  });
});

describe("CourseMap key stretches", () => {
  it("draws no highlights when none are given", async () => {
    const { queryByTestId } = await render(
      <CourseMap route={eastward(11)} distanceM={400} />,
    );

    expect(queryByTestId("course-map-stretch-k0")).toBeNull();
  });

  it("paints a stretch in its kind's colour", async () => {
    const { getByTestId } = await render(
      <CourseMap
        route={eastward(11)}
        distanceM={400}
        stretches={[climb(250, 500)]}
      />,
    );

    expect(getByTestId("course-map-stretch-k0").props.stroke.payload).toBe(
      processColor(STRETCH_COLORS.climb),
    );
  });

  it("clips a stretch running out of the follow window to the frame edge", async () => {
    // A 10 km route, rider at 2 km, +/-1 km window: the window covers
    // 1000-3000 m. The stretch runs 2500-5000 m, so it must stop at 3000 m —
    // the right-hand edge of the drawn line, 294 px in.
    const { getByTestId } = await render(
      <CourseMap
        route={eastward(101)}
        distanceM={2000}
        followRadiusM={1000}
        stretches={[climb(2500, 2500)]}
        width={300}
        height={90}
      />,
    );

    const d: string = getByTestId("course-map-stretch-k0").props.d;
    const [, x] = d.split(" ").slice(-3);

    expect(Number(x)).toBeCloseTo(294, 6);
  });

  it("draws nothing for a stretch outside the follow window", async () => {
    const { queryByTestId } = await render(
      <CourseMap
        route={eastward(101)}
        distanceM={2000}
        followRadiusM={1000}
        stretches={[climb(6000, 1000)]}
        width={300}
        height={90}
      />,
    );

    expect(queryByTestId("course-map-stretch-k0")).toBeNull();
  });

  /** A second stretch with a different id so testIDs don't collide. */
  const climb2 = (
    startDistanceM: number,
    distanceM: number,
  ): KeyStretch => ({
    id: "k1",
    lap: 0,
    name: "Climb 2",
    kind: "climb",
    startDistanceM,
    distanceM,
    gradePct: 5,
    reliefM: 80,
  });

  it("shows only the current stretch and the next one", async () => {
    // Rider at 1500 m, past the first climb (250-750) and before the second
    // (2000-2500).
    const { getByTestId, queryByTestId } = await render(
      <CourseMap
        route={eastward(101)}
        distanceM={1500}
        stretches={[climb(250, 500), climb2(2000, 500)]}
        width={300}
        height={90}
      />,
    );

    // The past stretch is hidden.
    expect(queryByTestId("course-map-stretch-k0")).toBeNull();
    // The next one renders.
    expect(getByTestId("course-map-stretch-k1")).toBeTruthy();
  });

  it("shows both the current stretch and the next one together", async () => {
    // Rider inside the first climb (250-750) at 400 m; second climb ahead.
    const { getByTestId } = await render(
      <CourseMap
        route={eastward(101)}
        distanceM={400}
        stretches={[climb(250, 500), climb2(2000, 500)]}
        width={300}
        height={90}
      />,
    );

    expect(getByTestId("course-map-stretch-k0")).toBeTruthy();
    expect(getByTestId("course-map-stretch-k1")).toBeTruthy();
  });

  /** A third stretch, so "all" cannot be mistaken for "the first two". */
  const climb3 = (
    startDistanceM: number,
    distanceM: number,
  ): KeyStretch => ({
    id: "k2",
    lap: 0,
    name: "Climb 3",
    kind: "climb",
    startDistanceM,
    distanceM,
    gradePct: 4,
    reliefM: 60,
  });

  it("paints every stretch when there is no rider on the line", async () => {
    // The course-detail preview: a route and its stretches, nobody riding it.
    // With no rider there is no "current" and no "next" to mean anything.
    const { getByTestId } = await render(
      <CourseMap
        route={eastward(101)}
        stretches={[climb(250, 500), climb2(2000, 500), climb3(5000, 500)]}
        width={300}
        height={90}
      />,
    );

    expect(getByTestId("course-map-stretch-k0")).toBeTruthy();
    expect(getByTestId("course-map-stretch-k1")).toBeTruthy();
    expect(getByTestId("course-map-stretch-k2")).toBeTruthy();
  });

  it("still looks ahead from a rider sitting on the start line", async () => {
    // Distance 0 is a rider, not an absence: the lookahead still applies and
    // the third climb stays off the line.
    const { getByTestId, queryByTestId } = await render(
      <CourseMap
        route={eastward(101)}
        distanceM={0}
        stretches={[climb(250, 500), climb2(2000, 500), climb3(5000, 500)]}
        width={300}
        height={90}
      />,
    );

    // Nothing is current at 0 m; the first climb is next.
    expect(getByTestId("course-map-stretch-k0")).toBeTruthy();
    expect(queryByTestId("course-map-stretch-k1")).toBeNull();
    expect(queryByTestId("course-map-stretch-k2")).toBeNull();
  });
});

describe("chevronPoints", () => {
  const line = (count: number, xStep: number): MapVertex[] =>
    Array.from({ length: count }, (_, i) => ({
      x: 6 + i * xStep,
      y: 45,
      distanceM: i * 100,
    }));

  it("returns empty for fewer than two vertices", () => {
    expect(chevronPoints([], 50)).toEqual([]);
    expect(chevronPoints([{ x: 0, y: 0, distanceM: 0 }], 50)).toEqual([]);
  });

  it("returns empty for a route shorter than half the interval", () => {
    // Two points 10 px apart, interval 50: 10 < 25, no chevrons.
    expect(chevronPoints(line(2, 10), 50)).toEqual([]);
  });

  it("places chevrons at regular pixel intervals along a straight line", () => {
    // 5 points at 6, 81, 156, 231, 306 — 300 px drawn, interval 50. The first
    // chevron sits 50 px along the line, so on a line starting at x = 6 it
    // lands at x = 56.
    const result = chevronPoints(line(5, 75), 50);

    // 50, 100, 150, 200, 250, 300 px along = six chevrons, at x = 56..306.
    expect(result.length).toBe(6);
    expect(result[0].x).toBeCloseTo(56, 6);
    expect(result[result.length - 1].x).toBeCloseTo(306, 6);
    // Straight east — all angles zero.
    expect(result.every((c) => c.angle === 0)).toBe(true);
  });

  it("angles each chevron along its segment", () => {
    // Four vertices forming a diamond: the angle flips direction twice.
    const diamond: MapVertex[] = [
      { x: 6, y: 45, distanceM: 0 },
      { x: 150, y: 6, distanceM: 100 }, // northeast
      { x: 294, y: 45, distanceM: 200 }, // east
      { x: 150, y: 84, distanceM: 300 }, // southwest
    ];

    const result = chevronPoints(diamond, 60);

    expect(result.length).toBeGreaterThan(0);
    // First segment goes northeast (up and right): angle < 0 in SVG y-down.
    expect(result[0].angle).toBeLessThan(0);
    // The segment flipping back should produce different angles.
    const angles = result.map((c) => c.angle);
    expect(new Set(angles).size).toBeGreaterThan(1);
  });

  it("places a trailing chevron when the remaining tail is at least half an interval", () => {
    // Two points 80 px apart (x = 6 and x = 86). Interval 50. One at 50 px
    // along (x = 56), remaining 30 >= 25 → one at the very end (x = 86). Total 2.
    const result = chevronPoints(line(2, 80), 50);
    expect(result.length).toBe(2);
    expect(result[0].x).toBeCloseTo(56, 6);
    expect(result[1].x).toBeCloseTo(86, 6);
  });

  it("skips the trailing chevron when the tail is shorter than half an interval", () => {
    // Two points 60 px apart. Interval 50. One at 50, remaining 10 < 25 → skip.
    const result = chevronPoints(line(2, 60), 50);
    expect(result.length).toBe(1);
  });
});

describe("CourseMap direction chevrons", () => {
  it("renders direction chevrons on a route", async () => {
    const { getByTestId } = await render(<CourseMap route={eastward(11)} />);

    expect(getByTestId("course-map-direction")).toBeTruthy();
    // At least one chevron rendered on a 1 km route drawn at 300 px.
    expect(getByTestId("direction-chevron-0")).toBeTruthy();
  });

  it("renders no chevrons without a route", async () => {
    const { queryByTestId } = await render(<CourseMap route={[]} />);

    expect(queryByTestId("course-map-direction")).toBeNull();
  });

  it("renders no chevrons on a single-point route", async () => {
    const { queryByTestId } = await render(<CourseMap route={eastward(1)} />);

    expect(queryByTestId("course-map-direction")).toBeNull();
  });

  it("paints chevrons in the muted colour", async () => {
    const { getByTestId } = await render(<CourseMap route={eastward(11)} />);

    expect(getByTestId("direction-chevron-0").props.stroke.payload).toBe(
      processColor(HUD.muted),
    );
  });

  it("draws chevrons behind stretch highlights", async () => {
    // The chevron group renders before stretch highlights, so a stretch
    // covers a chevron at the same test point — same stacking as the base line.
    const { getByTestId } = await render(
      <CourseMap route={eastward(11)} stretches={[climb(250, 500)]} />,
    );

    // Both draw, and the chevron group appears in the tree.
    expect(getByTestId("course-map-direction")).toBeTruthy();
    expect(getByTestId("course-map-stretch-k0")).toBeTruthy();
  });
});

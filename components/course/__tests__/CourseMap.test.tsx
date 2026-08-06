import { render } from "@testing-library/react-native";
import React from "react";

import {
  CourseMap,
  courseMapGeometry,
  DISPLAY_TOLERANCE_PX,
  FOLLOW_RADIUS_M,
} from "@/components/course/CourseMap";
import { routeSlice } from "@/courses/route/lookup";
import type { RoutePoint } from "@/utilities/types";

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
});

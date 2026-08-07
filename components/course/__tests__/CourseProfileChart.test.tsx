import { render } from "@testing-library/react-native";
import React from "react";

import {
  courseProfileGeometry,
  CourseProfileChart,
  markerX,
  markerY,
  roundedProfilePath,
} from "@/components/course/CourseProfileChart";
import { gradeColor, GRADE_COLORS } from "@/constants/gradeColors";
import { expandCourse } from "@/courses/expand";
import type { Course } from "@/utilities/types";

const course: Course = {
  id: "course:test",
  name: "Test",
  description: "",
  archetype: "rolling",
  source: "catalog",
  segments: [
    { id: "s0", name: "Flat", distanceM: 1000, gradePct: 0 },
    { id: "s1", name: "Up", distanceM: 1000, gradePct: 5 },
    { id: "s2", name: "Down", distanceM: 1000, gradePct: -5 },
  ],
};

const segments = expandCourse(course);

describe("gradeColor", () => {
  it("separates descents, flats and climbs", () => {
    expect(gradeColor(-4)).toBe(GRADE_COLORS.descent);
    expect(gradeColor(0)).toBe(GRADE_COLORS.flat);
    expect(gradeColor(3)).toBe(GRADE_COLORS.gentle);
    expect(gradeColor(6)).toBe(GRADE_COLORS.steep);
    expect(gradeColor(8)).toBe(GRADE_COLORS.wall);
  });
});

describe("courseProfileGeometry", () => {
  it("returns one band per segment", () => {
    expect(courseProfileGeometry(segments, 300, 100).bands).toHaveLength(3);
  });

  it("spans the full width", () => {
    const { bands } = courseProfileGeometry(segments, 300, 100);

    expect(bands[0].x).toBe(0);
    expect(bands[2].x + bands[2].width).toBeCloseTo(300, 5);
  });

  it("puts the high point at the top and the low point at the bottom", () => {
    const { bands } = courseProfileGeometry(segments, 300, 100);

    // Elevation runs 0 -> 0 -> 50 -> 0. The summit is the top of band 1's end.
    expect(bands[1].yEnd).toBe(0);
    expect(bands[0].yStart).toBe(100);
  });

  it("colours each band by its gradient", () => {
    const { bands } = courseProfileGeometry(segments, 300, 100);

    expect(bands[1].color).toBe(GRADE_COLORS.steep);
    expect(bands[2].color).toBe(GRADE_COLORS.descent);
  });

  it("survives a dead-flat course without dividing by zero", () => {
    const flat = expandCourse({
      ...course,
      segments: [{ id: "f0", name: "Flat", distanceM: 1000, gradePct: 0 }],
    });

    const { bands } = courseProfileGeometry(flat, 300, 100);

    expect(bands).toHaveLength(1);
    expect(Number.isFinite(bands[0].yStart)).toBe(true);
  });

  it("returns nothing for an empty course", () => {
    expect(courseProfileGeometry([], 300, 100).bands).toEqual([]);
  });
});

describe("roundedProfilePath", () => {
  const { bands } = courseProfileGeometry(segments, 300, 100);

  it("returns an empty path for no bands", () => {
    expect(roundedProfilePath([], 100, 12)).toBe("");
  });

  it("traces sharp corners when radius is zero", () => {
    const d = roundedProfilePath(bands, 100, 0);

    expect(d).toContain(`M ${bands[0].x} 100`);
    expect(d).not.toMatch(/\bQ\b/);
    expect(d.endsWith("Z")).toBe(true);
    // Summit is the kink between climb and descent.
    expect(d).toContain(`L ${bands[1].x + bands[1].width} ${bands[1].yEnd}`);
  });

  it("fillets interior kinks without moving the endpoints", () => {
    const d = roundedProfilePath(bands, 100, 12);
    const first = bands[0];
    const last = bands[bands.length - 1];

    expect(d.startsWith(`M ${first.x} 100`)).toBe(true);
    expect(d).toMatch(/\bQ\b/);
    expect(d).toContain(`L ${first.x} ${first.yStart}`);
    expect(d).toContain(
      `L ${last.x + last.width} ${last.yEnd}`,
    );
    expect(d).toContain(`L ${last.x + last.width} 100`);
    expect(d.endsWith("Z")).toBe(true);
  });
});

describe("markerX", () => {
  it("maps distance onto the chart width", () => {
    expect(markerX(0, 3000, 300)).toBe(0);
    expect(markerX(1500, 3000, 300)).toBe(150);
    expect(markerX(3000, 3000, 300)).toBe(300);
  });

  it("clamps beyond the finish", () => {
    expect(markerX(9999, 3000, 300)).toBe(300);
    expect(markerX(-10, 3000, 300)).toBe(0);
  });

  it("is zero for a zero-length course", () => {
    expect(markerX(100, 0, 300)).toBe(0);
  });
});

describe("markerY", () => {
  const { bands } = courseProfileGeometry(segments, 300, 100);

  it("starts on the ridge at the start line", () => {
    expect(markerY(0, bands)).toBe(bands[0].yStart);
  });

  it("ends on the ridge at the finish", () => {
    const last = bands[bands.length - 1];

    expect(markerY(300, bands)).toBe(last.yEnd);
  });

  it("climbs with the band it sits in", () => {
    // Band 1 is the 5% climb, spanning x 100..200 and y 100..0.
    expect(markerY(150, bands)).toBeCloseTo(50, 5);
    expect(markerY(175, bands)).toBeCloseTo(25, 5);
  });

  it("holds level across a flat band", () => {
    expect(markerY(50, bands)).toBe(bands[0].yStart);
  });

  it("is zero for a course with no bands", () => {
    expect(markerY(10, [])).toBe(0);
  });
});

describe("CourseProfileChart", () => {
  it("renders a band per segment", async () => {
    const view = await render(<CourseProfileChart segments={segments} />);

    expect(view.getByTestId("course-profile-chart")).toBeTruthy();
    expect(view.getByTestId("profile-band-0")).toBeTruthy();
    expect(view.getByTestId("profile-band-2")).toBeTruthy();
  });

  it("shows the rider marker only when a distance is given", async () => {
    const without = await render(<CourseProfileChart segments={segments} />);
    expect(without.queryByTestId("course-profile-marker")).toBeNull();

    const with_ = await render(
      <CourseProfileChart segments={segments} distanceM={1500} />,
    );
    expect(with_.getByTestId("course-profile-marker")).toBeTruthy();
  });

  it("rides the marker up the profile rather than straight across", async () => {
    const start = await render(
      <CourseProfileChart
        segments={segments}
        distanceM={0}
        width={300}
        height={100}
      />,
    );
    const midClimb = await render(
      <CourseProfileChart
        segments={segments}
        distanceM={1500}
        width={300}
        height={100}
      />,
    );

    const startY = start.getByTestId("course-profile-marker").props.cy;
    const climbY = midClimb.getByTestId("course-profile-marker").props.cy;

    expect(startY).toBeGreaterThan(climbY);
    expect(climbY).toBeCloseTo(50, 5);
  });

  it("keeps the marker inside the chart at the summit", async () => {
    // The summit sits at y = 0, where a centred dot would be half clipped.
    const view = await render(
      <CourseProfileChart
        segments={segments}
        distanceM={2000}
        width={300}
        height={100}
      />,
    );

    const marker = view.getByTestId("course-profile-marker");

    expect(marker.props.cy).toBeGreaterThanOrEqual(marker.props.r);
  });
});

import { fireEvent, render } from "@testing-library/react-native";
import React from "react";

import { CourseStatTiles } from "@/components/course/CourseStatTiles";

const props = {
  distanceM: 2400,
  remainingM: 16_800,
  elevationGainM: 22,
  elapsedSec: 120,
  avgWatts: 210,
  matchesBurned: 2,
};

const renderTiles = () => render(<CourseStatTiles {...props} />);

describe("CourseStatTiles", () => {
  it("starts collapsed, showing only covered and total time", async () => {
    const view = await renderTiles();

    expect(view.getByText("Covered")).toBeTruthy();
    expect(view.getByText("2.4 km")).toBeTruthy();
    expect(view.getByText("Total time")).toBeTruthy();
    expect(view.getByText("02:00")).toBeTruthy();

    expect(view.queryByText("To go")).toBeNull();
    expect(view.queryByText("Climbed")).toBeNull();
    expect(view.queryByText("Avg power")).toBeNull();
    expect(view.queryByText("Matches")).toBeNull();
  });

  it("reveals the remaining four figures when expanded", async () => {
    const view = await renderTiles();

    await fireEvent.press(view.getByTestId("course-stats-toggle"));

    expect(view.getByText("16.8 km")).toBeTruthy();
    expect(view.getByText("22 m")).toBeTruthy();
    expect(view.getByText("210")).toBeTruthy();
    expect(view.getByText("2")).toBeTruthy();
    // Covered and total time stay put rather than moving into the full set.
    expect(view.getByText("2.4 km")).toBeTruthy();
    expect(view.getByText("02:00")).toBeTruthy();
  });

  it("collapses again on a second press", async () => {
    const view = await renderTiles();
    const toggle = view.getByTestId("course-stats-toggle");

    await fireEvent.press(toggle);
    await fireEvent.press(toggle);

    expect(view.queryByText("Avg power")).toBeNull();
  });

  it("tells assistive tech which way the toggle goes", async () => {
    const view = await renderTiles();

    expect(view.getByLabelText("Show all stats")).toBeTruthy();

    await fireEvent.press(view.getByTestId("course-stats-toggle"));

    expect(view.getByLabelText("Show fewer stats")).toBeTruthy();
  });
});

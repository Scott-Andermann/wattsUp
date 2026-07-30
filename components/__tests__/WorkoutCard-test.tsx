import { render } from "@testing-library/react-native";
import React from "react";

import { formatDuration, WorkoutCard } from "@/components/WorkoutCard";
import type { Workout } from "@/utilities/types";

const workout: Workout = {
  id: "catalog:antelope",
  name: "Antelope",
  description: "Two twenty-minute sweet spot blocks.",
  source: "catalog",
  segments: [
    {
      kind: "repeat",
      id: "s0",
      reps: 2,
      children: [
        { id: "c0", duration: 1200, powerValue: 90, powerEndValue: null, powerType: "percent", targetRpm: null },
        { id: "c1", duration: 240, powerValue: 55, powerEndValue: null, powerType: "percent", targetRpm: null },
      ],
    },
  ],
};

describe("formatDuration", () => {
  it.each([
    [1800, "30m"],
    [3600, "1h"],
    [4500, "1h 15m"],
    [5400, "1h 30m"],
  ])("formats %i seconds as %s", (sec, expected) => {
    expect(formatDuration(sec)).toBe(expected);
  });
});

const generatedWorkout: Workout = {
  id: "ftp-ramp",
  name: "FTP Ramp Test",
  description: "TrainerRoad-style ramp test.",
  source: "catalog",
  segments: [],
  mode: "ftpRamp",
};

describe("WorkoutCard", () => {
  it("shows the description and no profile chart for a generated workout", async () => {
    const { getByText, queryByTestId } = await render(
      <WorkoutCard workout={generatedWorkout} ftp={250} onPress={jest.fn()} />
    );
    expect(getByText("FTP Ramp Test")).toBeTruthy();
    expect(getByText("TrainerRoad-style ramp test.")).toBeTruthy();
    expect(queryByTestId("workout-profile-chart")).toBeNull();
  });

  it("shows the workout name", async () => {
    const { getByText } = await render(
      <WorkoutCard workout={workout} ftp={250} onPress={jest.fn()} />
    );
    expect(getByText("Antelope")).toBeTruthy();
  });

  it("shows the derived duration and type", async () => {
    const { getByText } = await render(
      <WorkoutCard workout={workout} ftp={250} onPress={jest.fn()} />
    );
    expect(getByText("48m")).toBeTruthy();
    expect(getByText("Sweet Spot")).toBeTruthy();
  });

  it("shows the derived TSS", async () => {
    const { getByTestId } = await render(
      <WorkoutCard workout={workout} ftp={250} onPress={jest.fn()} />
    );
    expect(getByTestId("workout-card-tss").props.children).toMatch(/TSS/);
  });

  it("renders a profile preview", async () => {
    const { getByTestId } = await render(
      <WorkoutCard workout={workout} ftp={250} onPress={jest.fn()} />
    );
    expect(getByTestId("workout-profile-chart")).toBeTruthy();
  });
});

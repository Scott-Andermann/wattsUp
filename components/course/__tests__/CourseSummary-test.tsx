import { fireEvent, render } from "@testing-library/react-native";
import React from "react";

jest.mock("react-native-safe-area-context", () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require("react-native-safe-area-context/jest/mock").default,
);

import { CourseSummary } from "@/components/course/CourseSummary";
import type { CourseSession } from "@/hooks/useCourseSession";

const base = {
  course: { id: "course:the-crit", name: "The Crit" },
  elapsedSec: 1800,
  avgWatts: 210,
  matchesBurned: 4,
  distanceM: 19_200,
  elevationGainM: 180,
  completed: true,
  commitStatus: "saved",
  commitError: null,
  sampleError: null,
  recordDelta: {
    finishTimeIsPR: true,
    previousFinishTimeSec: 1900,
    segmentPRs: ["s1"],
  },
  state: {
    splits: [
      { segmentId: "s1", lap: 0, name: "The pitch", elapsedSec: 44, wattSum: 14_080 },
      { segmentId: "s1", lap: 1, name: "The pitch", elapsedSec: 40, wattSum: 13_600 },
    ],
  },
  retryCommit: jest.fn(),
} as unknown as CourseSession;

describe("CourseSummary", () => {
  it("shows the finish time for a completed course", async () => {
    const view = await render(<CourseSummary session={base} onDone={jest.fn()} />);

    expect(view.getByText("The Crit")).toBeTruthy();
    expect(view.getByText("30:00")).toBeTruthy();
  });

  it("badges a new course record", async () => {
    const view = await render(<CourseSummary session={base} onDone={jest.fn()} />);

    expect(view.getByText(/course record/i)).toBeTruthy();
  });

  it("lists one split row per lap", async () => {
    const view = await render(<CourseSummary session={base} onDone={jest.fn()} />);

    expect(view.getByTestId("split-s1-0")).toBeTruthy();
    expect(view.getByTestId("split-s1-1")).toBeTruthy();
  });

  it("says the course was not finished after a DNF", async () => {
    const dnf = {
      ...base,
      completed: false,
      recordDelta: {
        finishTimeIsPR: false,
        previousFinishTimeSec: null,
        segmentPRs: [],
      },
    } as unknown as CourseSession;

    const view = await render(<CourseSummary session={dnf} onDone={jest.fn()} />);

    expect(view.getByText(/did not finish/i)).toBeTruthy();
    expect(view.queryByText(/course record/i)).toBeNull();
  });

  it("offers a retry when the save failed", async () => {
    const failed = {
      ...base,
      commitStatus: "error",
      commitError: "offline",
    } as unknown as CourseSession;

    const view = await render(<CourseSummary session={failed} onDone={jest.fn()} />);
    fireEvent.press(view.getByLabelText("Retry save"));

    expect(failed.retryCommit).toHaveBeenCalled();
  });

  it("calls onDone", async () => {
    const onDone = jest.fn();
    const view = await render(<CourseSummary session={base} onDone={onDone} />);

    fireEvent.press(view.getByLabelText("Done"));

    expect(onDone).toHaveBeenCalled();
  });
});

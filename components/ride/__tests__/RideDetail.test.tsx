import { render } from "@testing-library/react-native";
import React from "react";

import { RideDetail } from "@/components/ride/RideDetail";
import type { RideRecording, StoredRideOutcome } from "@/utilities/types";

// jest.mock factories are hoisted above imports, so require() is the only option.
jest.mock("react-native-safe-area-context", () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require("react-native-safe-area-context/jest/mock").default,
);

const outcome = (
  overrides: Partial<StoredRideOutcome> = {},
): StoredRideOutcome =>
  ({
    rideId: "r1",
    workoutSignature: "abc12345",
    workoutName: "Sweet Spot Builder",
    endedAtMs: 1_700_000_000_000,
    ftpAtRide: 250,
    totalBurnJ: 30_000,
    peakBurnJ: 32_000,
    cracked: false,
    burnAtCrackJ: null,
    crackAtElapsedSec: null,
    pausedSec: 0,
    elapsedSec: 1800,
    distanceM: 20_000,
    endReason: "completed",
    ...overrides,
  }) as StoredRideOutcome;

const recording = (watts: number[]): RideRecording => ({
  startedAtMs: 0,
  distanceM: 0,
  samples: watts.map((w, i) => ({
    tMs: i * 1000,
    watts: w,
    cadence: null,
    speedKph: null,
    hr: null,
    distanceM: 0,
  })),
});

describe("RideDetail", () => {
  it("leads with the ride name and its elapsed time", async () => {
    const view = await render(
      <RideDetail outcome={outcome()} recording={null} course={null} />,
    );
    expect(view.getByText("Sweet Spot Builder")).toBeTruthy();
    expect(view.getByText("30:00")).toBeTruthy();
  });

  it("falls back to a generic name when the ride has none", async () => {
    const view = await render(
      <RideDetail
        outcome={outcome({ workoutName: "  " })}
        recording={null}
        course={null}
      />,
    );
    expect(view.getByText("Ride")).toBeTruthy();
  });

  it("kickers a ride that ended early", async () => {
    const view = await render(
      <RideDetail
        outcome={outcome({ endReason: "abandoned" })}
        recording={null}
        course={null}
      />,
    );
    expect(view.getByText("Ended early")).toBeTruthy();
  });

  it("says nothing about a ride that finished cleanly", async () => {
    const view = await render(
      <RideDetail outcome={outcome()} recording={null} course={null} />,
    );
    expect(view.queryByText("Ended early")).toBeNull();
  });

  it("notes paused time only when there was some", async () => {
    const paused = await render(
      <RideDetail
        outcome={outcome({ pausedSec: 150 })}
        recording={null}
        course={null}
      />,
    );
    expect(paused.getByText("02:30 paused")).toBeTruthy();

    const clean = await render(
      <RideDetail outcome={outcome()} recording={null} course={null} />,
    );
    expect(clean.queryByText(/paused/)).toBeNull();
  });

  it("shows average and peak power from the recording", async () => {
    const view = await render(
      <RideDetail
        outcome={outcome()}
        recording={recording([100, 200, 300])}
        course={null}
      />,
    );
    expect(view.getByText("Avg power")).toBeTruthy();
    expect(view.getByText("200")).toBeTruthy();
    expect(view.getByText("300")).toBeTruthy();
  });

  it("omits power figures and the chart when no recording was kept", async () => {
    const view = await render(
      <RideDetail outcome={outcome()} recording={null} course={null} />,
    );
    expect(view.queryByText("Avg power")).toBeNull();
    expect(view.queryByTestId("power-trace-chart")).toBeNull();
  });

  it("draws the trace when a recording exists", async () => {
    const view = await render(
      <RideDetail
        outcome={outcome()}
        recording={recording([100, 300])}
        course={null}
      />,
    );
    expect(view.getByTestId("power-trace-chart")).toBeTruthy();
  });

  it("renders burn as matches, never joules", async () => {
    // 30,000 J against a 250 W FTP is 5,000 J per match — six whole matches.
    const view = await render(
      <RideDetail outcome={outcome()} recording={null} course={null} />,
    );
    expect(view.getByText("Matches")).toBeTruthy();
    expect(view.getByText("6")).toBeTruthy();
    expect(view.queryByText(/30000 J/)).toBeNull();
  });

  it("verdicts a workout ride", async () => {
    const held = await render(
      <RideDetail outcome={outcome()} recording={null} course={null} />,
    );
    expect(held.getByText("Held it together")).toBeTruthy();

    const blew = await render(
      <RideDetail
        outcome={outcome({ cracked: true, crackAtElapsedSec: 1122 })}
        recording={null}
        course={null}
      />,
    );
    expect(blew.getByText("You cracked at 18:42")).toBeTruthy();
  });

  it("does not verdict a ride that had no targets to miss", async () => {
    const free = await render(
      <RideDetail
        outcome={outcome({ freeRide: true })}
        recording={null}
        course={null}
      />,
    );
    expect(free.queryByText("Held it together")).toBeNull();
  });

  it("drops the debugging fields", async () => {
    const view = await render(
      <RideDetail outcome={outcome()} recording={null} course={null} />,
    );
    expect(view.queryByText("abc12345")).toBeNull();
    expect(view.queryByText("r1")).toBeNull();
  });
});

describe("RideDetail medals", () => {
  it("badges an effort record with its pattern and watts", async () => {
    const view = await render(
      <RideDetail
        outcome={outcome({ records: [{ patternKey: "4x120", bestAvgWatts: 320 }] })}
        recording={null}
        course={null}
      />,
    );
    expect(view.getByText("4 x 2:00 — 320 W")).toBeTruthy();
  });

  it("badges a course record against the time it beat", async () => {
    const view = await render(
      <RideDetail
        outcome={outcome({
          courseResult: {
            courseId: "course:test",
            completed: true,
            finishTimeSec: 1400,
            elevationGainM: 100,
            splits: [],
          },
          courseRecord: {
            finishTimeIsPR: true,
            previousFinishTimeSec: 1500,
            segmentPRs: [],
          },
        })}
        recording={null}
        course={null}
      />,
    );
    expect(view.getByText("Course record — 25:00 before")).toBeTruthy();
  });

  it("names a segment record from the ride's own splits", async () => {
    const view = await render(
      <RideDetail
        outcome={outcome({
          courseResult: {
            courseId: "course:test",
            completed: true,
            finishTimeSec: 1400,
            elevationGainM: 100,
            splits: [
              {
                segmentId: "s1",
                lap: 1,
                name: "The Wall",
                elapsedSec: 200,
                avgWatts: 300,
              },
            ],
          },
          courseRecord: {
            finishTimeIsPR: false,
            previousFinishTimeSec: 1300,
            segmentPRs: ["s1"],
          },
        })}
        recording={null}
        course={null}
      />,
    );
    expect(view.getByText("The Wall")).toBeTruthy();
    expect(view.queryByText(/Course record/)).toBeNull();
  });

  it("shows no medal block on a ride that set nothing", async () => {
    const view = await render(
      <RideDetail
        outcome={outcome({ records: [] })}
        recording={null}
        course={null}
      />,
    );
    expect(view.queryByTestId("ride-medals")).toBeNull();
  });

  it("shows no medal block on a ride committed before medals were stored", async () => {
    const view = await render(
      <RideDetail outcome={outcome()} recording={null} course={null} />,
    );
    expect(view.queryByTestId("ride-medals")).toBeNull();
  });
});

import { fireEvent, render } from "@testing-library/react-native";
import React from "react";

import { FreeRideSummary } from "@/components/ride/FreeRideSummary";
import { defaultBudgetConfig } from "@/game/effortBudget";
import { initFreeRideState } from "@/game/freeRideReducer";
import type { FreeRideSession } from "@/hooks/useFreeRideSession";

jest.mock('react-native-safe-area-context', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('react-native-safe-area-context/jest/mock').default,
);

function session(overrides: Partial<FreeRideSession> = {}): FreeRideSession {
  return {
    state: initFreeRideState(defaultBudgetConfig(250)),
    ftp: 250,
    elapsedSec: 1830,
    pausedSec: 45,
    avgWatts: 212,
    maxWatts: 604,
    matchesBurned: 7,
    paused: false,
    ended: true,
    commitStatus: 'saved',
    commitError: null,
    sampleError: null,
    pause: jest.fn(),
    resume: jest.fn(),
    end: jest.fn(),
    retryCommit: jest.fn(),
    ...overrides,
  };
}

describe("FreeRideSummary", () => {
  it("shows the ride's figures", async () => {
    const view = await render(
      <FreeRideSummary session={session()} onDone={jest.fn()} />,
    );

    expect(view.getByText("30:30")).toBeTruthy();
    // The unit renders inside the value's own Text, so the matched content is
    // "212 W" — same convention the workout summary's test asserts against.
    expect(view.getByText("212 W")).toBeTruthy();
    expect(view.getByText("604 W")).toBeTruthy();
    expect(view.getByText("7")).toBeTruthy();
  });

  it("notes paused time only when there was some", async () => {
    const view = await render(
      <FreeRideSummary session={session()} onDone={jest.fn()} />,
    );
    expect(view.getByText(/0:45 paused/)).toBeTruthy();

    const none = await render(
      <FreeRideSummary
        session={session({ pausedSec: 0 })}
        onDone={jest.fn()}
      />,
    );
    expect(none.queryByText(/paused/)).toBeNull();
  });

  it("offers a retry when saving failed", async () => {
    const retryCommit = jest.fn();
    const view = await render(
      <FreeRideSummary
        session={session({
          commitStatus: 'error',
          commitError: 'offline',
          retryCommit,
        })}
        onDone={jest.fn()}
      />,
    );

    expect(view.getByText("offline")).toBeTruthy();
    fireEvent.press(view.getByLabelText("Retry saving this ride"));
    expect(retryCommit).toHaveBeenCalledTimes(1);
  });

  it("has no verdict, on-target block or efforts block", async () => {
    const view = await render(
      <FreeRideSummary session={session()} onDone={jest.fn()} />,
    );

    expect(view.queryByText(/cracked/i)).toBeNull();
    expect(view.queryByText(/On target/i)).toBeNull();
    expect(view.queryByText(/Efforts/i)).toBeNull();
  });

  it("finishes on Done", async () => {
    const onDone = jest.fn();
    const view = await render(
      <FreeRideSummary session={session()} onDone={onDone} />,
    );

    fireEvent.press(view.getByLabelText("Done"));
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});

import { render } from "@testing-library/react-native";
import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import type { StoredRideOutcome } from "@/utilities/types";

// jest.mock factories are hoisted above imports, so require() is the only option.
jest.mock("react-native-safe-area-context", () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require("react-native-safe-area-context/jest/mock").default,
);

const mockLoadRideOutcome = jest.fn();

jest.mock("@/services/effortRecords", () => ({
  loadRideOutcome: (...args: unknown[]) => mockLoadRideOutcome(...args),
}));

jest.mock("expo-router", () => ({
  useLocalSearchParams: () => ({ rideId: "r1" }),
  Stack: { Screen: () => null },
}));

const mockLoadRideSamples = jest.fn();

jest.mock("@/services/rideSamples", () => ({
  loadRideSamples: (...args: unknown[]) => mockLoadRideSamples(...args),
}));

jest.mock("@/hooks/useCourseLibrary", () => ({
  useCourse: () => ({ course: null, isLoading: false }),
}));

import RideDetailScreen from "@/app/ride-detail";

const outcome = (
  overrides: Partial<StoredRideOutcome> = {},
): StoredRideOutcome =>
  ({
    rideId: "r1",
    workoutSignature: "abc12345",
    workoutName: "default ride",
    endedAtMs: 1_700_000_000_000,
    ftpAtRide: 250,
    totalBurnJ: 40_000,
    peakBurnJ: 50_000,
    cracked: false,
    burnAtCrackJ: null,
    crackAtElapsedSec: null,
    pausedSec: 0,
    elapsedSec: 1800,
    endReason: "completed",
    ...overrides,
  }) as StoredRideOutcome;

async function renderDetail() {
  // gcTime 0 matters here: react-query's default 5-minute garbage-collection
  // timer is a live handle, and jest will not exit the worker while it is
  // pending — the suite passes but the run hangs.
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={client}>
      <RideDetailScreen />
    </QueryClientProvider>,
  );
}

describe("RideDetailScreen", () => {
  beforeEach(() => {
    mockLoadRideSamples.mockResolvedValue(null);
  });

  it("renders the ride once it loads", async () => {
    mockLoadRideOutcome.mockResolvedValue(outcome());
    const view = await renderDetail();

    expect(await view.findByText("default ride")).toBeTruthy();
    expect(view.getByText("30:00")).toBeTruthy();
  });

  it("reports a ride it cannot find", async () => {
    mockLoadRideOutcome.mockResolvedValue(null);
    const view = await renderDetail();

    expect(await view.findByText("Ride not found")).toBeTruthy();
  });

  it("still renders the ride when its recording will not load", async () => {
    mockLoadRideOutcome.mockResolvedValue(outcome());
    mockLoadRideSamples.mockRejectedValue(new Error("offline"));
    const view = await renderDetail();

    expect(await view.findByText("default ride")).toBeTruthy();
    expect(view.queryByTestId("power-trace-chart")).toBeNull();
  });
});

import { render } from "@testing-library/react-native";
import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import type { StoredRideOutcome } from "@/services/effortRecords";

const mockLoadRideOutcome = jest.fn();

jest.mock("@/services/effortRecords", () => ({
  loadRideOutcome: (...args: unknown[]) => mockLoadRideOutcome(...args),
}));

jest.mock("expo-router", () => ({
  useLocalSearchParams: () => ({ rideId: "r1" }),
  Stack: { Screen: () => null },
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
  it("shows the crack fields for a workout ride", async () => {
    mockLoadRideOutcome.mockResolvedValue(outcome());
    const view = await renderDetail();

    expect(await view.findByText("Cracked")).toBeTruthy();
    expect(view.getByText("Workout signature")).toBeTruthy();
  });

  it("hides fields a free ride could never have answered", async () => {
    mockLoadRideOutcome.mockResolvedValue(
      outcome({ freeRide: true, workoutName: "Just Ride" }),
    );
    const view = await renderDetail();

    expect(await view.findByText("Name")).toBeTruthy();
    expect(view.queryByText("Cracked")).toBeNull();
    expect(view.queryByText("Burn at crack")).toBeNull();
    expect(view.queryByText("Crack at")).toBeNull();
    expect(view.queryByText("Workout signature")).toBeNull();
  });
});

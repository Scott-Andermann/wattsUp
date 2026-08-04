import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockPush = jest.fn();
const mockLoadRideOutcomes = jest.fn();

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush }),
}));

jest.mock("react-native-safe-area-context", () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require("react-native-safe-area-context/jest/mock").default,
);

jest.mock("@/services/effortRecords", () => ({
  loadRideOutcomes: () => mockLoadRideOutcomes(),
}));

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import HistoryScreen from "@/app/(tabs)/history";
import type { StoredRideOutcome } from "@/utilities/types";

function outcome(overrides: Partial<StoredRideOutcome> = {}): StoredRideOutcome {
  return {
    rideId: "ride-1",
    workoutSignature: "sig",
    workoutName: "Sweet Spot 3x12",
    endedAtMs: Date.UTC(2026, 0, 2, 17, 30),
    ftpAtRide: 250,
    totalBurnJ: 1000,
    peakBurnJ: 1200,
    cracked: false,
    burnAtCrackJ: null,
    crackAtElapsedSec: null,
    pausedSec: 0,
    elapsedSec: 3725,
    distanceM: 12400,
    endReason: "completed",
    ...overrides,
  };
}

async function renderScreen() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return await render(
    <QueryClientProvider client={client}>
      <HistoryScreen />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockPush.mockClear();
  mockLoadRideOutcomes.mockReset();
  mockLoadRideOutcomes.mockResolvedValue([outcome()]);
});

describe("HistoryScreen", () => {
  it("shows the ride name, distance and time on a card", async () => {
    const view = await renderScreen();

    await waitFor(() =>
      expect(view.getByText("Sweet Spot 3x12")).toBeTruthy(),
    );
    expect(view.getByText(/12\.4 km/)).toBeTruthy();
    expect(view.getByText(/1:02:05/)).toBeTruthy();
  });

  it("omits distance for a ride recorded before distance existed", async () => {
    mockLoadRideOutcomes.mockResolvedValue([
      outcome({ distanceM: undefined }),
    ]);

    const view = await renderScreen();

    await waitFor(() =>
      expect(view.getByText("Sweet Spot 3x12")).toBeTruthy(),
    );
    expect(view.queryByText(/km/)).toBeNull();
    expect(view.getByText(/1:02:05/)).toBeTruthy();
  });

  it("falls back to a generic name for an unnamed ride", async () => {
    mockLoadRideOutcomes.mockResolvedValue([outcome({ workoutName: "  " })]);

    const view = await renderScreen();

    await waitFor(() => expect(view.getByTestId("ride-card-ride-1")).toBeTruthy());
    expect(view.getByText("Ride")).toBeTruthy();
  });

  it("marks an abandoned ride", async () => {
    mockLoadRideOutcomes.mockResolvedValue([
      outcome({ endReason: "abandoned" }),
    ]);

    const view = await renderScreen();

    await waitFor(() => expect(view.getByText("Abandoned")).toBeTruthy());
  });

  it("opens a ride's detail screen", async () => {
    const view = await renderScreen();

    await waitFor(() => expect(view.getByTestId("ride-card-ride-1")).toBeTruthy());
    fireEvent.press(view.getByTestId("ride-card-ride-1"));

    expect(mockPush).toHaveBeenCalledWith({
      pathname: "/ride-detail",
      params: { rideId: "ride-1" },
    });
  });

  it("tells the rider when there are no rides", async () => {
    mockLoadRideOutcomes.mockResolvedValue([]);

    const view = await renderScreen();

    await waitFor(() => expect(view.getByText("No rides yet")).toBeTruthy());
  });
});

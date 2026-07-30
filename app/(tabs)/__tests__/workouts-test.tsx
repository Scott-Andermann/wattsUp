import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

// jest.mock factories are hoisted above imports, so require() is the only option.
jest.mock("react-native-safe-area-context", () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require("react-native-safe-area-context/jest/mock").default
);

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

jest.mock("@/workouts/catalog", () => ({
  loadCatalog: jest.fn(),
}));

jest.mock("@/services/workouts", () => ({
  listUserWorkouts: jest.fn(),
}));

jest.mock("@/services/firestore", () => ({
  getUserProfile: jest.fn(),
}));

import { getUserProfile } from "@/services/firestore";
import { listUserWorkouts } from "@/services/workouts";
import type { Workout } from "@/utilities/types";
import { loadCatalog } from "@/workouts/catalog";

import WorkoutsScreen from "../workouts";

const mockLoadCatalog = loadCatalog as jest.Mock;
const mockListUserWorkouts = listUserWorkouts as jest.Mock;
const mockGetUserProfile = getUserProfile as jest.Mock;

/** Sweet Spot, ~48m — matches the "sweetSpot" primary type. */
const antelope: Workout = {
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
        {
          id: "c0",
          duration: 1200,
          powerValue: 90,
          powerEndValue: null,
          powerType: "percent",
          targetRpm: null,
        },
        {
          id: "c1",
          duration: 240,
          powerValue: 55,
          powerEndValue: null,
          powerType: "percent",
          targetRpm: null,
        },
      ],
    },
  ],
};

/** Generated workout — no segments, so it has no real duration or zone. */
const ftpRamp: Workout = {
  id: "ftp-ramp",
  name: "FTP Ramp Test",
  description: "A steady ramp to find your FTP.",
  source: "catalog",
  segments: [],
  mode: "ftpRamp",
};

let queryClient: QueryClient;

/**
 * Lets any already-settled query's update (react-query batches notifications
 * via a macrotask) reach the component before the test ends and RTL's
 * auto-cleanup unmounts it — otherwise React logs an "update not wrapped in
 * act" warning for a state change arriving on an unmounted tree.
 */
async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function renderScreen() {
  return render(
    <QueryClientProvider client={queryClient}>
      <WorkoutsScreen />
    </QueryClientProvider>
  );
}

beforeEach(() => {
  mockLoadCatalog.mockReset();
  mockListUserWorkouts.mockReset();
  mockGetUserProfile.mockReset();
  mockGetUserProfile.mockResolvedValue({ ftp: 250 });

  // gcTime: 0 so no query cache entry lingers past the test and keeps a
  // timer handle (and the jest worker) alive after cleanup unmounts.
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
});

afterEach(() => {
  queryClient.clear();
});

describe("WorkoutsScreen", () => {
  it("renders Library cards normally while listUserWorkouts is rejecting", async () => {
    mockLoadCatalog.mockResolvedValue([antelope]);
    mockListUserWorkouts.mockRejectedValue(new Error("offline"));

    const view = await renderScreen();

    await waitFor(() => expect(view.getByText("Antelope")).toBeTruthy());

    expect(view.queryByText("No workouts match those filters.")).toBeNull();
    expect(view.queryByText("Could not load your workouts. Tap to retry.")).toBeNull();

    await flush();
  });

  it("shows the filter empty state, not a blank screen, when a filter matches nothing and listUserWorkouts has failed", async () => {
    mockLoadCatalog.mockResolvedValue([antelope]);
    mockListUserWorkouts.mockRejectedValue(new Error("offline"));

    const view = await renderScreen();

    await waitFor(() => expect(view.getByText("Antelope")).toBeTruthy());

    // Antelope is Sweet Spot; the Endurance chip matches nothing.
    fireEvent.press(view.getByTestId("zone-chip-endurance"));

    await waitFor(() =>
      expect(view.getByText("No workouts match those filters.")).toBeTruthy()
    );
    expect(view.queryByText("Antelope")).toBeNull();

    await flush();
  });

  it("does not show the empty state while the catalog is still pending", async () => {
    mockLoadCatalog.mockImplementation(() => new Promise<Workout[]>(() => {}));
    mockListUserWorkouts.mockResolvedValue([]);

    const view = await renderScreen();

    expect(view.queryByText("No workouts match those filters.")).toBeNull();
    expect(view.getByTestId("workouts-spinner")).toBeTruthy();

    await flush();
  });

  it("shows the retry row on My Workouts when listUserWorkouts fails", async () => {
    mockLoadCatalog.mockResolvedValue([antelope]);
    mockListUserWorkouts.mockRejectedValue(new Error("offline"));

    const view = await renderScreen();

    fireEvent.press(view.getByTestId("tab-mine"));

    await waitFor(() =>
      expect(view.getByText("Could not load your workouts. Tap to retry.")).toBeTruthy()
    );
    expect(view.queryByText("No workouts yet. Build one, or duplicate one from the library.")).toBeNull();

    await flush();
  });

  it("keeps the generated FTP ramp visible under any zone chip", async () => {
    mockLoadCatalog.mockResolvedValue([antelope, ftpRamp]);
    mockListUserWorkouts.mockResolvedValue([]);

    const view = await renderScreen();

    await waitFor(() => expect(view.getByText("Antelope")).toBeTruthy());
    expect(view.getByText("FTP Ramp Test")).toBeTruthy();

    // The ramp has no segments, so it has no real zone at all. Deliberately
    // NOT the endurance chip: an unguarded filter walks deriveMetadata over
    // the ramp anyway, its empty zone spread falls back to
    // FILTERABLE_ZONES[0] ("endurance"), and the ramp would happen to match
    // that one chip even with the bug present. Tempo is a chip the ramp
    // could never match either way, so it only stays visible if the filter
    // special-cases generated workouts.
    fireEvent.press(view.getByTestId("zone-chip-tempo"));

    await waitFor(() => expect(view.queryByText("Antelope")).toBeNull());
    expect(view.getByText("FTP Ramp Test")).toBeTruthy();

    await flush();
  });
});

import { notifyManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";
import { Alert } from "react-native";
import type { TestInstance } from "test-renderer";

// React Query batches subscriber notifications via a scheduled macrotask by
// default, which can land outside any act() scope in tests and flakes a
// "not wrapped in act" warning. Making notifications synchronous is
// TanStack's documented fix for testing: https://tanstack.com/query/latest/docs/framework/react/guides/testing
notifyManager.setNotifyFunction((fn) => fn());
notifyManager.setBatchNotifyFunction((fn) => fn());
notifyManager.setScheduler((fn) => fn());

// jest.mock factories are hoisted above imports, so require() is the only option.
jest.mock("react-native-safe-area-context", () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require("react-native-safe-area-context/jest/mock").default
);

const mockPush = jest.fn();
const mockBack = jest.fn();
const mockRequestRide = jest.fn();
const mockCancel = jest.fn();

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush, back: mockBack }),
  useLocalSearchParams: () => ({ id: mockParamId }),
}));

jest.mock("@/hooks/useStartRideGate", () => ({
  useStartRideGate: () => ({
    modalVisible: false,
    requestRide: mockRequestRide,
    cancel: mockCancel,
  }),
}));

jest.mock("@/components/devices/ConnectTrainerModal", () => ({
  ConnectTrainerModal: () => null,
}));

jest.mock("@/workouts/resolve", () => ({
  isCatalogId: (id: string) => id.startsWith("catalog:"),
  resolveWorkout: (id: string) => mockResolveWorkout(id),
}));

jest.mock("@/services/workouts", () => ({
  deleteUserWorkout: (id: string) => mockDeleteUserWorkout(id),
}));

jest.mock("@/services/firestore", () => ({
  getUserProfile: jest.fn(),
}));

import { getUserProfile } from "@/services/firestore";
import type { Workout } from "@/utilities/types";

import WorkoutDetailScreen from "../[id]";

const mockGetUserProfile = getUserProfile as jest.Mock;
const mockResolveWorkout = jest.fn();
const mockDeleteUserWorkout = jest.fn();
let mockParamId = "catalog:antelope";

const catalogWorkout: Workout = {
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

const ownWorkout: Workout = {
  ...catalogWorkout,
  id: "w1",
  name: "My Ride",
  source: "user",
};

const generatedWorkout: Workout = {
  id: "ftp-ramp",
  name: "FTP Ramp Test",
  description: "TrainerRoad-style ramp test.",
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

/** Presses `el` and lets the resulting state settle before the assertions run. */
async function pressAndFlush(el: TestInstance) {
  await act(async () => {
    fireEvent.press(el);
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function renderScreen() {
  return render(
    <QueryClientProvider client={queryClient}>
      <WorkoutDetailScreen />
    </QueryClientProvider>
  );
}

beforeEach(() => {
  mockPush.mockReset();
  mockBack.mockReset();
  mockRequestRide.mockReset();
  mockCancel.mockReset();
  mockResolveWorkout.mockReset();
  mockDeleteUserWorkout.mockReset();
  mockGetUserProfile.mockReset();
  mockGetUserProfile.mockResolvedValue({ ftp: 250 });
  mockParamId = "catalog:antelope";

  // gcTime: 0 on both queries and mutations so no cache entry lingers past
  // the test and keeps a timer handle (and the jest worker) alive after
  // cleanup unmounts. A Mutation schedules its own gc timeout — defaulting
  // to 5 minutes — the instant it is created, independent of the queries
  // default, so this screen's delete mutation needs its own override.
  queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { gcTime: 0 },
    },
  });
});

afterEach(() => {
  queryClient.clear();
  jest.restoreAllMocks();
});

describe("WorkoutDetailScreen", () => {
  it("offers Start Ride and Duplicate & Edit for a catalog workout, not Edit or Delete", async () => {
    mockParamId = "catalog:antelope";
    mockResolveWorkout.mockResolvedValue(catalogWorkout);

    const view = await renderScreen();

    await waitFor(() => expect(view.getByText("Antelope")).toBeTruthy());

    expect(view.getByTestId("start-ride")).toBeTruthy();
    expect(view.getByTestId("duplicate-and-edit")).toBeTruthy();
    expect(view.queryByTestId("edit-workout")).toBeNull();
    expect(view.queryByTestId("delete-workout")).toBeNull();

    await flush();
  });

  it("offers Start Ride, Edit and Delete for the rider's own workout, not Duplicate & Edit", async () => {
    mockParamId = "w1";
    mockResolveWorkout.mockResolvedValue(ownWorkout);

    const view = await renderScreen();

    await waitFor(() => expect(view.getByText("My Ride")).toBeTruthy());

    expect(view.getByTestId("start-ride")).toBeTruthy();
    expect(view.getByTestId("edit-workout")).toBeTruthy();
    expect(view.getByTestId("delete-workout")).toBeTruthy();
    expect(view.queryByTestId("duplicate-and-edit")).toBeNull();

    await flush();
  });

  it("deletes only after the destructive confirmation is accepted", async () => {
    mockParamId = "w1";
    mockResolveWorkout.mockResolvedValue(ownWorkout);
    mockDeleteUserWorkout.mockResolvedValue(undefined);
    const alertSpy = jest.spyOn(Alert, "alert").mockImplementation((_title, _msg, buttons) => {
      const deleteButton = buttons?.find((b) => b.text === "Delete");
      deleteButton?.onPress?.();
    });

    const view = await renderScreen();

    await waitFor(() => expect(view.getByText("My Ride")).toBeTruthy());

    await pressAndFlush(view.getByTestId("delete-workout"));

    expect(alertSpy).toHaveBeenCalled();
    await waitFor(() => expect(mockDeleteUserWorkout).toHaveBeenCalledWith("w1"));
    await waitFor(() => expect(mockBack).toHaveBeenCalled());

    await flush();
  });

  it("shows a not-found state instead of crashing when the workout is gone", async () => {
    mockParamId = "gone";
    mockResolveWorkout.mockResolvedValue(null);

    const view = await renderScreen();

    await waitFor(() =>
      expect(view.getByText("That workout no longer exists.")).toBeTruthy()
    );
    expect(view.queryByTestId("start-ride")).toBeNull();

    await flush();
  });

  it("requests the ride with the opened workout's id", async () => {
    mockParamId = "w1";
    mockResolveWorkout.mockResolvedValue(ownWorkout);

    const view = await renderScreen();

    await waitFor(() => expect(view.getByText("My Ride")).toBeTruthy());

    await pressAndFlush(view.getByTestId("start-ride"));

    expect(mockRequestRide).toHaveBeenCalledWith({ workoutId: ownWorkout.id });

    await flush();
  });

  it("starts a ride through the connect gate", async () => {
    mockParamId = "catalog:antelope";
    mockResolveWorkout.mockResolvedValue(catalogWorkout);

    const view = await renderScreen();

    await waitFor(() => expect(view.getByText("Antelope")).toBeTruthy());

    await pressAndFlush(view.getByTestId("start-ride"));

    expect(mockRequestRide).toHaveBeenCalledWith({
      workoutId: "catalog:antelope",
    });
    expect(mockPush).not.toHaveBeenCalled();

    await flush();
  });

  it("offers Start Ride only for a generated workout, not Duplicate & Edit, Edit or Delete", async () => {
    mockParamId = "ftp-ramp";
    mockResolveWorkout.mockResolvedValue(generatedWorkout);

    const view = await renderScreen();

    await waitFor(() => expect(view.getByText("FTP Ramp Test")).toBeTruthy());

    expect(view.getByTestId("start-ride")).toBeTruthy();
    expect(view.queryByTestId("duplicate-and-edit")).toBeNull();
    expect(view.queryByTestId("edit-workout")).toBeNull();
    expect(view.queryByTestId("delete-workout")).toBeNull();

    await flush();
  });

  it("starts a generated workout's ride by mode, not workout id", async () => {
    mockParamId = "ftp-ramp";
    mockResolveWorkout.mockResolvedValue(generatedWorkout);

    const view = await renderScreen();

    await waitFor(() => expect(view.getByText("FTP Ramp Test")).toBeTruthy());

    await pressAndFlush(view.getByTestId("start-ride"));

    expect(mockRequestRide).toHaveBeenCalledWith({ mode: "ftpRamp" });

    await flush();
  });
});

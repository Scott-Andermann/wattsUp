import { notifyManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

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

const mockBack = jest.fn();

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), back: mockBack }),
  useLocalSearchParams: () => mockParams,
}));

jest.mock("@/workouts/resolve", () => ({
  resolveWorkout: (id: string) => mockResolveWorkout(id),
}));

let idCounter = 0;
const mockNewWorkoutId = jest.fn(() => `id${idCounter++}`);
const mockCurrentUid = jest.fn(() => "uid1");
const mockSaveUserWorkout = jest.fn();

jest.mock("@/services/workouts", () => ({
  newWorkoutId: () => mockNewWorkoutId(),
  currentUid: () => mockCurrentUid(),
  saveUserWorkout: (workout: unknown) => mockSaveUserWorkout(workout),
}));

jest.mock("@/services/firestore", () => ({
  getUserProfile: jest.fn(),
}));

import { getUserProfile } from "@/services/firestore";
import type { Workout } from "@/workouts/types";

import WorkoutEditScreen from "../edit";

const mockGetUserProfile = getUserProfile as jest.Mock;
const mockResolveWorkout = jest.fn();
let mockParams: { id?: string; duplicateFrom?: string } = {};

const existingWorkout: Workout = {
  id: "w1",
  name: "My Interval Workout",
  description: "",
  source: "user",
  segments: [
    {
      kind: "interval",
      id: "s0",
      interval: { id: "ri0", duration: 600, powerValue: 80, powerType: "percent" },
    },
  ],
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
      <WorkoutEditScreen />
    </QueryClientProvider>
  );
}

beforeEach(() => {
  mockBack.mockReset();
  mockResolveWorkout.mockReset();
  mockSaveUserWorkout.mockReset();
  mockCurrentUid.mockClear();
  mockNewWorkoutId.mockClear();
  idCounter = 0;
  mockGetUserProfile.mockReset();
  mockGetUserProfile.mockResolvedValue({ ftp: 250 });
  mockParams = {};

  // gcTime: 0 on both queries and mutations so no cache entry lingers past
  // the test and keeps a timer handle (and the jest worker) alive after
  // cleanup unmounts. A Mutation schedules its own gc timeout — defaulting
  // to 5 minutes — the instant it is created, independent of the queries
  // default, so this screen's save mutation needs its own override.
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

describe("WorkoutEditScreen", () => {
  it("renders the empty new-workout state with Save disabled", async () => {
    const view = await renderScreen();

    await waitFor(() => expect(view.getByTestId("workout-name").props.value).toBe("New Workout"));
    expect(view.queryByTestId(/^interval-row-/)).toBeNull();

    await fireEvent.press(view.getByTestId("save-workout"));
    expect(mockSaveUserWorkout).not.toHaveBeenCalled();

    await flush();
  });

  it("add-interval appends a row with the default duration and power", async () => {
    const view = await renderScreen();

    await waitFor(() => expect(view.getByTestId("workout-name")).toBeTruthy());
    await fireEvent.press(view.getByTestId("add-interval"));

    // emptyWorkout() consumes id0 for the workout itself; addInterval then
    // consumes id1 for the segment and id2 for the interval it wraps.
    expect(view.getByTestId("interval-row-id2")).toBeTruthy();
    expect(view.getByTestId("duration-id2").props.value).toBe("5:00");
    expect(view.getByTestId("power-id2").props.value).toBe("65");

    await flush();
  });

  it("editing duration and power updates the row", async () => {
    const view = await renderScreen();

    await waitFor(() => expect(view.getByTestId("workout-name")).toBeTruthy());
    await fireEvent.press(view.getByTestId("add-interval"));
    expect(view.getByTestId("duration-id2")).toBeTruthy();

    await fireEvent.changeText(view.getByTestId("duration-id2"), "10:30");
    expect(view.getByTestId("duration-id2").props.value).toBe("10:30");

    await fireEvent.changeText(view.getByTestId("power-id2"), "150");
    expect(view.getByTestId("power-id2").props.value).toBe("150");

    await flush();
  });

  it("delete removes the row", async () => {
    const view = await renderScreen();

    await waitFor(() => expect(view.getByTestId("workout-name")).toBeTruthy());
    await fireEvent.press(view.getByTestId("add-interval"));
    expect(view.getByTestId("interval-row-id2")).toBeTruthy();

    await fireEvent.press(view.getByTestId("delete-id2"));
    expect(view.queryByTestId("interval-row-id2")).toBeNull();

    await flush();
  });

  it("enables Save once the workout is valid and saves it", async () => {
    mockSaveUserWorkout.mockResolvedValue("id1");
    const view = await renderScreen();

    await waitFor(() => expect(view.getByTestId("workout-name")).toBeTruthy());
    await fireEvent.press(view.getByTestId("add-interval"));
    expect(view.getByTestId("interval-row-id2")).toBeTruthy();

    await act(async () => {
      await fireEvent.press(view.getByTestId("save-workout"));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(mockSaveUserWorkout).toHaveBeenCalledTimes(1);
    const saved = mockSaveUserWorkout.mock.calls[0][0] as Workout;
    expect(saved.segments).toHaveLength(1);
    await waitFor(() => expect(mockBack).toHaveBeenCalled());

    await flush();
  });

  it("loading an existing id populates the form from that workout", async () => {
    mockParams = { id: "w1" };
    mockResolveWorkout.mockResolvedValue(existingWorkout);

    const view = await renderScreen();

    await waitFor(() =>
      expect(view.getByTestId("workout-name").props.value).toBe("My Interval Workout")
    );
    expect(mockResolveWorkout).toHaveBeenCalledWith("w1");
    expect(view.getByTestId("interval-row-ri0")).toBeTruthy();
    expect(view.getByTestId("duration-ri0").props.value).toBe("10:00");
    expect(view.getByTestId("power-ri0").props.value).toBe("80");

    await flush();
  });

  it("duplicateFrom loads a copy, not the original", async () => {
    mockParams = { duplicateFrom: "w1" };
    mockResolveWorkout.mockResolvedValue(existingWorkout);

    const view = await renderScreen();

    await waitFor(() =>
      expect(view.getByTestId("workout-name").props.value).toBe("My Interval Workout (copy)")
    );

    // duplicateWorkout mints fresh ids via the injected newWorkoutId, so the
    // copy's interval id differs from the source's "ri0" and the original id
    // is never referenced again.
    expect(view.queryByTestId("interval-row-ri0")).toBeNull();
    expect(mockCurrentUid).toHaveBeenCalled();

    mockSaveUserWorkout.mockResolvedValue("id-new");
    await act(async () => {
      await fireEvent.press(view.getByTestId("save-workout"));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(mockSaveUserWorkout).toHaveBeenCalledTimes(1);
    const saved = mockSaveUserWorkout.mock.calls[0][0] as Workout;
    expect(saved.id).not.toBe("w1");

    await flush();
  });
});

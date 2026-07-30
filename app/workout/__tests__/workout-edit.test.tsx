import { notifyManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";
import { getUserProfile } from "@/services/firestore";
import type { Workout } from "@/utilities/types";
import WorkoutEditScreen from "../edit";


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
const mockDismiss = jest.fn();
const mockReplace = jest.fn();

jest.mock("expo-router", () => ({
  useRouter: () => ({
    push: jest.fn(),
    back: mockBack,
    dismiss: mockDismiss,
    replace: mockReplace,
  }),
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
      interval: { id: "ri0", duration: 600, powerValue: 80, powerEndValue: null, powerType: "percent", targetRpm: null },
    },
  ],
};

/** Generated workout — no segments, never editable/duplicable/saveable. */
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
      <WorkoutEditScreen />
    </QueryClientProvider>
  );
}

beforeEach(() => {
  mockBack.mockReset();
  mockDismiss.mockReset();
  mockReplace.mockReset();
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
    // Saving dismisses the edit modal and lands on the workout it just wrote,
    // rather than going back to whatever happened to be underneath.
    await waitFor(() => expect(mockDismiss).toHaveBeenCalled());
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: "/workout/[id]",
      params: { id: "id1" },
    });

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

  it("clearing RPM writes null in the saved payload instead of 0", async () => {
    mockSaveUserWorkout.mockResolvedValue("id1");
    const view = await renderScreen();

    await waitFor(() => expect(view.getByTestId("workout-name")).toBeTruthy());
    await fireEvent.press(view.getByTestId("add-interval"));
    expect(view.getByTestId("interval-row-id2")).toBeTruthy();

    await fireEvent.changeText(view.getByTestId("rpm-id2"), "90");
    expect(view.getByTestId("rpm-id2").props.value).toBe("90");

    await fireEvent.changeText(view.getByTestId("rpm-id2"), "");
    expect(view.getByTestId("rpm-id2").props.value).toBe("");

    await act(async () => {
      await fireEvent.press(view.getByTestId("save-workout"));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(mockSaveUserWorkout).toHaveBeenCalledTimes(1);
    const saved = mockSaveUserWorkout.mock.calls[0][0] as Workout;
    const [segment] = saved.segments;
    if (segment.kind !== "interval") throw new Error("expected an interval segment");
    // A cleared field must be an explicit `null`, not `0` and not an own
    // `undefined` value — Firestore's set() rejects the latter, and
    // targetRpm is a required field under the null contract, so the key is
    // always present.
    expect(segment.interval.targetRpm).toBeNull();

    await flush();
  });

  it("shows a loading state while resolving an existing workout, not the empty form", async () => {
    mockParams = { id: "w1" };
    mockResolveWorkout.mockReturnValue(new Promise(() => {}));

    const view = await renderScreen();

    await waitFor(() => expect(view.getByTestId("workout-edit-spinner")).toBeTruthy());
    expect(view.queryByTestId("workout-name")).toBeNull();
    expect(view.getByTestId("back")).toBeTruthy();

    await flush();
  });

  it("shows a not-found state for a deleted workout and never lets a save through", async () => {
    mockParams = { id: "gone" };
    mockResolveWorkout.mockResolvedValue(null);

    const view = await renderScreen();

    await waitFor(() =>
      expect(view.getByText("That workout no longer exists.")).toBeTruthy()
    );
    expect(view.queryByTestId("save-workout")).toBeNull();
    expect(view.getByTestId("back")).toBeTruthy();

    await flush();
  });

  it("shows a not-found state for a generated workout opened by id, and never lets a save through", async () => {
    mockParams = { id: "ftp-ramp" };
    mockResolveWorkout.mockResolvedValue(ftpRamp);

    const view = await renderScreen();

    await waitFor(() =>
      expect(view.getByText("That workout no longer exists.")).toBeTruthy()
    );
    expect(view.queryByTestId("save-workout")).toBeNull();
    expect(view.getByTestId("back")).toBeTruthy();
    expect(mockSaveUserWorkout).not.toHaveBeenCalled();

    await flush();
  });

  it("shows a not-found state for a generated workout opened via duplicateFrom, and never lets a save through", async () => {
    mockParams = { duplicateFrom: "ftp-ramp" };
    mockResolveWorkout.mockResolvedValue(ftpRamp);

    const view = await renderScreen();

    await waitFor(() =>
      expect(view.getByText("That workout no longer exists.")).toBeTruthy()
    );
    expect(view.queryByTestId("save-workout")).toBeNull();
    expect(view.getByTestId("back")).toBeTruthy();
    expect(mockSaveUserWorkout).not.toHaveBeenCalled();

    await flush();
  });

  it("moving the second row up swaps the two interval rows", async () => {
    const view = await renderScreen();

    await waitFor(() => expect(view.getByTestId("workout-name")).toBeTruthy());
    await fireEvent.press(view.getByTestId("add-interval"));
    await fireEvent.press(view.getByTestId("add-interval"));

    await fireEvent.changeText(view.getByTestId("duration-id2"), "1:00");
    await fireEvent.changeText(view.getByTestId("duration-id4"), "2:00");

    await fireEvent.press(view.getByTestId("move-up-id4"));

    const rows = view.getAllByTestId(/^interval-row-/);
    expect(rows.map((row) => row.props.testID)).toEqual([
      "interval-row-id4",
      "interval-row-id2",
    ]);
    expect(view.getByTestId("duration-id4").props.value).toBe("2:00");
    expect(view.getByTestId("duration-id2").props.value).toBe("1:00");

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

  it("add-repeat renders an empty block with the default rep count", async () => {
    const view = await renderScreen();

    await waitFor(() => expect(view.getByTestId("workout-name")).toBeTruthy());
    await fireEvent.press(view.getByTestId("add-repeat"));

    // emptyWorkout() consumes id0; addRepeat then consumes id1 for the block.
    expect(view.getByTestId("repeat-block-id1")).toBeTruthy();
    expect(view.getByTestId("reps-id1").props.value).toBe("2");

    await flush();
  });

  it("changing reps on a block updates its count", async () => {
    const view = await renderScreen();

    await waitFor(() => expect(view.getByTestId("workout-name")).toBeTruthy());
    await fireEvent.press(view.getByTestId("add-repeat"));
    expect(view.getByTestId("reps-id1")).toBeTruthy();

    await fireEvent.changeText(view.getByTestId("reps-id1"), "5");
    expect(view.getByTestId("reps-id1").props.value).toBe("5");

    await flush();
  });

  it("selecting a block and adding an interval adds a child row, not a top-level one", async () => {
    const view = await renderScreen();

    await waitFor(() => expect(view.getByTestId("workout-name")).toBeTruthy());
    // Adding a block auto-selects it, so "Add Interval" already targets it.
    await fireEvent.press(view.getByTestId("add-repeat"));
    expect(view.getByTestId("repeat-block-id1")).toBeTruthy();

    await fireEvent.press(view.getByTestId("add-interval"));

    // addIntervalToBlock consumes id2 for the child interval. A top-level
    // add (the bug this guards against) would instead call addInterval,
    // which consumes id2 for the segment and id3 for its interval — so id3
    // is never minted on the correct path and its absence is discriminating
    // (unlike asserting on "id1", which is the block's own id and could
    // never collide with an interval row regardless of which path ran).
    expect(view.getByTestId("interval-row-id2")).toBeTruthy();
    expect(view.queryByTestId("interval-row-id3")).toBeNull();

    await fireEvent.changeText(view.getByTestId("power-id2"), "77");
    expect(view.getByTestId("power-id2").props.value).toBe("77");

    await flush();
  });

  it("removing a block removes it and its children", async () => {
    const view = await renderScreen();

    await waitFor(() => expect(view.getByTestId("workout-name")).toBeTruthy());
    await fireEvent.press(view.getByTestId("add-repeat"));
    await fireEvent.press(view.getByTestId("add-interval"));
    expect(view.getByTestId("interval-row-id2")).toBeTruthy();

    await fireEvent.press(view.getByTestId("delete-block-id1"));
    expect(view.queryByTestId("repeat-block-id1")).toBeNull();
    expect(view.queryByTestId("interval-row-id2")).toBeNull();

    // Deleting the selected block must clear the selection. Otherwise
    // selectedBlockId is still the removed block's id, "Add Interval" stays
    // wired to addIntervalToBlock for a now-unknown block (a no-op), and
    // nothing renders. Pressing it here must add a TOP-LEVEL interval:
    // addInterval consumes id3 for the segment and id4 for its interval.
    await fireEvent.press(view.getByTestId("add-interval"));
    expect(view.getByTestId("interval-row-id4")).toBeTruthy();

    await flush();
  });

  it("a ramp's target-to field round-trips and clearing it writes null in the saved payload", async () => {
    mockSaveUserWorkout.mockResolvedValue("id1");
    const view = await renderScreen();

    await waitFor(() => expect(view.getByTestId("workout-name")).toBeTruthy());
    await fireEvent.press(view.getByTestId("add-interval"));
    expect(view.getByTestId("interval-row-id2")).toBeTruthy();
    expect(view.queryByTestId("power-end-id2")).toBeNull();

    await fireEvent.press(view.getByTestId("ramp-toggle-id2"));
    expect(view.getByTestId("power-end-id2")).toBeTruthy();

    await fireEvent.changeText(view.getByTestId("power-end-id2"), "85");
    expect(view.getByTestId("power-end-id2").props.value).toBe("85");

    await act(async () => {
      await fireEvent.press(view.getByTestId("save-workout"));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(mockSaveUserWorkout).toHaveBeenCalledTimes(1);
    const [saved] = [mockSaveUserWorkout.mock.calls[0][0] as Workout];
    const [segment] = saved.segments;
    if (segment.kind !== "interval") throw new Error("expected an interval segment");
    expect(segment.interval.powerEndValue).toBe(85);

    // Toggling off clears the field from the row...
    await fireEvent.press(view.getByTestId("ramp-toggle-id2"));
    expect(view.queryByTestId("power-end-id2")).toBeNull();

    mockSaveUserWorkout.mockClear();
    await act(async () => {
      await fireEvent.press(view.getByTestId("save-workout"));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    // ...and the cleared field must be an explicit `null`, not an absent key:
    // powerEndValue is a required field under the null contract, so it is
    // always present, and Firestore's set() only rejects an own `undefined`
    // value, never a `null` one.
    expect(mockSaveUserWorkout).toHaveBeenCalledTimes(1);
    const saved2 = mockSaveUserWorkout.mock.calls[0][0] as Workout;
    const [segment2] = saved2.segments;
    if (segment2.kind !== "interval") throw new Error("expected an interval segment");
    expect(segment2.interval.powerEndValue).toBeNull();

    await flush();
  });
});

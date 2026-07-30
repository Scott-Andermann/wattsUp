import { notifyManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, waitFor } from "@testing-library/react-native";
import React from "react";

import type { RideInterval } from "@/utilities/types";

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

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => mockParams,
}));

// The ride screen pulls in the live trainer/BLE layer through this hook.
// Mocking at this seam keeps the test honest about the intervals wiring
// (the thing under test) without needing a real BLE stack.
jest.mock("@/hooks/useTrainer", () => ({
  useTrainer: () => ({
    supported: true,
    status: "disconnected",
    errorMessage: undefined,
    devices: [],
    connectedDevice: null,
    lastTick: null,
    ergEnabled: false,
    targetWatts: 150,
    ergError: null,
    scan: jest.fn(),
    stopScan: jest.fn(),
    connect: jest.fn(async () => {}),
    disconnect: jest.fn(async () => {}),
    forget: jest.fn(async () => {}),
    autoConnect: () => mockAutoConnect(),
    reconnect: () => mockReconnect(),
    setErgEnabled: jest.fn(async () => {}),
    setTargetWatts: jest.fn(async () => {}),
    releaseErg: () => mockReleaseErg(),
  }),
}));

// The mock-trainer overlay's hook subscribes to the real SensorRegistry,
// which pulls in AsyncStorage-backed persistence that isn't safe to load
// under Jest without an explicit mock. This screen doesn't exercise the
// simulated trainer, so short-circuit it the same way the overlay itself
// would report when mock mode is off.
jest.mock("@/hooks/useMockTrainer", () => ({
  useMockTrainer: () => ({ enabled: false }),
}));

jest.mock("@/workouts/handoff", () => ({
  loadRideIntervals: (id: string) => mockLoadRideIntervals(id),
}));

jest.mock("@/services/firestore", () => ({
  getUserProfile: () => mockGetUserProfile(),
  updateUserProfile: jest.fn(),
}));

jest.mock("@/services/effortRecords", () => ({
  loadEffortPRs: () => mockLoadEffortPRs(),
  commitRideOutcome: jest.fn(async () => {}),
  commitRideRecords: jest.fn(async () => {}),
}));

jest.mock("@/services/ftp", () => ({
  saveFtpResult: jest.fn(async () => {}),
}));

// Pulled in transitively by useRideSession's commit path. Mocked at this seam
// so the test never loads the real @react-native-firebase/firestore module,
// which has no native module available under plain jest.
jest.mock("@/services/rideSamples", () => ({
  saveRideSamples: jest.fn(async () => {}),
}));

import RideScreen from "../ride";

const mockAutoConnect = jest.fn(async () => {});
const mockReconnect = jest.fn(async () => {});
const mockReleaseErg = jest.fn(async () => {});
const mockLoadRideIntervals = jest.fn();
const mockGetUserProfile = jest.fn();
const mockLoadEffortPRs = jest.fn();

let mockParams: { mode?: string; workoutId?: string } = {};

/** A watts-typed interval so its target is independent of any FTP mocking. */
const LOADED_INTERVALS: RideInterval[] = [
  { id: "solo", duration: 500, powerValue: 222, powerEndValue: null, powerType: "watts", targetRpm: null },
];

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
      <RideScreen />
    </QueryClientProvider>
  );
}

beforeEach(() => {
  mockAutoConnect.mockClear();
  mockReconnect.mockClear();
  mockReleaseErg.mockClear();
  mockLoadRideIntervals.mockReset();
  mockGetUserProfile.mockReset();
  mockGetUserProfile.mockResolvedValue({ ftp: 250 });
  mockLoadEffortPRs.mockReset();
  mockLoadEffortPRs.mockResolvedValue({});
  mockParams = {};

  // gcTime: 0 so no cache entry lingers past the test and keeps a timer
  // handle (and the jest worker) alive after cleanup unmounts.
  queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
    },
  });
});

afterEach(() => {
  queryClient.clear();
  jest.restoreAllMocks();
});

describe("RideScreen", () => {
  it("mounts the running session on the loaded workout's intervals, not DEFAULT_WORKOUT", async () => {
    mockParams = { workoutId: "w1" };

    // Deliberately asynchronous and NOT pre-resolved: the promise only
    // settles when the test explicitly resolves it below, so the first
    // render happens while the fetch is still in flight — exactly the
    // uncached-query situation that broke the pre-fix wiring.
    let resolveLoad!: (intervals: RideInterval[]) => void;
    mockLoadRideIntervals.mockImplementation(
      () =>
        new Promise<RideInterval[]>((resolve) => {
          resolveLoad = resolve;
        })
    );

    const view = await renderScreen();

    // While the fetch is in flight, the ride hasn't mounted its session yet.
    expect(view.getByTestId("ride-loading-spinner")).toBeTruthy();
    expect(view.queryByText(/target \d+ W/)).toBeNull();

    await act(async () => {
      resolveLoad(LOADED_INTERVALS);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    // The session must now be running the loaded plan's single, 222W
    // interval — not DEFAULT_WORKOUT's six intervals topping out at 150%FTP.
    await waitFor(() => expect(view.getByText("target 222 W")).toBeTruthy());
    expect(view.queryByTestId("ride-loading-spinner")).toBeNull();

    await flush();
  });

  it("mounts immediately on DEFAULT_WORKOUT when there is no workoutId (Just Ride)", async () => {
    mockParams = {};

    const view = await renderScreen();

    // No gating query for Just Ride: the session content is present on the
    // very first render, with no loading spinner at all.
    expect(view.queryByTestId("ride-loading-spinner")).toBeNull();
    expect(mockLoadRideIntervals).not.toHaveBeenCalled();
    // DEFAULT_WORKOUT's first interval is a 55%-of-FTP warmup; at the 250W
    // fallback FTP that is a 138W target.
    expect(view.getByText("target 138 W")).toBeTruthy();

    await flush();
  });
});

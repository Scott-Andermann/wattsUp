import { notifyManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react-native";
import React from "react";

import RaceRideScreen from "@/app/raceRide";
import { RACE_FIELD_SIZE, RACE_LAPS } from "@/game/raceFormat";

// React Query batches subscriber notifications via a scheduled macrotask by
// default, which can land outside any act() scope in tests and flakes a
// "not wrapped in act" warning. Making notifications synchronous is
// TanStack's documented fix for testing: https://tanstack.com/query/latest/docs/framework/react/guides/testing
notifyManager.setNotifyFunction((fn) => fn());
notifyManager.setBatchNotifyFunction((fn) => fn());
notifyManager.setScheduler((fn) => fn());

jest.mock("expo-router", () => ({
  router: { back: jest.fn() },
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({
    trackId: "block-crit",
    difficulty: "standard",
    seed: "42",
  }),
}));

// The screen pulls the live trainer/BLE layer through this hook. Mocking at
// this seam keeps the test on the reducer wiring without a BLE stack, and a
// null lastTick keeps the ride clock silent so the grid holds still.
jest.mock("@/hooks/useTrainer", () => ({
  useTrainer: () => ({
    supported: true,
    status: "connected",
    connectedDevice: { name: "KICKR CORE" },
    errorMessage: undefined,
    lastTick: null,
    simError: null,
    autoConnect: jest.fn().mockResolvedValue(undefined),
    reconnect: jest.fn().mockResolvedValue(undefined),
    releaseErg: jest.fn().mockResolvedValue(undefined),
    setSimGrade: jest.fn().mockResolvedValue(undefined),
    setDesiredSim: jest.fn().mockResolvedValue(undefined),
    releaseSim: jest.fn().mockResolvedValue(undefined),
  }),
}));

jest.mock("@/services/firestore", () => ({
  getUserProfile: jest.fn().mockResolvedValue({ ftp: 250, weight: 70 }),
}));

jest.mock("@/services/effortRecords", () => ({
  commitRideOutcome: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("react-native-safe-area-context", () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require("react-native-safe-area-context/jest/mock").default,
);

// RaceDots animates on Reanimated's UI thread, which has no runtime in jest.
// The official mock loads react-native-worklets' native module, so provide only
// the surface RaceDots uses: gliding is moot under a test that reads testIDs.
jest.mock("react-native-reanimated", () => ({
  __esModule: true,
  default: { createAnimatedComponent: (Component: unknown) => Component },
  useAnimatedProps: (build: () => Record<string, unknown>) => build(),
  useSharedValue: (initial: unknown) => ({ value: initial }),
  withTiming: (toValue: number) => toValue,
  cancelAnimation: () => {},
  Easing: { linear: (t: number) => t },
}));

function renderScreen() {
  const client = new QueryClient({
    // gcTime 0 as well as retry off: the default five-minute cache timer is a
    // live handle, and with a client per render it keeps the jest worker alive
    // long after the suite has finished.
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={client}>
      <RaceRideScreen />
    </QueryClientProvider>,
  );
}

describe("race ride screen", () => {
  it("shows the lap and field readouts from the reducer's own state", async () => {
    await renderScreen();
    expect(screen.getByText(`LAP 1/${RACE_LAPS}`)).toBeTruthy();
    expect(screen.getByText(new RegExp(`P \\d/${RACE_FIELD_SIZE}`))).toBeTruthy();
  });

  it("draws a dot for every rider in the field", async () => {
    await renderScreen();
    expect(screen.getAllByTestId(/race-dot-/)).toHaveLength(RACE_FIELD_SIZE);
  });
});

import { notifyManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import React from "react";

import RaceRideScreen from "@/app/raceRide";
import { NEUTRAL_ROLLOUT_SEC } from "@/game/neutralZone";
import { RACE_FIELD_SIZE, RACE_LAPS } from "@/game/raceFormat";
import type { SensorTick } from "@/utilities/types";

let mockParams: Record<string, string> = {
  trackId: "block-crit",
  difficulty: "standard",
  seed: "42",
  warmupMin: "0",
};

// The gate tones play through expo-audio, whose native module has no jest
// runtime. The screen only needs the hook's audio calls to be inert.
jest.mock("expo-audio", () => ({
  useAudioPlayer: () => ({ play: jest.fn(), seekTo: jest.fn() }),
  setAudioModeAsync: jest.fn(),
}));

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
  useLocalSearchParams: () => mockParams,
}));

// The screen pulls the live trainer/BLE layer through this hook. Mocking at
// this seam keeps the test on the reducer wiring without a BLE stack, and a
// null lastTick keeps the ride clock silent so the grid holds still.
let mockLastTick: SensorTick | null = null;

jest.mock("@/hooks/useTrainer", () => ({
  useTrainer: () => ({
    supported: true,
    status: "connected",
    connectedDevice: { name: "KICKR CORE" },
    errorMessage: undefined,
    lastTick: mockLastTick,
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

const mockCommitOutcome = jest.fn().mockResolvedValue(undefined);

jest.mock("@/services/effortRecords", () => ({
  commitRideOutcome: (...args: unknown[]) => mockCommitOutcome(...args),
}));

const mockSaveRideSamples = jest.fn().mockResolvedValue(undefined);

jest.mock("@/services/rideSamples", () => ({
  saveRideSamples: (...args: unknown[]) => mockSaveRideSamples(...args),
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

beforeEach(() => {
  mockLastTick = null;
  mockCommitOutcome.mockClear();
  mockSaveRideSamples.mockClear();
});

describe("race ride screen", () => {
  beforeEach(() => {
    mockParams = {
      trackId: "block-crit",
      difficulty: "standard",
      seed: "42",
      warmupMin: "0",
    };
  });

  it("shows the lap and field readouts once the race is on", async () => {
    jest.useFakeTimers();
    await renderScreen();
    await act(async () => {
      jest.advanceTimersByTime((NEUTRAL_ROLLOUT_SEC + 1) * 1000);
    });
    expect(screen.getByText(`LAP 1/${RACE_LAPS}`)).toBeTruthy();
    expect(screen.getByText(new RegExp(`P \\d/${RACE_FIELD_SIZE}`))).toBeTruthy();
    jest.useRealTimers();
  });

  it("draws a dot for every rider in the field", async () => {
    await renderScreen();
    expect(screen.getAllByTestId(/race-dot-/)).toHaveLength(RACE_FIELD_SIZE);
  });

  it("counts the neutral down before it names a lap", async () => {
    await renderScreen();
    expect(screen.getByText(/^NEUTRAL /)).toBeTruthy();
    expect(screen.queryByText(`LAP 1/${RACE_LAPS}`)).toBeNull();
  });

  it("opens straight on the map when no warm-up was chosen", async () => {
    await renderScreen();
    expect(screen.queryByText("Warm-up")).toBeNull();
    expect(screen.getAllByTestId(/race-dot-/)).toHaveLength(RACE_FIELD_SIZE);
  });
});

describe("with a warm-up chosen", () => {
  beforeEach(() => {
    mockParams = { ...mockParams, warmupMin: "5" };
  });

  it("opens on the warm-up, not the map", async () => {
    await renderScreen();
    expect(screen.getByText("Warm-up")).toBeTruthy();
    expect(screen.getByText("05:00")).toBeTruthy();
    expect(screen.queryAllByTestId(/race-dot-/)).toHaveLength(0);
  });

  it("hands over to the race when the rider starts early", async () => {
    await renderScreen();
    await act(async () => {
      fireEvent.press(screen.getByLabelText("Start race"));
    });
    expect(screen.queryByText("Warm-up")).toBeNull();
    expect(screen.getAllByTestId(/race-dot-/)).toHaveLength(RACE_FIELD_SIZE);
  });
});

describe("race ride commit", () => {
  /** Advance the ride clock by `seconds` one tick at a time. */
  async function advance(seconds: number) {
    for (let i = 0; i < seconds; i++) {
      await act(async () => {
        jest.advanceTimersByTime(1000);
      });
    }
  }

  // fireEvent opens its own act() scope, so the presses stay outside the async
  // ones: nesting them is what React reports as overlapping act() calls. The
  // commit is an async effect, so it is waited for rather than assumed flushed.
  async function endTheRace() {
    fireEvent.press(screen.getByLabelText("End race"));
    await act(async () => {});
    fireEvent.press(screen.getByLabelText("End ride"));
    await waitFor(() => expect(mockCommitOutcome).toHaveBeenCalled());
  }

  beforeEach(() => {
    jest.useFakeTimers();
    mockParams = {
      trackId: "block-crit",
      difficulty: "standard",
      seed: "42",
      warmupMin: "0",
    };
    mockLastTick = { watts: 250 } as SensorTick;
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  // One race, asserted from both ends: the outcome's distance and the samples
  // are two readings of the same recording, and the point is that they agree.
  // Ending a second race in the same file leaves React's act queue in a state
  // where the next render comes back empty, so this stays a single test.
  it("commits the distance it recorded and saves the samples under the same ride", async () => {
    await renderScreen();
    // Kept inside SAMPLE_STALE_MS: the mocked trainer's tick never changes
    // identity, so the ride clock would read it as a silent link after four
    // seconds and the samples would correctly fall to zero watts.
    await advance(3);
    await endTheRace();

    const commit = mockCommitOutcome.mock.calls[0][0];
    const [rideId, recording] = mockSaveRideSamples.mock.calls[0];

    expect(rideId).toBe(commit.rideId);
    expect(recording.samples).toHaveLength(3);
    expect(recording.samples[2].watts).toBe(250);
    expect(commit.distanceM).toBeGreaterThan(0);
    expect(commit.distanceM).toBe(recording.distanceM);
  });
});

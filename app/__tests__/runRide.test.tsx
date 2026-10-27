import { notifyManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import React from "react";

import RunRideScreen from "@/app/runRide";
import { COOLDOWN_GRADE_PCT, WARMUP_GRADE_PCT, WARMUP_SEC } from "@/game/runFormat";
import { HOLD_GRADE_PCT, HOLD_SEC } from "@/game/runRooms";
import type { ConnectionStatus, SensorTick } from "@/utilities/types";

// Synchronous React Query notifications, as in raceRide.test.tsx.
notifyManager.setNotifyFunction((fn) => fn());
notifyManager.setBatchNotifyFunction((fn) => fn());
notifyManager.setScheduler((fn) => fn());

const mockBack = jest.fn();

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), back: mockBack }),
}));

// Mutable so a test can drop and restore the link and rerender. jest.mock
// factories may only close over names beginning with "mock".
let mockStatus: ConnectionStatus = "connected";
let mockLastTick: SensorTick | null = null;
const mockSetSimGrade = jest.fn().mockResolvedValue(undefined);
const mockReleaseSim = jest.fn().mockResolvedValue(undefined);
const mockReconnect = jest.fn().mockResolvedValue(undefined);
const mockAutoConnect = jest.fn().mockResolvedValue(undefined);

jest.mock("@/hooks/useTrainer", () => ({
  useTrainer: () => ({
    supported: true,
    status: mockStatus,
    connectedDevice: { name: "KICKR CORE" },
    lastTick: mockLastTick,
    simError: null,
    autoConnect: mockAutoConnect,
    reconnect: mockReconnect,
    setSimGrade: mockSetSimGrade,
    releaseSim: mockReleaseSim,
  }),
}));

// The overlay's hook subscribes to the real SensorRegistry, which pulls in
// AsyncStorage. Report mock mode off, as courseRide.test.tsx does.
jest.mock("@/hooks/useMockTrainer", () => ({
  useMockTrainer: () => ({ enabled: false }),
}));

jest.mock("@/services/firestore", () => ({
  getUserProfile: jest.fn().mockResolvedValue({ ftp: 250, weight: 70 }),
}));

jest.mock("react-native-safe-area-context", () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require("react-native-safe-area-context/jest/mock").default,
);

function renderScreen() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  const tree = () => (
    <QueryClientProvider client={client}>
      <RunRideScreen />
    </QueryClientProvider>
  );
  return { view: render(tree()), tree };
}

/** Advances the ride clock; a chunk of ticks folds inside each act. */
async function advance(seconds: number, chunk = 30) {
  for (let done = 0; done < seconds; done += chunk) {
    const step = Math.min(chunk, seconds - done);
    await act(async () => {
      jest.advanceTimersByTime(step * 1000);
    });
  }
}

/** Grades written so far, in order. */
const gradesWritten = () => mockSetSimGrade.mock.calls.map(([g]) => g);

beforeEach(() => {
  jest.useFakeTimers();
  mockStatus = "connected";
  mockLastTick = null;
  mockBack.mockClear();
  mockSetSimGrade.mockClear();
  mockReleaseSim.mockClear();
  mockReconnect.mockClear();
});

afterEach(() => {
  jest.useRealTimers();
});

describe("run ride screen", () => {
  it("writes the warmup grade once and nothing more while it is unchanged", async () => {
    const { view } = renderScreen();
    await view;
    await advance(10);

    expect(gradesWritten()).toEqual([WARMUP_GRADE_PCT]);
  });

  it("writes the Hold grade when the room starts, then the cooldown grade", async () => {
    const { view } = renderScreen();
    await view;

    await advance(WARMUP_SEC);
    expect(gradesWritten()).toEqual([WARMUP_GRADE_PCT, HOLD_GRADE_PCT]);

    await advance(HOLD_SEC);
    expect(gradesWritten()).toEqual([WARMUP_GRADE_PCT, HOLD_GRADE_PCT, COOLDOWN_GRADE_PCT]);
  });

  it("writes nothing while disconnected and reasserts the command on reconnect", async () => {
    const { view, tree } = renderScreen();
    const { rerender } = await view;
    await advance(WARMUP_SEC);
    mockSetSimGrade.mockClear();

    mockStatus = "disconnected";
    await rerender(tree());
    await advance(5);
    expect(mockSetSimGrade).not.toHaveBeenCalled();
    expect(mockReconnect).toHaveBeenCalledTimes(1);

    mockStatus = "connected";
    await rerender(tree());
    expect(gradesWritten()).toEqual([HOLD_GRADE_PCT]);
  });

  it("releases the trainer on exit", async () => {
    const { view } = renderScreen();
    const { unmount } = await view;
    expect(mockReleaseSim).not.toHaveBeenCalled();

    await act(async () => {
      unmount();
    });

    expect(mockReleaseSim).toHaveBeenCalled();
  });

  it("shows the room name, time left, band, room points and run score", async () => {
    const { view } = renderScreen();
    await view;
    expect(screen.getByText("Warmup")).toBeTruthy();
    expect(screen.getByText("03:00")).toBeTruthy();

    await advance(WARMUP_SEC);

    expect(screen.getByText("Hold")).toBeTruthy();
    expect(screen.getByText("04:00")).toBeTruthy();
    expect(screen.getByText("band 220–235 W")).toBeTruthy();
    expect(screen.getByLabelText("room points")).toHaveTextContent("0");
    expect(screen.getByLabelText("run score")).toHaveTextContent("0");
  });

  it("shows shortfall building toward the latch, and a latch closes the room", async () => {
    // No tick: the clock resolves 0 W, under the Hold crack floor.
    const { view } = renderScreen();
    await view;
    await advance(WARMUP_SEC);
    expect(screen.queryByLabelText("shortfall")).toBeNull();

    await advance(10);
    expect(screen.getByLabelText("shortfall")).toHaveTextContent("10 / 30 s");

    await advance(20);
    expect(screen.getByText("Cooldown")).toBeTruthy();
    expect(screen.queryByLabelText("shortfall")).toBeNull();
  });

  it("offers Done only in the cooldown, and Done returns to the hub", async () => {
    const { view } = renderScreen();
    await view;
    expect(screen.queryByLabelText("Done")).toBeNull();

    await advance(WARMUP_SEC + HOLD_SEC);
    expect(screen.getByText("Cooldown")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Done"));

    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it("pauses and resumes from the HUD", async () => {
    const { view } = renderScreen();
    await view;

    await fireEvent.press(screen.getByLabelText("Pause run"));
    await advance(5);
    expect(screen.getByText("03:00")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Resume run"));
    await advance(5);
    expect(screen.getByText("02:55")).toBeTruthy();
  });
});

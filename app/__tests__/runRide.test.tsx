import { notifyManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import React from "react";
import { Alert, type AlertButton } from "react-native";

import RunRideScreen from "@/app/runRide";
import { CARD_TEXT, offerCards } from "@/game/runCards";
import {
  COOLDOWN_GRADE_PCT,
  DRAFT_GRADE_PCT,
  DRAFT_WINDOW_SEC,
  MAIN_ROOM_COUNT,
  WARMUP_GRADE_PCT,
  WARMUP_SEC,
} from "@/game/runFormat";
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

/** The main run: six rooms ridden in full, a draft window between each. */
const MAIN_RUN_SEC = MAIN_ROOM_COUNT * HOLD_SEC + (MAIN_ROOM_COUNT - 1) * DRAFT_WINDOW_SEC;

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

  it("writes each grade once as the phase changes, through to the cooldown", async () => {
    const { view } = renderScreen();
    await view;

    await advance(WARMUP_SEC);
    expect(gradesWritten()).toEqual([WARMUP_GRADE_PCT, HOLD_GRADE_PCT]);

    await advance(HOLD_SEC - 1);
    expect(gradesWritten()).toEqual([WARMUP_GRADE_PCT, HOLD_GRADE_PCT]);

    await advance(1);
    expect(gradesWritten()).toEqual([WARMUP_GRADE_PCT, HOLD_GRADE_PCT, DRAFT_GRADE_PCT]);

    await advance(MAIN_RUN_SEC - HOLD_SEC);
    const roomThenDraft = [HOLD_GRADE_PCT, DRAFT_GRADE_PCT];
    expect(gradesWritten()).toEqual([
      WARMUP_GRADE_PCT,
      ...Array.from({ length: MAIN_ROOM_COUNT - 1 }, () => roomThenDraft).flat(),
      HOLD_GRADE_PCT,
      COOLDOWN_GRADE_PCT,
    ]);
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

  it("offers Done only in the cooldown, and Done returns to the hub", async () => {
    const { view } = renderScreen();
    await view;
    expect(screen.queryByLabelText("Done")).toBeNull();

    await advance(WARMUP_SEC + MAIN_RUN_SEC);
    expect(screen.getByText("Cooldown")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Done"));

    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it("offers the draft as tiles, and a picked Metronome triples the next Hold's mult", async () => {
    // The session seeds off the wall clock: start at a time whose first offer
    // includes Metronome.
    let now = 0;
    while (!offerCards(now % 2 ** 31, 0).includes("metronome")) now++;
    jest.setSystemTime(now);
    const { view } = renderScreen();
    await view;

    await advance(WARMUP_SEC);
    expect(screen.getByLabelText("mult")).toHaveTextContent("×1");

    await advance(HOLD_SEC);
    expect(screen.getByText("Draft")).toBeTruthy();
    expect(screen.getByText("Next: Room 2 · Hold")).toBeTruthy();
    for (const id of offerCards(now % 2 ** 31, 0)) {
      expect(screen.getByLabelText(CARD_TEXT[id].name)).toBeTruthy();
    }

    await fireEvent.press(screen.getByLabelText("Metronome"));
    expect(screen.getByLabelText("Metronome").props.accessibilityState).toMatchObject({
      selected: true,
    });

    await advance(DRAFT_WINDOW_SEC);
    expect(screen.getByText("Hold")).toBeTruthy();
    expect(screen.getByLabelText("mult")).toHaveTextContent("×3");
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

  it("End, once confirmed, banks the room and goes to cooldown", async () => {
    const alert = jest.spyOn(Alert, "alert");
    const { view, tree } = renderScreen();
    const { rerender } = await view;
    await advance(WARMUP_SEC);
    // In band, and fresh: a sample goes stale after 4 s.
    mockLastTick = { watts: 230 } as SensorTick;
    await rerender(tree());
    await advance(3);

    await fireEvent.press(screen.getByLabelText("End run"));
    const buttons = alert.mock.calls[0][2] as AlertButton[];
    const confirm = buttons.find((b) => b.text === "End run");
    await act(async () => {
      confirm?.onPress?.();
    });

    expect(screen.getByText("Cooldown")).toBeTruthy();
    expect(screen.getByLabelText("run score")).toHaveTextContent("3");
    expect(screen.queryByLabelText("End run")).toBeNull();
    alert.mockRestore();
  });

  it("End stays put if the rider cancels", async () => {
    const alert = jest.spyOn(Alert, "alert");
    const { view } = renderScreen();
    await view;

    await fireEvent.press(screen.getByLabelText("End run"));
    const buttons = alert.mock.calls[0][2] as AlertButton[];
    await act(async () => {
      buttons.find((b) => b.style === "cancel")?.onPress?.();
    });

    expect(screen.getByText("Warmup")).toBeTruthy();
    alert.mockRestore();
  });
});

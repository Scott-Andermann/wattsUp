import { notifyManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import React from "react";
import { Alert, type AlertButton } from "react-native";

import RunRideScreen from "@/app/runRide";
import { DEFAULT_CRACK_CONFIG } from "@/game/crackDetector";
import { CARD_TEXT, offerCards } from "@/game/runCards";
import {
  COOLDOWN_GRADE_PCT,
  DRAFT_GRADE_PCT,
  DRAFT_WINDOW_SEC,
  MAIN_ROOM_COUNT,
  DRAFT_SKIP_LEAD_SEC,
  roomKindAt,
  WARMUP_GRADE_PCT,
  WARMUP_SEC,
} from "@/game/runFormat";
import { CLIMB_GRADE_PCT, ERG_SETTLE_SEC, HOLD_GRADE_PCT } from "@/game/runRooms";
import { RUN_NAME, RUN_SIGNATURE } from "@/game/runCommit";
import type {
  ConnectionStatus,
  RideCommit,
  SensorTick,
  StoredRideOutcome,
} from "@/utilities/types";

/**
 * With no tick the clock resolves 0 W, so a sim room cracks out this long
 * after it opens. A Grind checks no crack until its trainer settles.
 */
const LATCHED_ROOM_SEC = DEFAULT_CRACK_CONFIG.sustainedSec;
const LATCHED_GRIND_SEC = ERG_SETTLE_SEC + LATCHED_ROOM_SEC;

// Synchronous React Query notifications, as in raceRide.test.tsx.
notifyManager.setNotifyFunction((fn) => fn());
notifyManager.setBatchNotifyFunction((fn) => fn());
notifyManager.setScheduler((fn) => fn());

const mockBack = jest.fn();

/** The session seeds off the clock; this one draws Hold, Climb, Grind, Hold, Climb, Grind. */
const HOLD_FIRST_CLOCK_MS = 9_000_000;
const HOLD_FIRST_ROOMS = Array.from({ length: MAIN_ROOM_COUNT }, (_, i) =>
  roomKindAt(HOLD_FIRST_CLOCK_MS, i + 1),
);
/** The main run at 0 W: six cracked-out rooms, a draft window between each. */
const LATCHED_MAIN_RUN_SEC =
  HOLD_FIRST_ROOMS.reduce((a, kind) => a + (kind === "grind" ? LATCHED_GRIND_SEC : LATCHED_ROOM_SEC), 0) +
  (MAIN_ROOM_COUNT - 1) * DRAFT_WINDOW_SEC;
/** From the start to the opening of room 3, its Grind, at 0 W. */
const TO_GRIND_SEC = WARMUP_SEC + 2 * (LATCHED_ROOM_SEC + DRAFT_WINDOW_SEC);

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), back: mockBack }),
}));

// Mutable so a test can drop and restore the link and rerender. jest.mock
// factories may only close over names beginning with "mock".
let mockStatus: ConnectionStatus = "connected";
let mockLastTick: SensorTick | null = null;
// Every trainer write, in order, so a test can see the target land before ERG.
const mockWrites: string[] = [];
const mockSetSimGrade = jest.fn(async (gradePct: number) => {
  mockWrites.push(`grade ${gradePct}`);
});
const mockSetTargetWatts = jest.fn(async (watts: number) => {
  mockWrites.push(`target ${watts}`);
});
const mockSetErgEnabled = jest.fn(async (enabled: boolean) => {
  mockWrites.push(`erg ${enabled}`);
});
const mockReleaseSim = jest.fn().mockResolvedValue(undefined);
const mockReleaseErg = jest.fn().mockResolvedValue(undefined);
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
    setTargetWatts: mockSetTargetWatts,
    setErgEnabled: mockSetErgEnabled,
    releaseErg: mockReleaseErg,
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

// Every save, in order, so a test can see samples follow the outcome.
const mockSaves: string[] = [];
const mockCommitOutcome = jest.fn(async (_commit: RideCommit) => {
  mockSaves.push("outcome");
});
const mockSaveSamples = jest.fn(async () => {
  mockSaves.push("samples");
});
let mockOutcomes: StoredRideOutcome[] = [];

jest.mock("@/services/effortRecords", () => ({
  commitRideOutcome: (commit: RideCommit) => mockCommitOutcome(commit),
  loadRideOutcomes: () => Promise.resolve(mockOutcomes),
}));

jest.mock("@/services/rideSamples", () => ({
  saveRideSamples: () => mockSaveSamples(),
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

/** A saved run that scored `score`. */
const runOutcome = (score: number): StoredRideOutcome => ({
  rideId: `run-${score}`,
  workoutSignature: RUN_SIGNATURE,
  endedAtMs: 0,
  ftpAtRide: 250,
  totalBurnJ: 0,
  peakBurnJ: 0,
  cracked: false,
  burnAtCrackJ: null,
  crackAtElapsedSec: null,
  pausedSec: 0,
  elapsedSec: 600,
  endReason: "abandoned",
  runResult: {
    seed: 1,
    score,
    scoreAtFinish: null,
    roomsRidden: 1,
    roomsCleared: 0,
    endCause: "rider-ended",
    cards: [],
    rooms: [],
  },
});

/** Grades written so far, in order. */
const gradesWritten = () => mockSetSimGrade.mock.calls.map(([g]) => g);

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(HOLD_FIRST_CLOCK_MS);
  mockStatus = "connected";
  mockLastTick = null;
  mockBack.mockClear();
  mockSetSimGrade.mockClear();
  mockReleaseSim.mockClear();
  mockSetTargetWatts.mockClear();
  mockSetErgEnabled.mockClear();
  mockReleaseErg.mockClear();
  mockWrites.length = 0;
  mockReconnect.mockClear();
  mockCommitOutcome.mockClear();
  mockSaveSamples.mockClear();
  mockSaves.length = 0;
  mockOutcomes = [];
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

    await advance(LATCHED_ROOM_SEC - 1);
    expect(gradesWritten()).toEqual([WARMUP_GRADE_PCT, HOLD_GRADE_PCT]);

    await advance(1);
    expect(gradesWritten()).toEqual([WARMUP_GRADE_PCT, HOLD_GRADE_PCT, DRAFT_GRADE_PCT]);

    await advance(LATCHED_MAIN_RUN_SEC - LATCHED_ROOM_SEC);
    expect(HOLD_FIRST_ROOMS).toEqual(["hold", "climb", "grind", "hold", "climb", "grind"]);
    // A Grind writes no grade; the window after it writes the flat one again.
    expect(gradesWritten()).toEqual([
      WARMUP_GRADE_PCT,
      HOLD_GRADE_PCT,
      DRAFT_GRADE_PCT,
      CLIMB_GRADE_PCT,
      DRAFT_GRADE_PCT,
      DRAFT_GRADE_PCT,
      HOLD_GRADE_PCT,
      DRAFT_GRADE_PCT,
      CLIMB_GRADE_PCT,
      DRAFT_GRADE_PCT,
      COOLDOWN_GRADE_PCT,
    ]);
  });

  it("hands the trainer to ERG for a Grind, target first, and back to grade after it", async () => {
    const { view } = renderScreen();
    await view;

    // The window before the Grind holds the grade until its lead.
    await advance(TO_GRIND_SEC - DRAFT_SKIP_LEAD_SEC - 1);
    expect(mockSetErgEnabled).not.toHaveBeenCalled();
    mockWrites.length = 0;

    await advance(1);
    expect(mockWrites).toEqual(["target 250", "erg true"]);

    // Steady through the room: nothing more until it cracks out.
    await advance(DRAFT_SKIP_LEAD_SEC + LATCHED_GRIND_SEC - 1);
    expect(mockWrites).toEqual(["target 250", "erg true"]);

    await advance(1);
    expect(screen.getByText("Draft")).toBeTruthy();
    expect(mockWrites).toEqual(["target 250", "erg true", `grade ${DRAFT_GRADE_PCT}`]);
  });

  it("reasserts ERG after a reconnect mid-Grind", async () => {
    const { view, tree } = renderScreen();
    const { rerender } = await view;
    await advance(TO_GRIND_SEC);
    expect(screen.getByText("Grind")).toBeTruthy();
    mockWrites.length = 0;

    mockStatus = "disconnected";
    await rerender(tree());
    await advance(1);
    expect(mockWrites).toEqual([]);

    mockStatus = "connected";
    await rerender(tree());
    await act(async () => {});
    expect(mockWrites).toEqual(["target 250", "erg true"]);
  });

  it("previews a Climb in the draft, then names it and shows no band", async () => {
    const { view } = renderScreen();
    await view;

    await advance(WARMUP_SEC + LATCHED_ROOM_SEC);
    expect(screen.getByText("Next: Room 2 · Climb")).toBeTruthy();

    await advance(DRAFT_WINDOW_SEC);
    expect(screen.getByText("Climb")).toBeTruthy();
    expect(screen.queryByText(/^band /)).toBeNull();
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
    expect(mockReleaseErg).not.toHaveBeenCalled();

    await act(async () => {
      unmount();
    });

    expect(mockReleaseSim).toHaveBeenCalled();
    expect(mockReleaseErg).toHaveBeenCalled();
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

  it("shows shortfall building toward the latch, and a latch moves on to a draft window", async () => {
    // No tick: the clock resolves 0 W, under the Hold crack floor.
    const { view } = renderScreen();
    await view;
    await advance(WARMUP_SEC);
    expect(screen.queryByLabelText("shortfall")).toBeNull();

    await advance(10);
    expect(screen.getByLabelText("shortfall")).toHaveTextContent("10 / 30 s");

    await advance(20);
    expect(screen.getByText("Draft")).toBeTruthy();
    expect(screen.getByText("01:30")).toBeTruthy();
    expect(screen.queryByLabelText("shortfall")).toBeNull();
  });

  it("offers Done only in the cooldown, and Done saves the run then returns to the hub", async () => {
    const { view } = renderScreen();
    await view;
    expect(screen.queryByLabelText("Done")).toBeNull();

    await advance(WARMUP_SEC + LATCHED_MAIN_RUN_SEC);
    expect(screen.getByText("Cooldown")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Done"));

    await waitFor(() => expect(mockBack).toHaveBeenCalledTimes(1));
    expect(mockCommitOutcome).toHaveBeenCalledTimes(1);
    const commit = mockCommitOutcome.mock.calls[0][0];
    expect(commit.workoutSignature).toBe(RUN_SIGNATURE);
    expect(commit.workoutName).toBe(RUN_NAME);
    expect(commit.freeRide).toBe(true);
    expect(commit.cracked).toBe(false);
    expect(commit.endReason).toBe("completed");
    // At 0 W every room cracked out: ridden, not cleared, yet the finish was reached.
    // The two Climbs scored their coast from par to a stall, 3 each; the two
    // Grinds the 30 s survived between the settle and the crack.
    expect(commit.runResult).toMatchObject({
      roomsRidden: MAIN_ROOM_COUNT,
      roomsCleared: 0,
      scoreAtFinish: 66,
    });
    // Samples go quietly, after the outcome.
    expect(mockSaves).toEqual(["outcome", "samples"]);
  });

  it("shows the results against the personal best, flagging a new best", async () => {
    const alert = jest.spyOn(Alert, "alert");
    mockOutcomes = [runOutcome(2)];
    const { view, tree } = renderScreen();
    const { rerender } = await view;
    await advance(WARMUP_SEC);
    mockLastTick = { watts: 230 } as SensorTick;
    await rerender(tree());
    await advance(3);

    await fireEvent.press(screen.getByLabelText("End run"));
    const buttons = alert.mock.calls[0][2] as AlertButton[];
    await act(async () => {
      buttons.find((b) => b.text === "End run")?.onPress?.();
    });

    expect(screen.getByLabelText("final score")).toHaveTextContent("3");
    expect(screen.getByLabelText("personal best")).toHaveTextContent("2");
    expect(screen.getByLabelText("rooms cleared")).toHaveTextContent("0/1");
    expect(screen.getByText("NEW BEST")).toBeTruthy();
    alert.mockRestore();
  });

  it.each([
    ["Skip", ["Dev skip"], "Hold"],
    ["Crack", ["Dev skip", "Dev crack"], "Draft"],
  ])("after %s, Done returns to the hub saving nothing", async (_name, presses, title) => {
    const alert = jest.spyOn(Alert, "alert");
    const { view } = renderScreen();
    await view;

    for (const label of presses) {
      await fireEvent.press(screen.getByLabelText(label));
    }
    expect(screen.getByText(title)).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("End run"));
    const buttons = alert.mock.calls[0][2] as AlertButton[];
    await act(async () => {
      buttons.find((b) => b.text === "End run")?.onPress?.();
    });
    await fireEvent.press(screen.getByLabelText("Done"));

    await waitFor(() => expect(mockBack).toHaveBeenCalledTimes(1));
    expect(mockCommitOutcome).not.toHaveBeenCalled();
    expect(mockSaveSamples).not.toHaveBeenCalled();
    alert.mockRestore();
  });

  it("offers the draft as tiles, and a picked Metronome triples the next Hold's mult", async () => {
    // The session seeds off the wall clock: start at a time whose first offer
    // includes Metronome, between a sim room that cracks out at the usual pace
    // and a Hold.
    const fits = (seed: number) =>
      offerCards(seed, 0).includes("metronome") &&
      roomKindAt(seed, 1) !== "grind" &&
      roomKindAt(seed, 2) === "hold";
    let now = 0;
    while (!fits(now % 2 ** 31)) now++;
    jest.setSystemTime(now);
    const { view } = renderScreen();
    await view;

    await advance(WARMUP_SEC);
    expect(screen.getByLabelText("mult")).toHaveTextContent("×1");

    // At 0 W room 1 cracks out into the first draft window.
    await advance(LATCHED_ROOM_SEC);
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
    expect(screen.getByLabelText("final score")).toHaveTextContent("3");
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

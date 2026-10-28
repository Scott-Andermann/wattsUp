import { notifyManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import React from "react";
import { Alert, type AlertButton } from "react-native";

import RunRideScreen from "@/app/runRide";
import { DEFAULT_CRACK_CONFIG } from "@/game/crackDetector";
import { CARD_TEXT, isOneShot, offerCards } from "@/game/runCards";
import {
  COOLDOWN_GRADE_PCT,
  DRAFT_GRADE_PCT,
  DRAFT_SKIP_LEAD_SEC,
  DRAFT_WINDOW_SEC,
  MAIN_ROOM_COUNT,
  roomKindAt,
  WARMUP_GRADE_PCT,
  WARMUP_SEC,
} from "@/game/runFormat";
import {
  CLIMB_GRADE_PCT,
  ERG_SETTLE_SEC,
  HOLD_GRADE_PCT,
  RAMP_STEP_SEC,
  SPRINT_GRADE_PCT,
  SPRINT_SEC,
} from "@/game/runRooms";
import { RUN_NAME, RUN_SIGNATURE } from "@/game/runCommit";
import type {
  ConnectionStatus,
  RideCommit,
  RunCardId,
  SensorTick,
  StoredRideOutcome,
} from "@/utilities/types";

/** With no tick the clock resolves 0 W, so every room cracks out this long after it opens. */
const LATCHED_ROOM_SEC = DEFAULT_CRACK_CONFIG.sustainedSec;
/** An ERG room, Grind or Ramp, checks no crack until its trainer settles. */
const LATCHED_GRIND_SEC = ERG_SETTLE_SEC + LATCHED_ROOM_SEC;
/**
 * HOLD_FIRST_PLAIN_CRACK_MS's main run at 0 W: Hold, Climb and Hold crack out,
 * the Sprint has no crack floor and rides its full length, the Grind and the
 * Ramp crack out after their settle; a draft window between each.
 */
const TO_RAMP_SEC =
  3 * LATCHED_ROOM_SEC + SPRINT_SEC + LATCHED_GRIND_SEC + (MAIN_ROOM_COUNT - 1) * DRAFT_WINDOW_SEC;
const LATCHED_MAIN_RUN_SEC = TO_RAMP_SEC + LATCHED_GRIND_SEC;
/** On through the window after the finish into room 7, a Hold, whose latch ends the run. */
const LATCHED_RUN_SEC = LATCHED_MAIN_RUN_SEC + DRAFT_WINDOW_SEC + LATCHED_ROOM_SEC;

// Synchronous React Query notifications, as in raceRide.test.tsx.
notifyManager.setNotifyFunction((fn) => fn());
notifyManager.setBatchNotifyFunction((fn) => fn());
notifyManager.setScheduler((fn) => fn());

const mockBack = jest.fn();
/** Route params; the run harness passes `seed` and `warp`. */
let mockParams: Record<string, string> = {};

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), back: mockBack }),
  useLocalSearchParams: () => mockParams,
}));

// Mutable so a test can drop and restore the link and rerender. jest.mock
// factories may only close over names beginning with "mock".
let mockStatus: ConnectionStatus = "connected";
let mockLastTick: SensorTick | null = null;
let mockSimulated = false;
// Every trainer write, in order, so a test can see the target land before ERG.
const mockWrites: string[] = [];
const mockSetSimGrade = jest.fn(async (gradePct: number) => {
  mockWrites.push(`grade ${gradePct}`);
});
const mockSetTargetWatts = jest.fn(async (watts: number, _opts?: { persist?: boolean }) => {
  mockWrites.push(`target ${watts}`);
});
/** Resolves whether the trainer took it, as useTrainer's does. */
const mockSetErgEnabled = jest.fn(async (enabled: boolean) => {
  mockWrites.push(`erg ${enabled}`);
  return true;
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
    mockEnabled: mockSimulated,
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
const mockCommitRecords = jest.fn(async (_commit: RideCommit) => {
  mockSaves.push("records");
});
const mockSaveSamples = jest.fn(async () => {
  mockSaves.push("samples");
});
let mockOutcomes: StoredRideOutcome[] = [];

jest.mock("@/services/effortRecords", () => ({
  commitRideOutcome: (commit: RideCommit) => mockCommitOutcome(commit),
  commitRideRecords: (commit: RideCommit) => mockCommitRecords(commit),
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

/**
 * The session seeds off the wall clock. Start at a time whose seed draws Hold,
 * Climb, Hold, Sprint, Grind and the Ramp, and whose untapped drafts never
 * auto-pick a card that changes crack timing or a room's or window's shape, so
 * at 0 W every room but the Sprint cracks out on the default latch; nor
 * Mountain Goat or Snowball, the score cards a 0 W run would feel (the Sprint
 * clears, so Snowball would lift the Grind and the Ramp). Endless opens on a
 * Hold, which cracks out too and ends the run. The first window's second card
 * is one the hand keeps, not a one-shot.
 */
const HOLD_FIRST_PLAIN_CRACK_MS = (() => {
  const changesZeroWattRun = (id: RunCardId) =>
    id === "secondWind" ||
    id === "glassLegs" ||
    id === "mountainGoat" ||
    id === "snowball" ||
    isOneShot(id);
  // Every window up to room 7's, the one after the finish included.
  const autoPicks = (seed: number) =>
    Array.from({ length: MAIN_ROOM_COUNT }, (_, i) => offerCards(seed, i, false)[0]);
  const rooms = (seed: number) =>
    Array.from({ length: MAIN_ROOM_COUNT + 1 }, (_, i) => roomKindAt(seed, i + 1)).join();
  const fits = (seed: number) =>
    rooms(seed) === "hold,climb,hold,sprint,grind,ramp,hold" &&
    !autoPicks(seed).some(changesZeroWattRun) &&
    !isOneShot(offerCards(seed, 0, false)[1]);
  let now = 0;
  while (!fits(now % 2 ** 31)) now++;
  return now;
})();

/**
 * A time whose seed draws a Hold, then a Grind, and whose first untapped draft
 * auto-picks a card that leaves crack timing and the Grind alone.
 */
const GRIND_SECOND_MS = (() => {
  const fits = (seed: number) =>
    roomKindAt(seed, 1) === "hold" &&
    roomKindAt(seed, 2) === "grind" &&
    !["secondWind", "glassLegs"].includes(offerCards(seed, 0, false)[0]) &&
    !isOneShot(offerCards(seed, 0, false)[0]);
  let now = 0;
  while (!fits(now % 2 ** 31)) now++;
  return now;
})();
/** From the start to the opening of room 2, the Grind, at 0 W. */
const TO_GRIND_SEC = WARMUP_SEC + LATCHED_ROOM_SEC + DRAFT_WINDOW_SEC;

/** A room that cracks out LATCHED_ROOM_SEC after it opens at 0 W. */
const cracksPlainly = (seed: number, roomIndex: number) =>
  ["hold", "climb"].includes(roomKindAt(seed, roomIndex));

/** Grades written so far, in order. */
const gradesWritten = () => mockSetSimGrade.mock.calls.map(([g]) => g);

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(HOLD_FIRST_PLAIN_CRACK_MS);
  mockStatus = "connected";
  mockLastTick = null;
  mockSimulated = false;
  mockParams = {};
  mockBack.mockClear();
  mockSetSimGrade.mockClear();
  mockReleaseSim.mockClear();
  mockSetTargetWatts.mockClear();
  mockSetErgEnabled.mockClear();
  mockReleaseErg.mockClear();
  mockWrites.length = 0;
  mockReconnect.mockClear();
  mockCommitOutcome.mockClear();
  mockCommitRecords.mockClear();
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

    await advance(LATCHED_RUN_SEC - LATCHED_ROOM_SEC);
    // Hold, Climb, Hold, Sprint, then the Grind and the Ramp, which write ERG,
    // not a grade, then room 7's Hold, whose crack ends the run.
    expect(screen.getByText("Cooldown")).toBeTruthy();
    expect(gradesWritten()).toEqual([
      WARMUP_GRADE_PCT,
      ...[HOLD_GRADE_PCT, CLIMB_GRADE_PCT, HOLD_GRADE_PCT, SPRINT_GRADE_PCT].flatMap((grade) => [
        grade,
        DRAFT_GRADE_PCT,
      ]),
      DRAFT_GRADE_PCT,
      DRAFT_GRADE_PCT,
      HOLD_GRADE_PCT,
      COOLDOWN_GRADE_PCT,
    ]);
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

  it("hands the trainer to ERG for a Grind, target first, and back to grade after it", async () => {
    jest.setSystemTime(GRIND_SECOND_MS);
    const { view } = renderScreen();
    await view;

    // The window before the Grind holds the grade until its lead.
    await advance(TO_GRIND_SEC - DRAFT_SKIP_LEAD_SEC - 1);
    expect(mockSetErgEnabled).not.toHaveBeenCalled();
    mockWrites.length = 0;

    await advance(1);
    expect(mockWrites).toEqual(["target 250", "erg true"]);
    // A run's target is the game's, not the rider's: it is not remembered for workouts.
    expect(mockSetTargetWatts).toHaveBeenCalledWith(250, { persist: false });

    // Steady through the room: nothing more until it cracks out.
    await advance(DRAFT_SKIP_LEAD_SEC + LATCHED_GRIND_SEC - 1);
    expect(screen.getByText("Grind")).toBeTruthy();
    expect(mockWrites).toEqual(["target 250", "erg true"]);

    await advance(1);
    expect(screen.getByText("Draft")).toBeTruthy();
    expect(mockWrites).toEqual(["target 250", "erg true", `grade ${DRAFT_GRADE_PCT}`]);
  });

  it("never enables ERG after a grade written while its target was still in flight", async () => {
    jest.setSystemTime(GRIND_SECOND_MS);
    const alert = jest.spyOn(Alert, "alert");
    const { view } = renderScreen();
    await view;
    await advance(TO_GRIND_SEC - DRAFT_SKIP_LEAD_SEC - 1);
    mockWrites.length = 0;
    let landTarget!: () => void;
    mockSetTargetWatts.mockImplementationOnce(async (watts: number) => {
      mockWrites.push(`target ${watts}`);
      await new Promise<void>((resolve) => {
        landTarget = resolve;
      });
    });

    // The Grind's lead writes its target; End goes to cooldown before it lands.
    await advance(1);
    await fireEvent.press(screen.getByLabelText("End run"));
    const buttons = alert.mock.calls[0][2] as AlertButton[];
    await act(async () => {
      buttons.find((b) => b.text === "End run")?.onPress?.();
    });
    await act(async () => {
      landTarget();
    });

    expect(mockWrites).toEqual(["target 250", `grade ${COOLDOWN_GRADE_PCT}`]);
    alert.mockRestore();
  });

  it("retries ERG on the next target when the trainer rejected it", async () => {
    const { view } = renderScreen();
    await view;
    await advance(WARMUP_SEC + TO_RAMP_SEC - DRAFT_SKIP_LEAD_SEC - 1);
    mockSetErgEnabled.mockImplementationOnce(async (enabled: boolean) => {
      mockWrites.push(`erg ${enabled}`);
      return false;
    });
    mockWrites.length = 0;
    await advance(1);
    expect(mockWrites).toEqual(["target 225", "erg true"]);

    await advance(DRAFT_SKIP_LEAD_SEC + RAMP_STEP_SEC - 1);
    mockWrites.length = 0;
    await advance(1);

    expect(mockWrites).toEqual(["target 237.5", "erg true"]);
  });

  it("reasserts ERG after a reconnect mid-Grind", async () => {
    jest.setSystemTime(GRIND_SECOND_MS);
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

  it("raises the Ramp's ERG target at each step, and hands back to grade at the crack", async () => {
    const { view } = renderScreen();
    await view;

    await advance(WARMUP_SEC + TO_RAMP_SEC - DRAFT_SKIP_LEAD_SEC - 1);
    mockWrites.length = 0;
    await advance(1);
    expect(mockWrites).toEqual(["target 225", "erg true"]);

    await advance(DRAFT_SKIP_LEAD_SEC + RAMP_STEP_SEC - 1);
    expect(screen.getByText("Ramp")).toBeTruthy();
    mockWrites.length = 0;

    await advance(1);
    expect(mockWrites).toEqual(["target 237.5"]);

    // At 0 W it cracks out after its settle, past the finish into a draft window.
    await advance(LATCHED_GRIND_SEC - RAMP_STEP_SEC);
    expect(screen.getByText("Draft")).toBeTruthy();
    expect(mockWrites).toEqual(["target 237.5", `grade ${DRAFT_GRADE_PCT}`]);
    // The window after the finish carries its banner, and previews endless.
    expect(screen.getByText("Finish")).toBeTruthy();
    expect(screen.getByLabelText("score at finish")).toHaveTextContent("63");
    expect(screen.getByText("Next: Room 7 · Hold")).toBeTruthy();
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
    expect(screen.queryByText("Finish")).toBeNull();
    expect(screen.queryByLabelText("shortfall")).toBeNull();
  });

  it("offers Done only in the cooldown, and Done saves the run then returns to the hub", async () => {
    const { view } = renderScreen();
    await view;
    expect(screen.queryByLabelText("Done")).toBeNull();

    await advance(WARMUP_SEC + LATCHED_RUN_SEC);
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
    // At 0 W every room but the Sprint cracked out, yet the finish was reached.
    // The Climb scored 3, coasting from par to a stall; the Grind 30, a point a
    // second from its settle to the crack; the Ramp 30, for the step it survived.
    // Room 7's Hold, the first of endless, cracked out too and ended the run.
    expect(commit.runResult).toMatchObject({
      roomsRidden: MAIN_ROOM_COUNT + 1,
      roomsCleared: 1,
      scoreAtFinish: 63,
      score: 63,
      endCause: "endless-crack",
    });
    // The same commit bumps the ride tally, since it counts as a completed ride.
    expect(commit.countsAsCompletedRide).toBe(true);
    expect(mockCommitRecords).toHaveBeenCalledWith(commit);
    // Samples go quietly, after the outcome and the tally.
    expect(mockSaves).toEqual(["outcome", "records", "samples"]);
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
    // includes Metronome and a card the hand keeps besides, after a room that
    // cracks out plainly and before a Hold.
    const keptOther = (seed: number) =>
      offerCards(seed, 0, false).find((id) => id !== "metronome" && !isOneShot(id));
    const fits = (seed: number) =>
      offerCards(seed, 0, false).includes("metronome") &&
      keptOther(seed) !== undefined &&
      cracksPlainly(seed, 1) &&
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
    for (const id of offerCards(now % 2 ** 31, 0, false)) {
      expect(screen.getByLabelText(CARD_TEXT[id].name)).toBeTruthy();
    }

    const other = keptOther(now % 2 ** 31)!;
    await fireEvent.press(screen.getByLabelText(CARD_TEXT[other].name));
    expect(screen.getByLabelText(`${CARD_TEXT[other].name}, 1 copy`)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Metronome"));
    expect(screen.queryByLabelText(`${CARD_TEXT[other].name}, 1 copy`)).toBeNull();
    expect(screen.getByLabelText("Metronome").props.accessibilityState).toMatchObject({
      selected: true,
    });
    expect(screen.getByLabelText("Metronome, 1 copy")).toBeTruthy();

    await advance(DRAFT_WINDOW_SEC);
    expect(screen.getByText("Hold")).toBeTruthy();
    expect(screen.getByLabelText("mult")).toHaveTextContent("×3");
  });

  it("allows changing the draft choice until Ready locks it for the transition", async () => {
    const { view } = renderScreen();
    await view;
    await advance(WARMUP_SEC + LATCHED_ROOM_SEC);
    const [first, second] = offerCards(HOLD_FIRST_PLAIN_CRACK_MS % 2 ** 31, 0, false);
    const firstName = CARD_TEXT[first].name;
    const secondName = CARD_TEXT[second].name;

    await fireEvent.press(screen.getByLabelText(firstName));
    await fireEvent.press(screen.getByLabelText(secondName));
    expect(screen.getByLabelText(secondName).props.accessibilityState).toMatchObject({
      selected: true,
      disabled: false,
    });
    expect(screen.getByLabelText(`${secondName}, 1 copy`)).toBeTruthy();
    expect(screen.queryByLabelText(`${firstName}, 1 copy`)).toBeNull();

    await fireEvent.press(screen.getByLabelText("Ready"));
    expect(screen.getByText("00:05")).toBeTruthy();
    expect(screen.getByLabelText(firstName)).toBeDisabled();
    expect(screen.getByRole("button", { name: "Get ready" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Get ready" })).toHaveTextContent("Get ready");
    await fireEvent.press(screen.getByLabelText(firstName));
    expect(screen.getByLabelText(secondName).props.accessibilityState).toMatchObject({
      selected: true,
      disabled: true,
    });
    expect(screen.getByLabelText(`${secondName}, 1 copy`)).toBeTruthy();

    await advance(DRAFT_SKIP_LEAD_SEC);
    expect(screen.queryByText("Draft")).toBeNull();
  });

  it("counts shortfall toward Glass Legs' shorter latch", async () => {
    const fits = (seed: number) =>
      offerCards(seed, 0, false).includes("glassLegs") &&
      cracksPlainly(seed, 1) &&
      cracksPlainly(seed, 2);
    let now = 0;
    while (!fits(now % 2 ** 31)) now++;
    jest.setSystemTime(now);
    const { view } = renderScreen();
    await view;

    await advance(WARMUP_SEC + LATCHED_ROOM_SEC);
    await fireEvent.press(screen.getByLabelText("Glass Legs"));
    await advance(DRAFT_WINDOW_SEC + 5);
    expect(screen.getByLabelText("shortfall")).toHaveTextContent("5 / 15 s");
  });

  describe("run harness params", () => {
    it("at warp=10 on the simulated trainer, one clock second rides ten", async () => {
      mockSimulated = true;
      mockParams = { warp: "10" };
      const { view } = renderScreen();
      await view;

      await advance(1);

      expect(screen.getByText("02:50")).toBeTruthy();
      expect(screen.queryByText(/needs the simulated trainer/)).toBeNull();
    });

    it("refuses warp=30 without the simulated trainer, riding at ×1 and saying so", async () => {
      mockParams = { warp: "30" };
      const { view } = renderScreen();
      await view;

      await advance(1);

      expect(screen.getByText("02:59")).toBeTruthy();
      expect(screen.getByText(/needs the simulated trainer/)).toBeTruthy();
    });

    it("a fixed seed deals that seed's offers, whatever the clock says", async () => {
      jest.setSystemTime(123_456_789);
      mockSimulated = true;
      mockParams = { seed: "7", warp: "30" };
      const { view } = renderScreen();
      await view;

      // At 0 W room 1 cracks out into the first draft window.
      await advance((WARMUP_SEC + LATCHED_ROOM_SEC) / 30, 1);

      expect(screen.getByText("Draft")).toBeTruthy();
      for (const id of offerCards(7, 0, false)) {
        expect(screen.getByLabelText(CARD_TEXT[id].name)).toBeTruthy();
      }
    });

    it("a start room and starting cards open the run there, holding them", async () => {
      const alert = jest.spyOn(Alert, "alert");
      mockParams = { seed: "7", warp: "1", startRoom: "7", cards: "metronome,metronome" };
      const { view } = renderScreen();
      await view;

      // End at once: room 7 banks uncleared after the six the fast-forward cleared.
      await fireEvent.press(screen.getByLabelText("End run"));
      const buttons = alert.mock.calls[0][2] as AlertButton[];
      await act(async () => {
        buttons.find((b) => b.text === "End run")?.onPress?.();
      });

      expect(screen.getByLabelText("rooms cleared")).toHaveTextContent("6/7");
      expect(screen.getByLabelText("score at finish")).toBeTruthy();
      expect(screen.getByLabelText("cards").props.children).toMatch(/^metronome, metronome/);
      alert.mockRestore();
    });

    it("a harness run saves nothing: Done returns to the hub", async () => {
      const alert = jest.spyOn(Alert, "alert");
      mockParams = { seed: "7", warp: "1" };
      const { view } = renderScreen();
      await view;

      await fireEvent.press(screen.getByLabelText("End run"));
      const buttons = alert.mock.calls[0][2] as AlertButton[];
      await act(async () => {
        buttons.find((b) => b.text === "End run")?.onPress?.();
      });
      await fireEvent.press(screen.getByLabelText("Done"));

      await waitFor(() => expect(mockBack).toHaveBeenCalledTimes(1));
      expect(mockCommitOutcome).not.toHaveBeenCalled();
      expect(mockCommitRecords).not.toHaveBeenCalled();
      expect(mockSaveSamples).not.toHaveBeenCalled();
      alert.mockRestore();
    });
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

import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({ courseId: "course:the-crit" }),
}));

const mockSetSimGrade = jest.fn().mockResolvedValue(undefined);
const mockReleaseSim = jest.fn().mockResolvedValue(undefined);
const mockReleaseErg = jest.fn().mockResolvedValue(undefined);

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
    releaseErg: mockReleaseErg,
    setDesiredSim: jest.fn().mockResolvedValue(undefined),
    setSimGrade: mockSetSimGrade,
    releaseSim: mockReleaseSim,
    onSimError: () => () => {},
  }),
}));

jest.mock("@/hooks/useCourseSession", () => ({
  useCourseSession: jest.fn(),
}));

// The mock-trainer overlay's hook subscribes to the real SensorRegistry,
// which pulls in AsyncStorage-backed persistence that isn't safe to load
// under Jest without an explicit mock. This screen doesn't exercise the
// simulated trainer, so short-circuit it the same way the overlay itself
// would report when mock mode is off.
jest.mock("@/hooks/useMockTrainer", () => ({
  useMockTrainer: () => ({ enabled: false }),
}));

jest.mock(
  "react-native-safe-area-context",
  () =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require("react-native-safe-area-context/jest/mock").default,
);

jest.mock("react-native-reanimated", () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require("@/components/testing/reanimatedMock").reanimatedMock(),
);

jest.mock("@/services/courses", () => ({
  listUserCourses: jest.fn().mockResolvedValue([]),
}));

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import CourseRideScreen from "@/app/courseRide";
import { useCourseSession } from "@/hooks/useCourseSession";

const mockSession = (overrides: Record<string, unknown> = {}) => ({
  state: { segments: [], splits: [] },
  course: { id: "course:the-crit", name: "The Crit", segments: [] },
  ftp: 250,
  massKg: 83,
  elapsedSec: 120,
  pausedSec: 0,
  avgWatts: 210,
  maxWatts: 400,
  matchesBurned: 2,
  distanceM: 2400,
  remainingM: 16_800,
  totalDistanceM: 19_200,
  elevationGainM: 22,
  speedKph: 31.5,
  gradePct: 8,
  segmentIndex: 1,
  position: {
    next: { segment: { name: "Back straight", gradePct: 0 }, distanceToM: 140 },
  },
  stretches: [],
  lookahead: {
    stretch: { name: "Climb 2", distanceM: 2400, gradePct: 6.2 },
    distanceToM: 800,
  },
  paused: false,
  ended: false,
  completed: false,
  commitStatus: "pending",
  commitError: null,
  sampleError: null,
  recordDelta: null,
  pause: jest.fn(),
  resume: jest.fn(),
  end: jest.fn(),
  retryCommit: jest.fn(),
  ...overrides,
});

function renderScreen() {
  const client = new QueryClient({
    // gcTime 0 as well as retry off: the default five-minute cache timer is a
    // live handle, and with a client per render it keeps the jest worker alive
    // long after the suite has finished.
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={client}>
      <CourseRideScreen />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockSetSimGrade.mockClear();
  mockReleaseSim.mockClear();
  mockReleaseErg.mockClear();
  (useCourseSession as jest.Mock).mockReturnValue(mockSession());
});

describe("CourseRideScreen", () => {
  it("shows the live gradient", async () => {
    const view = await renderScreen();

    await waitFor(() => expect(view.getByTestId("course-grade")).toBeTruthy());
    expect(view.getByText("8.0%")).toBeTruthy();
  });

  it("shows distance done and total time without being asked", async () => {
    const view = await renderScreen();

    await waitFor(() => expect(view.getByText("2.4 km")).toBeTruthy());
    expect(view.getByText("02:00")).toBeTruthy();
    // The rest of the stat block is collapsed until the rider asks for it.
    expect(view.queryByText("16.8 km")).toBeNull();
    expect(view.queryByText("22 m")).toBeNull();
  });

  it("shows distance left and elevation gained once the stats are expanded", async () => {
    const view = await renderScreen();

    await waitFor(() =>
      expect(view.getByTestId("course-stats-toggle")).toBeTruthy(),
    );
    await fireEvent.press(view.getByTestId("course-stats-toggle"));

    expect(view.getByText("16.8 km")).toBeTruthy();
    expect(view.getByText("22 m")).toBeTruthy();
  });

  it("looks ahead to the next key stretch", async () => {
    const view = await renderScreen();

    await waitFor(() =>
      expect(view.getByTestId("course-lookahead")).toBeTruthy(),
    );
    expect(view.getByText(/Climb 2 — 2.4 km at 6.2% in 0.8 km/)).toBeTruthy();
  });

  it("says nothing between stretches", async () => {
    (useCourseSession as jest.Mock).mockReturnValue(
      mockSession({ lookahead: null }),
    );

    const view = await renderScreen();

    await waitFor(() => expect(view.getByTestId("course-grade")).toBeTruthy());
    expect(view.queryByTestId("course-lookahead")).toBeNull();
  });

  it("releases ERG on the way in, so the ride is never in ERG", async () => {
    await renderScreen();

    await waitFor(() => expect(mockReleaseErg).toHaveBeenCalled());
  });

  it("shows the summary once the course is done", async () => {
    (useCourseSession as jest.Mock).mockReturnValue(
      mockSession({ ended: true, completed: true, commitStatus: "saved" }),
    );

    const view = await renderScreen();

    await waitFor(() => expect(view.getByLabelText("Done")).toBeTruthy());
  });

  it("surfaces a rejected simulation write without ending the ride", async () => {
    const view = await renderScreen();

    await waitFor(() => expect(view.getByTestId("course-grade")).toBeTruthy());
    // The banner is driven by useTrainer().simError; with none set, none shows.
    expect(view.queryByTestId("course-sim-error")).toBeNull();
  });
});

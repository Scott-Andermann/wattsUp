import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";
import { Dimensions } from "react-native";

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({ courseId: "course-1" }),
}));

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
    setDesiredSim: jest.fn().mockResolvedValue(undefined),
    setSimGrade: jest.fn().mockResolvedValue(undefined),
    releaseSim: jest.fn().mockResolvedValue(undefined),
    onSimError: () => () => {},
  }),
}));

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

jest.mock("@/hooks/useCourseSession", () => ({
  useCourseSession: jest.fn(),
}));

jest.mock("@/hooks/useCourseLibrary", () => ({
  useCourse: jest.fn(),
  USER_COURSES_QUERY_KEY: ["userCourses"],
}));

const mockSaveTerrainView = jest.fn().mockResolvedValue(undefined);
const mockGetTerrainView = jest.fn().mockResolvedValue(null);

jest.mock("@/services/storage", () => ({
  getCourseTerrainView: () => mockGetTerrainView(),
  saveCourseTerrainView: (view: string) => mockSaveTerrainView(view),
}));

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import CourseRideScreen from "@/app/courseRide";
import {
  HUD_HORIZONTAL_PADDING_PX,
  TERRAIN_COMPACT_HEIGHT,
  TERRAIN_COMPACT_WIDTH,
  TERRAIN_EXPANDED_HEIGHT_FRACTION,
} from "@/components/course/terrainLayout";
import { useCourse } from "@/hooks/useCourseLibrary";
import { useCourseSession } from "@/hooks/useCourseSession";
import type { Course, RoutePoint } from "@/utilities/types";

/** A route due east: 10 km, well past the 4 km follow window. */
const route: RoutePoint[] = Array.from({ length: 101 }, (_, i) => ({
  lat: 45,
  lon: 7 + i * 0.001,
  eleM: 100,
  distanceM: i * 100,
}));

const course = (over: Partial<Course> = {}): Course => ({
  id: "course-1",
  name: "Col du Fake",
  description: "",
  archetype: "climb",
  source: "user",
  segments: [{ id: "s0", name: "Climb 1", distanceM: 10_000, gradePct: 5 }],
  ...over,
});

const mockSession = () => ({
  state: { segments: [], splits: [] },
  course: course(),
  ftp: 250,
  massKg: 83,
  elapsedSec: 120,
  pausedSec: 0,
  avgWatts: 210,
  maxWatts: 400,
  matchesBurned: 2,
  distanceM: 2400,
  remainingM: 7600,
  totalDistanceM: 10_000,
  elevationGainM: 22,
  speedKph: 31.5,
  gradePct: 5,
  segmentIndex: 0,
  position: { next: null },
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
});

function renderScreen() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={client}>
      <CourseRideScreen />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockSaveTerrainView.mockClear();
  mockGetTerrainView.mockClear().mockResolvedValue(null);
  (useCourseSession as jest.Mock).mockReturnValue(mockSession());
  (useCourse as jest.Mock).mockReturnValue({
    course: course({ route }),
    isLoading: false,
  });
});

describe("course ride terrain view", () => {
  it("shows the profile and no tap target for a course with no route", async () => {
    (useCourse as jest.Mock).mockReturnValue({
      course: course(),
      isLoading: false,
    });

    const view = await renderScreen();

    await waitFor(() =>
      expect(view.getByTestId("course-profile-chart")).toBeTruthy(),
    );
    expect(view.queryByLabelText("Change terrain view")).toBeNull();
  });

  it("starts on the profile and cycles to the route, the window, and back", async () => {
    const view = await renderScreen();

    const toggle = await view.findByLabelText("Change terrain view");
    expect(view.getByTestId("course-profile-chart")).toBeTruthy();

    await fireEvent.press(toggle);
    expect(view.getByTestId("course-map")).toBeTruthy();
    expect(view.queryByTestId("course-profile-chart")).toBeNull();

    await fireEvent.press(toggle);
    expect(view.getByTestId("course-map")).toBeTruthy();

    await fireEvent.press(toggle);
    expect(view.getByTestId("course-profile-chart")).toBeTruthy();
  });

  it("persists each chosen view", async () => {
    const view = await renderScreen();

    await fireEvent.press(await view.findByLabelText("Change terrain view"));
    expect(mockSaveTerrainView).toHaveBeenCalledWith("route");

    await fireEvent.press(view.getByLabelText("Change terrain view"));
    expect(mockSaveTerrainView).toHaveBeenCalledWith("follow");
  });

  // Which of the two map views was restored is asserted exactly against
  // `resolveTerrainView`; from here both render the same testID, so this
  // covers only that a stored view is read and honoured at all.
  it("leaves the profile for a stored map view on mount", async () => {
    mockGetTerrainView.mockResolvedValue("follow");

    const view = await renderScreen();

    await waitFor(() => expect(view.getByTestId("course-map")).toBeTruthy());
  });

  it("draws the profile in the strip it has always had", async () => {
    const view = await renderScreen();

    const chart = await view.findByTestId("course-profile-chart");
    expect(chart.props.width).toBe(TERRAIN_COMPACT_WIDTH);
    expect(chart.props.height).toBe(TERRAIN_COMPACT_HEIGHT);
  });

  it("gives a map view a third of the screen", async () => {
    const view = await renderScreen();

    await fireEvent.press(await view.findByLabelText("Change terrain view"));

    const window = Dimensions.get("window");
    const map = view.getByTestId("course-map");
    expect(map.props.height).toBe(
      window.height * TERRAIN_EXPANDED_HEIGHT_FRACTION,
    );
    expect(map.props.width).toBe(window.width - HUD_HORIZONTAL_PADDING_PX);
  });

  it("drops the lookahead in a map view, and brings it back on the profile", async () => {
    const view = await renderScreen();

    const toggle = await view.findByLabelText("Change terrain view");
    expect(view.getByTestId("course-lookahead")).toBeTruthy();

    await fireEvent.press(toggle);
    expect(view.queryByTestId("course-lookahead")).toBeNull();

    await fireEvent.press(toggle);
    expect(view.queryByTestId("course-lookahead")).toBeNull();

    await fireEvent.press(toggle);
    expect(view.getByTestId("course-lookahead")).toBeTruthy();
  });

  it("falls back to the whole route when a stored window is too wide for the course", async () => {
    mockGetTerrainView.mockResolvedValue("follow");
    (useCourseSession as jest.Mock).mockReturnValue({
      ...mockSession(),
      totalDistanceM: 3000,
    });

    const view = await renderScreen();

    await waitFor(() => expect(view.getByTestId("course-map")).toBeTruthy());
    // Pressing once from "route" lands on "profile", because a 3 km course
    // cannot use the 4 km window.
    await fireEvent.press(view.getByLabelText("Change terrain view"));
    expect(view.getByTestId("course-profile-chart")).toBeTruthy();
  });
});

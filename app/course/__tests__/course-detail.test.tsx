import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockRequestRide = jest.fn();
const mockBack = jest.fn();
let mockCourseId = "course:the-crit";

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), back: mockBack }),
  useLocalSearchParams: () => ({ id: mockCourseId }),
}));

jest.mock("@/hooks/useStartRideGate", () => ({
  useStartRideGate: () => ({
    modalVisible: false,
    requestRide: mockRequestRide,
    cancel: jest.fn(),
  }),
}));

// The real modal pulls in useTrainer -> SensorRegistry -> AsyncStorage, which
// has no native module under jest. Same stub the workout detail test uses.
jest.mock("@/components/devices/ConnectTrainerModal", () => ({
  ConnectTrainerModal: () => null,
}));

jest.mock("react-native-safe-area-context", () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require("react-native-safe-area-context/jest/mock").default,
);

const mockListUserCourses = jest.fn().mockResolvedValue([]);
const mockDeleteUserCourse = jest.fn().mockResolvedValue(undefined);

jest.mock("@/services/courses", () => ({
  listUserCourses: (...args: unknown[]) => mockListUserCourses(...args),
  deleteUserCourse: (...args: unknown[]) => mockDeleteUserCourse(...args),
}));

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import CourseDetailScreen from "@/app/course/[id]";
import { courseKeyStretches } from "@/courses/keyStretches";
import type { Course } from "@/utilities/types";

function renderScreen() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={client}>
      <CourseDetailScreen />
    </QueryClientProvider>,
  );
}

const importedCourse = {
  id: "abc",
  name: "Sunday Loop",
  description: "",
  archetype: "rolling" as const,
  source: "user" as const,
  segments: [{ id: "s0", name: "Flat 1", distanceM: 1000, gradePct: 0 }],
};

const routedCourse = {
  id: "routed",
  name: "Ventoux Sample",
  description: "",
  archetype: "rolling" as const,
  source: "user" as const,
  segments: [
    { id: "s0", name: "Approach", distanceM: 1000, gradePct: 0 },
    { id: "s1", name: "The wall", distanceM: 800, gradePct: 6 },
    { id: "s2", name: "Run-in", distanceM: 2200, gradePct: 0 },
  ],
  // Due east along the equator, a point every kilometre. The last point's
  // distance is the course total, which is the invariant the map indexes on.
  route: Array.from({ length: 5 }, (_, i) => ({
    lat: 0,
    lon: i * 0.00898,
    eleM: 0,
    distanceM: i * 1000,
  })),
};

beforeEach(() => {
  mockRequestRide.mockClear();
  mockBack.mockClear();
  mockDeleteUserCourse.mockClear();
  mockListUserCourses.mockResolvedValue([]);
  mockCourseId = "course:the-crit";
});

describe("CourseDetailScreen", () => {
  it("shows the course and its profile", async () => {
    const view = await renderScreen();

    await waitFor(() => expect(view.getByText("The Crit")).toBeTruthy());
    expect(view.getByTestId("course-profile-chart")).toBeTruthy();
  });

  it("lists key stretches per lap, not authored segments", async () => {
    const view = await renderScreen();

    await waitFor(() => expect(view.getByText("The Crit")).toBeTruthy());

    // The authored segment names are gone; derived stretch names replace them.
    expect(view.queryByText("The pitch")).toBeNull();
    // The label and its marker are one text node, hence the pattern.
    expect(view.getByText(/Key stretches · per lap/)).toBeTruthy();
    // The 250 m wall and the 400 m descent, plus the run-in to the line.
    expect(view.getByText("Climb 1")).toBeTruthy();
    expect(view.getByText("Descent 1")).toBeTruthy();
    expect(view.getByText("Last 5.0 km")).toBeTruthy();
  });

  it("shows no per-lap marker on a single-pass course", async () => {
    mockListUserCourses.mockResolvedValue([importedCourse]);
    mockCourseId = "abc";

    const view = await renderScreen();

    await waitFor(() => expect(view.getByText("Sunday Loop")).toBeTruthy());
    expect(view.queryByText(/per lap/)).toBeNull();
    expect(view.getByText("Last 0.3 km")).toBeTruthy();
  });

  it("starts the ride through the connect gate", async () => {
    const view = await renderScreen();

    await waitFor(() => expect(view.getByText("The Crit")).toBeTruthy());
    fireEvent.press(view.getByLabelText("Start course"));

    expect(mockRequestRide).toHaveBeenCalledWith(
      { courseId: "course:the-crit" },
      "/courseRide",
    );
  });
});

describe("deleting an imported course", () => {
  it("offers no delete on a catalog course", async () => {
    const view = await renderScreen();

    await waitFor(() => expect(view.getByText("The Crit")).toBeTruthy());
    expect(view.queryByLabelText("Delete course")).toBeNull();
  });

  it("deletes an imported course and goes back", async () => {
    mockListUserCourses.mockResolvedValue([importedCourse]);
    mockCourseId = "abc";

    const view = await renderScreen();

    await waitFor(() => expect(view.getByText("Sunday Loop")).toBeTruthy());
    await fireEvent.press(view.getByLabelText("Delete course"));
    await fireEvent.press(view.getByLabelText("Confirm delete course"));

    await waitFor(() =>
      expect(mockDeleteUserCourse).toHaveBeenCalledWith("abc"),
    );
    expect(mockBack).toHaveBeenCalled();
  });

  it("keeps the course when the rider backs out", async () => {
    mockListUserCourses.mockResolvedValue([importedCourse]);
    mockCourseId = "abc";

    const view = await renderScreen();

    await waitFor(() => expect(view.getByText("Sunday Loop")).toBeTruthy());
    await fireEvent.press(view.getByLabelText("Delete course"));
    await fireEvent.press(view.getByLabelText("Keep course"));

    expect(mockDeleteUserCourse).not.toHaveBeenCalled();
    expect(view.queryByLabelText("Confirm delete course")).toBeNull();
  });

  it("shows an error and lets the rider retry when delete fails", async () => {
    mockListUserCourses.mockResolvedValue([importedCourse]);
    mockCourseId = "abc";
    mockDeleteUserCourse.mockRejectedValue(new Error("offline"));

    const view = await renderScreen();

    await waitFor(() => expect(view.getByText("Sunday Loop")).toBeTruthy());
    await fireEvent.press(view.getByLabelText("Delete course"));
    await fireEvent.press(view.getByLabelText("Confirm delete course"));

    await waitFor(() =>
      expect(view.getByText("Could not delete this course.")).toBeTruthy(),
    );
    expect(mockBack).not.toHaveBeenCalled();
    expect(view.getByLabelText("Confirm delete course")).toBeTruthy();
  });
});

describe("the route map", () => {
  it("draws the route of an imported course", async () => {
    mockListUserCourses.mockResolvedValue([routedCourse]);
    mockCourseId = "routed";

    const view = await renderScreen();

    await waitFor(() => expect(view.getByText("Ventoux Sample")).toBeTruthy());
    expect(view.getByTestId("course-map")).toBeTruthy();
    // The profile stays. The two answer different questions.
    expect(view.getByTestId("course-profile-chart")).toBeTruthy();
  });

  it("draws no map for a catalog course, which has no route", async () => {
    const view = await renderScreen();

    await waitFor(() => expect(view.getByText("The Crit")).toBeTruthy());
    expect(view.queryByTestId("course-map")).toBeNull();
    expect(view.getByTestId("course-profile-chart")).toBeTruthy();
  });

  it("paints the same stretches the list names", async () => {
    mockListUserCourses.mockResolvedValue([routedCourse]);
    mockCourseId = "routed";

    const view = await renderScreen();

    await waitFor(() => expect(view.getByText("Ventoux Sample")).toBeTruthy());

    // Single-pass, so every derived stretch survives the screen's lap filter.
    const stretches = courseKeyStretches(routedCourse as Course);
    expect(stretches.length).toBeGreaterThan(1);

    for (const stretch of stretches) {
      expect(view.getByText(stretch.name)).toBeTruthy();
      expect(view.getByTestId(`course-map-stretch-${stretch.id}`)).toBeTruthy();
    }
  });
});

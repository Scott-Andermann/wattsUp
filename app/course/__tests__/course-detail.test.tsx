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

  it("lists one row per authored segment, not per lap", async () => {
    const view = await renderScreen();

    await waitFor(() => expect(view.getByText("The Crit")).toBeTruthy());
    // Five authored segments, ridden eight times each.
    expect(view.getAllByText("The pitch")).toHaveLength(1);
    expect(view.getByText(/8 laps/)).toBeTruthy();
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

const importedCourse = {
  id: "abc",
  name: "Sunday Loop",
  description: "",
  archetype: "rolling" as const,
  source: "user" as const,
  segments: [{ id: "s0", name: "Flat 1", distanceM: 1000, gradePct: 0 }],
};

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

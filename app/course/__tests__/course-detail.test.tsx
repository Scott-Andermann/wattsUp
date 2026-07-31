import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockRequestRide = jest.fn();

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({ id: "course:the-crit" }),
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

jest.mock("@/services/courses", () => ({
  listUserCourses: jest.fn().mockResolvedValue([]),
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

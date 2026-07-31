import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockPush = jest.fn();

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn() }),
}));

jest.mock("react-native-safe-area-context", () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require("react-native-safe-area-context/jest/mock").default,
);

jest.mock("@/services/courses", () => ({
  listUserCourses: jest.fn().mockResolvedValue([]),
}));

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import CoursesScreen from "@/app/courses";

function renderScreen() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={client}>
      <CoursesScreen />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockPush.mockClear();
});

describe("CoursesScreen", () => {
  it("lists every shipped course", async () => {
    const view = await renderScreen();

    await waitFor(() => expect(view.getByText("Alpine Climb")).toBeTruthy());
    expect(view.getByText("The Crit")).toBeTruthy();
    expect(view.getByText("Rolling Road Race")).toBeTruthy();
    expect(view.getByText("Flat Time Trial")).toBeTruthy();
  });

  it("shows distance and elevation for a course", async () => {
    const view = await renderScreen();

    await waitFor(() => expect(view.getByText("Alpine Climb")).toBeTruthy());
    // 15km, 730m of climbing.
    expect(view.getByText(/15\.0 km/)).toBeTruthy();
    expect(view.getByText(/730 m/)).toBeTruthy();
  });

  it("opens a course's detail screen", async () => {
    const view = await renderScreen();

    await waitFor(() => expect(view.getByText("Alpine Climb")).toBeTruthy());
    fireEvent.press(view.getByLabelText("Alpine Climb"));

    expect(mockPush).toHaveBeenCalledWith({
      pathname: "/course/[id]",
      params: { id: "course:alpine-climb" },
    });
  });

  it("opens the GPX import screen", async () => {
    const view = await renderScreen();

    await waitFor(() => expect(view.getByText("Alpine Climb")).toBeTruthy());
    fireEvent.press(view.getByLabelText("Import a GPX course"));

    expect(mockPush).toHaveBeenCalledWith("/course/import");
  });
});

import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockPush = jest.fn();

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn() }),
}));

jest.mock("@/hooks/useStartRideGate", () => ({
  useStartRideGate: () => ({
    modalVisible: false,
    requestRide: jest.fn(),
    cancel: jest.fn(),
  }),
}));

// The real modal pulls in useTrainer -> SensorRegistry -> AsyncStorage, which
// has no native module under jest.
jest.mock("@/components/devices/ConnectTrainerModal", () => ({
  ConnectTrainerModal: () => null,
}));

jest.mock("@/services/firestore", () => ({
  getUserProfile: jest.fn().mockResolvedValue({ ftp: 250, name: "Rider" }),
}));

jest.mock("react-native-safe-area-context", () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require("react-native-safe-area-context/jest/mock").default,
);

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import HomeScreen from "@/app/(tabs)/index";

beforeEach(() => {
  mockPush.mockClear();
});

describe("HomeScreen courses entry", () => {
  it("opens the course library", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });
    const view = await render(
      <QueryClientProvider client={client}>
        <HomeScreen />
      </QueryClientProvider>,
    );

    await waitFor(() => expect(view.getByLabelText("Courses")).toBeTruthy());
    fireEvent.press(view.getByLabelText("Courses"));

    expect(mockPush).toHaveBeenCalledWith("/courses");
  });
});

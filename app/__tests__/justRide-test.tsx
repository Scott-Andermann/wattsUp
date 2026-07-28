import { fireEvent, render } from "@testing-library/react-native";
import React from "react";

const mockRequestRide = jest.fn();

jest.mock("@/hooks/useStartRideGate", () => ({
  useStartRideGate: () => ({
    modalVisible: false,
    requestRide: mockRequestRide,
    cancel: jest.fn(),
  }),
}));

jest.mock("@/hooks/useTrainer", () => ({
  useTrainer: () => ({
    supported: true,
    status: "connected",
    connectedDevice: { name: "KICKR CORE" },
  }),
}));

jest.mock('react-native-safe-area-context', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('react-native-safe-area-context/jest/mock').default,
);

import JustRideScreen from "@/app/(tabs)/justRide";

beforeEach(() => {
  mockRequestRide.mockClear();
});

describe("JustRideScreen", () => {
  it("shows the connected trainer", async () => {
    const view = await render(<JustRideScreen />);
    expect(view.getByText("KICKR CORE")).toBeTruthy();
  });

  it("starts a free ride through the connect gate", async () => {
    const view = await render(<JustRideScreen />);

    fireEvent.press(view.getByLabelText("Start riding"));

    expect(mockRequestRide).toHaveBeenCalledWith({}, "/freeRide");
  });
});

import { fireEvent, render } from "@testing-library/react-native";
import React from "react";

const mockPush = jest.fn();
const mockRequestRide = jest.fn();
// Mutable so a single test can flip the gate open; jest.mock factories may only
// close over names beginning with "mock".
const mockGate = {
  modalVisible: false,
  requestRide: mockRequestRide,
  cancel: jest.fn(),
};

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush }),
}));

jest.mock("@/hooks/useStartRideGate", () => ({
  useStartRideGate: () => mockGate,
}));

jest.mock("@/hooks/useTrainer", () => ({
  useTrainer: () => ({
    supported: true,
    status: "connected",
    connectedDevice: { name: "KICKR CORE" },
  }),
}));

// The real modal renders DevicesPanel -> useTrainer -> SensorRegistry ->
// AsyncStorage, which has no native module under jest. justRide.test.tsx got
// away with importing it because it only ever passed visible={false}; this
// suite renders it open.
jest.mock("@/components/devices/ConnectTrainerModal", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ReactModule = require("react");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Text } = require("react-native");
  return {
    ConnectTrainerModal: ({ visible }: { visible: boolean }) =>
      visible
        ? ReactModule.createElement(Text, null, "Connect your trainer")
        : null,
  };
});

jest.mock("react-native-safe-area-context", () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require("react-native-safe-area-context/jest/mock").default,
);

import RideHubScreen from "@/app/(tabs)/rideHub";

beforeEach(() => {
  mockPush.mockClear();
  mockRequestRide.mockClear();
  mockGate.cancel.mockClear();
  mockGate.modalVisible = false;
});

describe("RideHubScreen", () => {
  it("shows the connected trainer once, above all three cards", async () => {
    const view = await render(<RideHubScreen />);

    expect(view.getByText("KICKR CORE")).toBeTruthy();
  });

  it("starts a free ride through the connect gate", async () => {
    const view = await render(<RideHubScreen />);

    fireEvent.press(view.getByLabelText("Just Ride"));

    expect(mockRequestRide).toHaveBeenCalledWith({}, "/freeRide");
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("starts a run through the connect gate", async () => {
    const view = await render(<RideHubScreen />);

    await fireEvent.press(view.getByLabelText("Run"));

    expect(mockRequestRide).toHaveBeenCalledWith({}, "/runRide");
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("pushes the workout library without gating", async () => {
    const view = await render(<RideHubScreen />);

    fireEvent.press(view.getByLabelText("Workouts"));

    expect(mockPush).toHaveBeenCalledWith("/workouts");
    expect(mockRequestRide).not.toHaveBeenCalled();
  });

  it("pushes the course list without gating", async () => {
    const view = await render(<RideHubScreen />);

    fireEvent.press(view.getByLabelText("Courses"));

    expect(mockPush).toHaveBeenCalledWith("/courses");
    expect(mockRequestRide).not.toHaveBeenCalled();
  });

  it("shows the connect modal when the gate opens it", async () => {
    mockGate.modalVisible = true;

    const view = await render(<RideHubScreen />);

    expect(view.getByText("Connect your trainer")).toBeTruthy();
  });
});

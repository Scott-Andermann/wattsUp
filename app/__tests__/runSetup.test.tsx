import { fireEvent, render, screen } from "@testing-library/react-native";
import React from "react";

import RunSetupScreen from "@/app/dev/runSetup";

const mockRequestRide = jest.fn();
let mockSimulated = false;

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
}));

jest.mock("@/hooks/useStartRideGate", () => ({
  useStartRideGate: () => ({
    modalVisible: false,
    requestRide: mockRequestRide,
    cancel: jest.fn(),
  }),
}));

jest.mock("@/hooks/useTrainer", () => ({
  useTrainer: () => ({ mockEnabled: mockSimulated }),
}));

// The real modal reaches SensorRegistry and AsyncStorage; rideHub.test.tsx stubs it too.
jest.mock("@/components/devices/ConnectTrainerModal", () => ({
  ConnectTrainerModal: () => null,
}));

jest.mock("react-native-safe-area-context", () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require("react-native-safe-area-context/jest/mock").default,
);

beforeEach(() => {
  mockRequestRide.mockClear();
  mockSimulated = false;
});

describe("run harness setup", () => {
  it("starts through the connect gate with a random seed at ×1 by default", async () => {
    await render(<RunSetupScreen />);

    await fireEvent.press(screen.getByLabelText("Start run"));

    expect(mockRequestRide).toHaveBeenCalledWith({ warp: "1", startRoom: "1" }, "/runRide");
  });

  it("passes a fixed seed and the chosen warp", async () => {
    mockSimulated = true;
    await render(<RunSetupScreen />);

    await fireEvent.changeText(screen.getByLabelText("Seed"), "42");
    await fireEvent.press(screen.getByLabelText("Warp ×30"));
    await fireEvent.press(screen.getByLabelText("Start run"));

    expect(mockRequestRide).toHaveBeenCalledWith({ seed: "42", warp: "30", startRoom: "1" }, "/runRide");
  });

  it("keeps only digits in the seed field", async () => {
    await render(<RunSetupScreen />);

    await fireEvent.changeText(screen.getByLabelText("Seed"), "4a-2");
    await fireEvent.press(screen.getByLabelText("Start run"));

    expect(mockRequestRide).toHaveBeenCalledWith({ seed: "42", warp: "1", startRoom: "1" }, "/runRide");
  });

  it("marks the chosen warp", async () => {
    await render(<RunSetupScreen />);

    await fireEvent.press(screen.getByLabelText("Warp ×10"));

    expect(screen.getByLabelText("Warp ×10").props.accessibilityState).toMatchObject({
      selected: true,
    });
    expect(screen.getByLabelText("Warp ×1").props.accessibilityState).toMatchObject({
      selected: false,
    });
  });

  it("warns that warp needs the simulated trainer only while it is off", async () => {
    const { rerender } = await render(<RunSetupScreen />);
    expect(screen.getByText(/needs the simulated trainer/)).toBeTruthy();

    mockSimulated = true;
    await rerender(<RunSetupScreen />);
    expect(screen.queryByText(/needs the simulated trainer/)).toBeNull();
  });

  it("passes the chosen start room and starting cards", async () => {
    mockSimulated = true;
    await render(<RunSetupScreen />);

    await fireEvent.press(screen.getByLabelText("Start room 7"));
    await fireEvent.press(screen.getByLabelText("Warp ×30"));
    await fireEvent.press(screen.getByLabelText("Add Metronome"));
    await fireEvent.press(screen.getByLabelText("Add Metronome"));
    await fireEvent.press(screen.getByLabelText("Start run"));

    expect(mockRequestRide).toHaveBeenCalledWith(
      { warp: "30", startRoom: "7", cards: "metronome,metronome" },
      "/runRide",
    );
  });

  it("refuses a second Second Wind", async () => {
    await render(<RunSetupScreen />);

    await fireEvent.press(screen.getByLabelText("Add Second Wind"));
    await fireEvent.press(screen.getByLabelText("Add Second Wind"));
    await fireEvent.press(screen.getByLabelText("Start run"));

    expect(screen.getByLabelText("Add Second Wind").props.accessibilityState).toMatchObject({
      disabled: true,
    });
    expect(mockRequestRide).toHaveBeenCalledWith(
      { warp: "1", startRoom: "1", cards: "secondWind" },
      "/runRide",
    );
  });

  it("removes a chosen card by tapping it", async () => {
    await render(<RunSetupScreen />);

    await fireEvent.press(screen.getByLabelText("Add Metronome"));
    await fireEvent.press(screen.getByLabelText("Add Pyro"));
    await fireEvent.press(screen.getAllByLabelText("Remove Metronome")[0]);
    await fireEvent.press(screen.getByLabelText("Start run"));

    expect(mockRequestRide).toHaveBeenCalledWith(
      { warp: "1", startRoom: "1", cards: "pyro" },
      "/runRide",
    );
  });
});
import AsyncStorage from "@react-native-async-storage/async-storage";
import { fireEvent, render } from "@testing-library/react-native";
import React from "react";

import RaceSetupScreen from "@/app/race";
import { RACE_FIELD_SIZE, RACE_LAPS } from "@/game/raceFormat";

const mockRequestRide = jest.fn();
const mockBack = jest.fn();

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), back: mockBack }),
  useLocalSearchParams: () => ({}),
}));

// The screen hands the Start press to the connect gate; its push behaviour is
// covered by useStartRideGate's own suite, so mock at this seam like the course
// and workout detail tests do.
jest.mock("@/hooks/useStartRideGate", () => ({
  useStartRideGate: () => ({
    modalVisible: false,
    requestRide: mockRequestRide,
    cancel: jest.fn(),
  }),
}));

// The real modal pulls in useTrainer -> SensorRegistry -> AsyncStorage, which
// has no native module under jest. Same stub the course detail test uses.
jest.mock("@/components/devices/ConnectTrainerModal", () => ({
  ConnectTrainerModal: () => null,
}));

jest.mock("react-native-safe-area-context", () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require("react-native-safe-area-context/jest/mock").default,
);

jest.mock("@react-native-async-storage/async-storage", () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);

describe("race setup", () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    mockRequestRide.mockClear();
  });
  it("renders the format without importing a reducer", async () => {
    const view = await render(<RaceSetupScreen />);
    expect(view.getByText("The Block")).toBeTruthy();
    expect(
      view.getByText(`${RACE_LAPS} laps · ${RACE_FIELD_SIZE} riders`),
    ).toBeTruthy();
  });

  it("offers all three difficulties", async () => {
    const view = await render(<RaceSetupScreen />);
    expect(view.getByText("Easy")).toBeTruthy();
    expect(view.getByText("Standard")).toBeTruthy();
    expect(view.getByText("Hard")).toBeTruthy();
  });

  it("mints a seed at Start and carries it as a route param", async () => {
    const view = await render(<RaceSetupScreen />);
    await fireEvent.press(view.getByText("Hard"));
    await fireEvent.press(view.getByText("Start"));
    expect(mockRequestRide).toHaveBeenCalledWith(
      expect.objectContaining({ trackId: "block-crit", difficulty: "hard" }),
      "/raceRide",
    );
    const params = mockRequestRide.mock.calls[0][0];
    expect(Number.isFinite(Number(params.seed))).toBe(true);
  });

  it("offers the four warm-up lengths", async () => {
    const view = await render(<RaceSetupScreen />);
    expect(view.getByText("None")).toBeTruthy();
    expect(view.getByText("3 min")).toBeTruthy();
    expect(view.getByText("5 min")).toBeTruthy();
    expect(view.getByText("10 min")).toBeTruthy();
  });

  it("carries the chosen warm-up as a route param", async () => {
    const view = await render(<RaceSetupScreen />);
    await fireEvent.press(view.getByText("5 min"));
    await fireEvent.press(view.getByText("Start"));

    expect(mockRequestRide).toHaveBeenCalledWith(
      expect.objectContaining({ warmupMin: "5" }),
      "/raceRide",
    );
  });

  it("defaults to no warm-up", async () => {
    const view = await render(<RaceSetupScreen />);
    await fireEvent.press(view.getByText("Start"));

    expect(mockRequestRide).toHaveBeenLastCalledWith(
      expect.objectContaining({ warmupMin: "0" }),
      "/raceRide",
    );
  });
});

import { fireEvent, render, screen } from "@testing-library/react-native";
import React from "react";

import SettingsScreen from "@/app/(tabs)/settings";

const mockPush = jest.fn();

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush }),
}));

jest.mock("@react-native-firebase/auth", () => ({
  getAuth: jest.fn(),
  signOut: jest.fn().mockResolvedValue(undefined),
}));

// The panel reaches SensorRegistry and AsyncStorage, which have no native module under jest.
jest.mock("@/components/devices/DevicesPanel", () => ({
  DevicesPanel: () => null,
}));

jest.mock("react-native-safe-area-context", () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require("react-native-safe-area-context/jest/mock").default,
);

describe("settings developer section", () => {
  it("opens the run harness setup", async () => {
    await render(<SettingsScreen />);

    await fireEvent.press(screen.getByLabelText("Run harness"));

    expect(mockPush).toHaveBeenCalledWith("/dev/runSetup");
  });
});

import { fireEvent, render } from "@testing-library/react-native";
import React from "react";

import { RaceWarmup } from "@/components/race/RaceWarmup";

const props = (over: Partial<React.ComponentProps<typeof RaceWarmup>> = {}) => ({
  remainingSec: 300,
  ftp: 250,
  watts: 180,
  cadence: 90,
  speedKph: 28,
  live: true,
  onStartRace: jest.fn(),
  onLeave: jest.fn(),
  ...over,
});

describe("RaceWarmup", () => {
  it("counts the warm-up down rather than up", async () => {
    const view = await render(<RaceWarmup {...props({ remainingSec: 185 })} />);
    expect(view.getByText("03:05")).toBeTruthy();
  });

  it("calls the rider to the line for the last five seconds", async () => {
    const view = await render(<RaceWarmup {...props({ remainingSec: 4 })} />);
    expect(view.getByText("Get Ready to Race")).toBeTruthy();
  });

  it("stays quiet before the window", async () => {
    const view = await render(<RaceWarmup {...props({ remainingSec: 30 })} />);
    expect(view.queryByText("Get Ready to Race")).toBeNull();
  });

  it("lets the rider start early", async () => {
    const onStartRace = jest.fn();
    const view = await render(<RaceWarmup {...props({ onStartRace })} />);
    fireEvent.press(view.getByLabelText("Start race"));
    expect(onStartRace).toHaveBeenCalledTimes(1);
  });

  it("shows the live trainer figures", async () => {
    const view = await render(<RaceWarmup {...props({ watts: 212 })} />);
    expect(view.getByText("212")).toBeTruthy();
  });
});

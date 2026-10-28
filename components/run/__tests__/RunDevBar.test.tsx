import { fireEvent, render } from "@testing-library/react-native";
import React from "react";

import { RunDevBar } from "@/components/run/RunDevBar";

declare const global: { __DEV__: boolean };

describe("RunDevBar", () => {
  it("calls Skip and Crack", async () => {
    const onSkip = jest.fn();
    const onCrack = jest.fn();
    const { getByLabelText } = await render(<RunDevBar warp={1} onSkip={onSkip} onCrack={onCrack} />);

    await fireEvent.press(getByLabelText("Dev skip"));
    await fireEvent.press(getByLabelText("Dev crack"));

    expect(onSkip).toHaveBeenCalledTimes(1);
    expect(onCrack).toHaveBeenCalledTimes(1);
  });

  it("badges a warp above ×1, and shows none at ×1", async () => {
    const warped = await render(<RunDevBar warp={30} onSkip={jest.fn()} onCrack={jest.fn()} />);
    expect(warped.getByLabelText("time warp")).toHaveTextContent("×30");

    const plain = await render(<RunDevBar warp={1} onSkip={jest.fn()} onCrack={jest.fn()} />);
    expect(plain.queryByLabelText("time warp")).toBeNull();
  });

  it("renders nothing in a release build", async () => {
    const dev = global.__DEV__;
    global.__DEV__ = false;
    try {
      const { queryByLabelText } = await render(
        <RunDevBar warp={30} onSkip={jest.fn()} onCrack={jest.fn()} />,
      );
      expect(queryByLabelText("Dev skip")).toBeNull();
      expect(queryByLabelText("Dev crack")).toBeNull();
      expect(queryByLabelText("time warp")).toBeNull();
    } finally {
      global.__DEV__ = dev;
    }
  });
});

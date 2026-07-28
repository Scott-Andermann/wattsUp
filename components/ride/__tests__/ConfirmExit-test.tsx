import { fireEvent, render } from "@testing-library/react-native";
import React from "react";

import { ConfirmExit } from "@/components/ride/ConfirmExit";

describe("ConfirmExit", () => {
  it("confirms the exit", async () => {
    const onConfirm = jest.fn();
    const view = await render(
      <ConfirmExit onConfirm={onConfirm} onCancel={jest.fn()} />,
    );

    fireEvent.press(view.getByLabelText("End ride"));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("cancels back to the ride", async () => {
    const onCancel = jest.fn();
    const view = await render(
      <ConfirmExit onConfirm={jest.fn()} onCancel={onCancel} />,
    );

    fireEvent.press(view.getByLabelText("Keep riding"));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
